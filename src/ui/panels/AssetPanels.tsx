import { useEffect, useRef, useState } from 'react';
import { pickerAccept } from '@/platform/Android';
import { discardOriginal, hasOriginal, restoreFullResolution } from '@/assets/FullResolution';
import { useEditor } from '@/app/store';
import { ACCEPT, importFiles, placeAsset, type ImportResult } from '@/assets/Importer';
import { NO_FILTERS, PROVIDERS, type ProviderItem, type ProviderKind, type SearchFilters } from '@/assets/providers';
import { backendHealth, type BackendHealth } from '@/assets/providers/net';
import { Storage } from '@/project/Storage';
import type { AssetMeta, AssetType } from '@/project/types';
import type { Draft } from 'immer';
import { createId } from '@/project/defaults';
import { Badge, Button, Chips, cx, Empty, SearchField, Select } from '../components/ui';
import { Icon } from '../components/Icon';
import { LicenseInfo } from '../inspector/Inspector';
import { SketchfabConnect } from './SketchfabConnect';
import { openSketchfabBrowser } from '../dialogs/SketchfabBrowser';
import { usePreviewQueue } from '../dialogs/ModelPreview';

const TYPE_ICON: Record<AssetType, string> = { model: 'box', texture: 'image', hdri: 'sun', audio: 'audio', splat: 'sparkles', lut: 'film', animation: 'play', scene: 'folder' };

export function useImport() {
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<ImportResult[]>([]);
  const run = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try {
      const r = await importFiles(files, { previewModels: true });
      setResults(r);
      // models wait in the previewer: Import / Import and place / Replace selected / Cancel
      const models = r.filter((x) => x.ok && x.assetId && useEditor.getState().project.assets.find((a) => a.id === x.assetId)?.type === 'model');
      if (models.length) usePreviewQueue.getState().push(models.map((x) => ({ assetId: x.assetId!, scale: x.scale, fresh: true })));
      const ok = r.filter((x) => x.ok).length;
      useEditor.getState().toast(`Imported ${ok}/${r.length} file(s)`, ok === r.length ? 'success' : ok ? 'warning' : 'error');
    } catch (e) {
      useEditor.getState().toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  return { busy, results, run, clear: () => setResults([]) };
}

export function ImportResults({ results, onClear }: { results: ImportResult[]; onClear: () => void }) {
  if (!results.length) return null;
  return (
    <div className="space-y-1 rounded-md border border-ink-700 bg-ink-900 p-2">
      <div className="flex items-center justify-between text-[11px] font-medium">
        Import report
        <button type="button" className="text-ink-400 hover:text-ink-100" onClick={onClear}>
          clear
        </button>
      </div>
      {results.map((r, i) => (
        <div key={i} className="text-[10px] leading-4">
          <span className={r.ok ? 'text-emerald-400' : 'text-red-300'}>{r.ok ? '✓' : '✕'}</span> <span className="text-ink-200">{r.file}</span> — <span className="text-ink-400">{r.message}</span>
        </div>
      ))}
    </div>
  );
}

export function ImportDropZone() {
  const imp = useImport();
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div className="space-y-2">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          void imp.run(Array.from(e.dataTransfer.files));
        }}
        onClick={() => input.current?.click()}
        className={cx('grid cursor-pointer place-items-center rounded-lg border border-dashed px-3 py-5 text-center text-[11px]', over ? 'border-accent bg-accent/10' : 'border-ink-600 hover:border-ink-400')}
      >
        <Icon name="upload" size={20} className="mb-1 text-ink-300" />
        {imp.busy ? 'Importing…' : 'Drop files here or click to browse'}
        <div className="mt-1 text-[10px] text-ink-400">GLB · glTF (+bin/textures) · OBJ+MTL · STL · PLY (mesh or Gaussian splat) · SOG · HDR · PNG/JPG/WebP/KTX2 · MP3/WAV/OGG · ZIP · project JSON</div>
        <input ref={input} type="file" multiple accept={pickerAccept(ACCEPT)} className="hidden" onChange={(e) => void imp.run(Array.from(e.target.files ?? []))} />
      </div>
      <ImportResults results={imp.results} onClear={imp.clear} />
    </div>
  );
}

type Collection = 'all' | 'fav' | 'recent' | 'downloaded' | 'imported' | `folder:${string}`;
type SortKey = 'added' | 'used' | 'name' | 'size';

/** Library view of the project's assets: type chips, collections (favourites, recently used,
 *  downloaded, imported, folders), sort, and per-asset metadata editing. */
export function AssetsPanel() {
  const assets = useEditor((s) => s.project.assets);
  const [q, setQ] = useState('');
  const [type, setType] = useState<'all' | AssetType>('all');
  const [coll, setColl] = useState<Collection>('all');
  const [sort, setSort] = useState<SortKey>('added');
  const [open, setOpen] = useState<string | null>(null);
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => void Storage.estimate().then(setUsage), [assets.length]);
  const folders = [...new Set(assets.map((a) => a.folder).filter(Boolean))].sort();
  const usedRecently = (a: AssetMeta) => a.lastUsedAt > a.createdAt;
  const inColl = (a: AssetMeta) =>
    coll === 'all' ? true : coll === 'fav' ? a.favorite : coll === 'recent' ? usedRecently(a) : coll === 'downloaded' ? !!a.provider : coll === 'imported' ? !a.provider : a.folder === coll.slice(7);
  const list = assets
    .filter((a) => (type === 'all' || a.type === type) && inColl(a) && (!q || `${a.name} ${a.tags.join(' ')} ${a.fileName} ${a.folder} ${a.description}`.toLowerCase().includes(q.toLowerCase())))
    .sort((a, b) => (coll === 'recent' || sort === 'used' ? b.lastUsedAt - a.lastUsedAt : sort === 'name' ? a.name.localeCompare(b.name) : sort === 'size' ? b.size - a.size : b.createdAt - a.createdAt));
  const update = (id: string, recipe: (x: Draft<AssetMeta>) => void) => useEditor.getState().updateAsset(id, recipe);
  return (
    <div className="space-y-2 p-2">
      <ImportDropZone />
      <SearchField value={q} onChange={setQ} placeholder="Search name, tag, folder…" />
      <div className="grid grid-cols-2 gap-1" aria-label="Asset collection and sort">
        <Select<Collection>
          value={coll}
          onChange={setColl}
          options={[
            { value: 'all', label: 'All assets' },
            { value: 'fav', label: '★ Favourites' },
            { value: 'recent', label: 'Recently used' },
            { value: 'downloaded', label: 'Downloaded (online)' },
            { value: 'imported', label: 'Imported files' },
            ...folders.map((f) => ({ value: `folder:${f}` as Collection, label: `📁 ${f}` }))
          ]}
        />
        <Select<SortKey>
          value={coll === 'recent' ? 'used' : sort}
          onChange={setSort}
          options={[
            { value: 'added', label: 'Newest first' },
            { value: 'used', label: 'Last used' },
            { value: 'name', label: 'Name A–Z' },
            { value: 'size', label: 'Largest first' }
          ]}
        />
      </div>
      <Chips
        value={type}
        onChange={setType}
        items={[
          { value: 'all', label: 'All' },
          { value: 'model', label: 'Models' },
          { value: 'texture', label: 'Textures' },
          { value: 'hdri', label: 'HDRI' },
          { value: 'audio', label: 'Audio' },
          { value: 'splat', label: 'Splats' }
        ]}
      />
      <div className="space-y-1">
        {list.map((a) => (
          <div key={a.id} className="rounded-md border border-ink-700 bg-ink-800" data-testid="asset-row">
            <div className="flex items-center gap-2 p-1.5">
              {a.thumbnail ? <img src={a.thumbnail} alt="" className="h-9 w-9 shrink-0 rounded object-cover" /> : <div className="grid h-9 w-9 shrink-0 place-items-center rounded bg-ink-900"><Icon name={TYPE_ICON[a.type]} size={16} className="text-ink-300" /></div>}
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(open === a.id ? null : a.id)}>
                <div className="truncate text-[12px]">{a.name}</div>
                <div className="truncate text-[10px] text-ink-400">
                  {a.type} · {(a.size / 1048576).toFixed(1)} MB{a.provider ? ` · ${a.provider}` : ''}
                  {a.folder ? ` · ${a.folder}` : ''}
                  {a.tags.length ? ` · #${a.tags.join(' #')}` : ''}
                </div>
              </button>
              <button type="button" title="Favourite" aria-label="Favourite" className={a.favorite ? 'text-accent' : 'text-ink-500 hover:text-ink-200'} onClick={() => update(a.id, (x) => void (x.favorite = !x.favorite))}>
                ★
              </button>
              {a.type === 'model' && (
                <Button size="sm" variant="ghost" onClick={() => usePreviewQueue.getState().push([{ assetId: a.id, fresh: false }])} title="3D preview, dimensions and statistics">
                  Preview
                </Button>
              )}
              {a.type === 'model' && (
                <Button size="sm" variant="ghost" onClick={() => useEditor.getState().setEnvImport({ assetId: a.id })} title="Import as an environment: separate selectable parts (floors, walls, furniture…), presets, ground level, scale, collision">
                  Env
                </Button>
              )}
              {(a.type === 'model' || a.type === 'splat' || a.type === 'hdri' || a.type === 'audio') && (
                <Button size="sm" onClick={() => placeAsset(a)} title={a.type === 'hdri' ? 'Use as environment' : a.type === 'audio' ? 'Add to timeline at playhead' : 'Place in scene'}>
                  {a.type === 'hdri' ? 'Use' : a.type === 'audio' ? 'Add' : 'Place'}
                </Button>
              )}
            </div>
            {open === a.id && (
              <div className="space-y-1.5 border-t border-ink-700 p-2 text-[11px]">
                <LicenseInfo license={a.license} />
                {a.stats && (
                  <div className="text-ink-400">
                    {a.stats.triangles !== undefined && `${a.stats.triangles.toLocaleString()} tris · `}
                    {a.stats.materials !== undefined && `${a.stats.materials} materials · `}
                    {a.stats.bounds && `${a.stats.bounds.map((v) => v.toFixed(2)).join(' × ')} m · `}
                    {a.stats.animations?.length ? `animations: ${a.stats.animations.join(', ')}` : 'no animations'}
                  </div>
                )}
                <label className="block">
                  <span className="text-ink-400">Folder</span>
                  <input
                    className="mt-0.5 w-full rounded border border-ink-600 bg-ink-900 px-1.5 py-1 text-[11px]"
                    list="vcs-asset-folders"
                    defaultValue={a.folder}
                    placeholder="e.g. Props / Office"
                    aria-label="Asset folder"
                    onBlur={(e) => update(a.id, (x) => void (x.folder = e.target.value.trim()))}
                  />
                </label>
                <label className="block">
                  <span className="text-ink-400">Tags (comma separated)</span>
                  <input
                    className="mt-0.5 w-full rounded border border-ink-600 bg-ink-900 px-1.5 py-1 text-[11px]"
                    defaultValue={a.tags.join(', ')}
                    aria-label="Asset tags"
                    onBlur={(e) => update(a.id, (x) => void (x.tags = [...new Set(e.target.value.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))]))}
                  />
                </label>
                <label className="block">
                  <span className="text-ink-400">Description</span>
                  <textarea
                    rows={2}
                    className="mt-0.5 w-full resize-y rounded border border-ink-600 bg-ink-900 px-1.5 py-1 text-[11px]"
                    defaultValue={a.description}
                    aria-label="Asset description"
                    onBlur={(e) => update(a.id, (x) => void (x.description = e.target.value))}
                  />
                </label>
                <div className="text-[10px] text-ink-500">
                  Added {new Date(a.createdAt).toLocaleString()}
                  {usedRecently(a) && ` · last used ${new Date(a.lastUsedAt).toLocaleString()}`}
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button
                    size="sm"
                    onClick={() => {
                      const n = prompt('Rename asset', a.name);
                      if (n) update(a.id, (x) => void (x.name = n));
                    }}
                  >
                    Rename
                  </Button>
                  <Button size="sm" onClick={() => void duplicateAsset(a)} title="Independent copy (own name, folder, tags and material edits)">
                    Duplicate
                  </Button>
                  {hasOriginal(a) && (
                    <>
                      <Button
                        size="sm"
                        data-testid="asset-restore-full"
                        title="Put the full-resolution original back (the textures were reduced on import or by Optimize Scene); every object using this asset reloads"
                        onClick={() =>
                          void restoreFullResolution(a.id)
                            .then((m) => useEditor.getState().toast(`${a.name}: ${m}`, 'success'))
                            .catch((e: Error) => useEditor.getState().toast(e.message, 'error'))
                        }
                      >
                        Restore full resolution
                      </Button>
                      <Button
                        size="sm"
                        title="Delete the kept full-resolution original to free storage (the reduced copy stays)"
                        onClick={() => {
                          if (confirm(`Delete the full-resolution original of “${a.name}”? The reduced copy stays; this can't be undone.`)) void discardOriginal(a.id);
                        }}
                      >
                        Discard original
                      </Button>
                    </>
                  )}
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      const scene = useEditor.getState().scene();
                      const used = Object.values(scene.objects).some((o) => (o.kind === 'model' || o.kind === 'splat') && o.data.assetId === a.id);
                      if (used && !confirm('This asset is used in the scene. Remove it anyway?')) return;
                      useEditor.getState().removeAsset(a.id);
                      void Storage.deleteBlob(a.id);
                    }}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            )}
          </div>
        ))}
        {!list.length && <Empty>{assets.length ? 'No assets match this view.' : 'No assets yet. Import files or browse online libraries.'}</Empty>}
      </div>
      <datalist id="vcs-asset-folders">
        {folders.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      {usage && (
        <div className="text-[10px] text-ink-400">
          Browser storage: {(usage.usage / 1048576).toFixed(0)} MB used of {(usage.quota / 1073741824).toFixed(1)} GB available
        </div>
      )}
    </div>
  );
}

async function duplicateAsset(a: AssetMeta) {
  const id = createId('asset');
  if (a.storage === 'local') {
    const blob = await Storage.getBlob(a.id);
    if (!blob) {
      useEditor.getState().toast('The stored file for this asset is missing — cannot duplicate.', 'error');
      return;
    }
    await Storage.putBlob(id, blob);
  }
  const now = Date.now();
  useEditor.getState().addAsset({ ...structuredClone(a), id, name: `${a.name} copy`, favorite: false, createdAt: now, lastUsedAt: now });
  useEditor.getState().toast(`Duplicated “${a.name}”`, 'success');
}

export function OnlinePanel({ initialProvider = 'polyhaven', initialKind }: { initialProvider?: string; initialKind?: ProviderKind } = {}) {
  const [pid, setPid] = useState(initialProvider);
  const provider = PROVIDERS.find((p) => p.id === pid) ?? PROVIDERS[0];
  const [kind, setKind] = useState<ProviderKind>(initialKind && provider.kinds.includes(initialKind) ? initialKind : provider.kinds[0]);
  const [q, setQ] = useState('');
  const [items, setItems] = useState<ProviderItem[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [total, setTotal] = useState<number | undefined>();
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [res, setRes] = useState<'1k' | '2k' | '4k' | '8k' | 'max'>('1k');
  const [filters, setFilters] = useState<SearchFilters>(NO_FILTERS);
  const [dl, setDl] = useState<{ id: string; p: number; label: string } | null>(null);
  const [health, setHealth] = useState<BackendHealth | null | undefined>(undefined);
  const abort = useRef<AbortController | null>(null);
  useEffect(() => void backendHealth().then(setHealth), []);
  useEffect(() => {
    if (!provider.kinds.includes(kind)) setKind(provider.kinds[0]);
  }, [pid]); // eslint-disable-line react-hooks/exhaustive-deps

  const search = async (cursor: string | null) => {
    if (!provider.search) return;
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setLoading(true);
    setErr(null);
    try {
      const page = await provider.search(q, kind, cursor, ac.signal, provider.filters ? filters : undefined);
      setItems((prev) => (cursor ? [...prev, ...page.items] : page.items));
      setNext(page.next);
      setTotal(page.total);
    } catch (e) {
      if ((e as Error).name !== 'AbortError') setErr((e as Error).message);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    setItems([]);
    if (provider.access !== 'link') {
      const t = setTimeout(() => void search(null), q ? 350 : 0);
      return () => clearTimeout(t);
    }
  }, [pid, kind, q, filters]); // eslint-disable-line react-hooks/exhaustive-deps

  const download = async (item: ProviderItem) => {
    if (!provider.download) return;
    setDl({ id: item.id, p: 0, label: 'Starting…' });
    try {
      const r = await provider.download(item, { resolution: res, onProgress: (p, label) => setDl({ id: item.id, p, label }) });
      useEditor.getState().toast(r.message, 'success');
    } catch (e) {
      useEditor.getState().toast((e as Error).message, 'error');
    } finally {
      setDl(null);
    }
  };

  return (
    <div className="space-y-2 p-2">
      <Select value={pid} onChange={setPid} options={PROVIDERS.map((p) => ({ value: p.id, label: `${p.name}${p.access === 'link' ? ' (open website)' : p.access === 'backend' ? ' (via backend)' : ''}` }))} />
      <div className="rounded-md bg-ink-900 p-2 text-[10px] leading-4 text-ink-300">
        {pid === 'polyhaven' && (
          <a href="https://polyhaven.com" target="_blank" rel="noreferrer noopener" className="mb-1 block font-semibold text-accent hover:underline">
            Powered by Poly Haven
          </a>
        )}
        {provider.credit}
        {health === null && provider.access === 'backend' && <div className="mt-1 text-amber-300">Backend not reachable — run `npm run server` (see docs/BACKEND.md).</div>}
      </div>
      {pid === 'sketchfab' && (
        <Button variant="primary" size="sm" className="w-full" onClick={() => openSketchfabBrowser()}>
          Open Sketchfab browser — locations, filters, 3D preview
        </Button>
      )}
      {pid === 'sketchfab' && <SketchfabConnect onChange={() => void search(null)} />}
      {provider.access === 'link' ? (
        <div className="space-y-2">
          <a href={provider.homepage} target="_blank" rel="noreferrer noopener" className="flex items-center justify-center gap-1 rounded-md bg-accent px-3 py-2 text-[12px] font-semibold text-ink-950">
            <Icon name="link" size={14} /> Open {provider.name}
          </a>
          <p className="text-[10px] text-ink-400">This source has no public download API we may use, so the app does not scrape it. Download on the official site, then import the file:</p>
          <ImportDropZone />
        </div>
      ) : (
        <>
          {provider.kinds.length > 1 && <Chips value={kind} onChange={setKind} items={provider.kinds.map((k) => ({ value: k, label: k === 'hdri' ? 'HDRIs' : k === 'texture' ? 'Textures' : 'Models' }))} />}
          <div className="flex gap-1">
            <div className="flex-1">
              <SearchField value={q} onChange={setQ} placeholder={`Search ${provider.name}…`} />
            </div>
            {pid !== 'sketchfab' && <Select className="w-20" value={res} onChange={setRes} options={(['1k', '2k', '4k', '8k', 'max'] as const).map((r) => ({ value: r, label: r === 'max' ? 'Max (full)' : r.toUpperCase() }))} />}
          </div>
          {provider.filters && (
            <div className="grid grid-cols-3 gap-1" aria-label="Search filters">
              <Select value={filters.license} onChange={(v) => setFilters((f) => ({ ...f, license: v }))} options={[{ value: 'any', label: 'Any licence' }, { value: 'commercial', label: 'Commercial use' }, { value: 'cc0', label: 'CC0 only' }]} />
              <Select value={filters.motion} onChange={(v) => setFilters((f) => ({ ...f, motion: v }))} options={[{ value: 'any', label: 'Any motion' }, { value: 'animated', label: 'Animated' }, { value: 'static', label: 'Static' }]} />
              <Select value={filters.poly} onChange={(v) => setFilters((f) => ({ ...f, poly: v }))} options={[{ value: 'any', label: 'Any poly' }, { value: 'low', label: 'Low poly ≤10k' }, { value: 'high', label: 'High poly ≥100k' }]} />
            </div>
          )}
          {total !== undefined && <div className="text-[10px] text-ink-400">{total.toLocaleString()} results</div>}
          {err && <div className="rounded bg-red-500/10 p-2 text-[11px] text-red-200">{err}</div>}
          <div className="grid grid-cols-2 gap-1.5">
            {items.map((it) => (
              <div key={it.id} className="overflow-hidden rounded-md border border-ink-700 bg-ink-800">
                <a href={it.sourceUrl} target="_blank" rel="noreferrer noopener" title="Open source page">
                  {it.thumbnail ? <img src={it.thumbnail} alt={it.name} loading="lazy" className="aspect-square w-full bg-ink-900 object-cover" /> : <div className="aspect-square w-full bg-ink-900" />}
                </a>
                <div className="space-y-1 p-1.5">
                  <div className="truncate text-[11px] font-medium" title={it.name}>
                    {it.name}
                  </div>
                  <div className="truncate text-[9px] text-ink-400" title={it.author ?? ''}>
                    {it.author ?? '—'}
                    {it.info ? ` · ${it.info}` : ''}
                  </div>
                  <div className="flex flex-wrap gap-0.5">
                    <Badge tone={it.license.commercialUse === false ? 'warn' : 'ok'} title={it.license.name}>
                      {it.license.name.replace('CC Attribution', 'CC BY').replace('-NonCommercial', '-NC').replace('-ShareAlike', '-SA').replace('-NoDerivs', '-ND').slice(0, 18)}
                    </Badge>
                  </div>
                  {dl?.id === it.id ? (
                    <div className="h-6 overflow-hidden rounded bg-ink-900">
                      <div className="h-full bg-accent/60 text-[9px] leading-6" style={{ width: `${Math.round(dl.p * 100)}%` }}>
                        &nbsp;{dl.label}
                      </div>
                    </div>
                  ) : (
                    <Button size="sm" className="w-full" disabled={!it.downloadable || !!dl} onClick={() => void download(it)} title={it.downloadable ? 'Download into the project' : 'Download not available in-app — open the source page'}>
                      {it.downloadable ? (kind === 'hdri' ? 'Use HDRI' : kind === 'texture' ? 'Get material' : 'Import') : pid === 'sketchfab' ? 'Connect account to import' : 'Open page only'}
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
          {loading && <div className="text-center text-[11px] text-ink-400">Loading…</div>}
          {next && !loading && (
            <Button size="sm" className="w-full" onClick={() => void search(next)}>
              Load more
            </Button>
          )}
          {!loading && !items.length && !err && <Empty>No results.</Empty>}
        </>
      )}
    </div>
  );
}
