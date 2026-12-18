import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor } from '@/app/store';
import type { AssetLicense } from '@/project/types';
import { Sketchfab, SketchfabRateLimit, sfLicense, sketchfabItem, sketchfabModel, sketchfabPage } from '@/assets/providers/OtherProviders';
import { SketchfabAccount, type SketchfabRoute } from '@/assets/providers/SketchfabAccount';
import { archiveLabel, archiveOptions, pickArchive, type SfArchiveChoice, type SfArchiveOption, DEFAULT_SF_FILTERS, SKETCHFAB_CATALOG, catalogItem, formatBytes, importCheck, loadFavourites, modelDetails, passesClientFilters, sketchfabSearchUrl, toggleFavourite, type SfDetails, type SfFavourite, type SfFilters, type SfLicenseFilter, type SfModel } from '@/assets/SketchfabCatalog';
import { Badge, Button, Modal, SearchField, Select, Tabs, cx } from '../components/ui';
import { Icon } from '../components/Icon';
import { SketchfabConnect } from '../panels/SketchfabConnect';

let initialCategory = '';
/** Open the Sketchfab browser, optionally on one category (e.g. 'office'). */
export function openSketchfabBrowser(category = '') {
  initialCategory = category;
  useEditor.getState().setUi({ dialog: 'sketchfab' });
}

const LICENSES: Array<{ value: SfLicenseFilter; label: string }> = [
  { value: 'any', label: 'Any licence' },
  { value: 'commercial', label: 'Commercial use OK' },
  { value: 'cc0', label: 'CC0 (public domain)' },
  { value: 'by', label: 'CC BY' },
  { value: 'by-sa', label: 'CC BY-SA' },
  { value: 'by-nd', label: 'CC BY-ND' },
  { value: 'by-nc', label: 'CC BY-NC' },
  { value: 'by-nc-sa', label: 'CC BY-NC-SA' },
  { value: 'by-nc-nd', label: 'CC BY-NC-ND' }
];

export const shortLicense = (n: string) => n.replace('CC Attribution', 'CC BY').replace('-NonCommercial', '-NC').replace('-ShareAlike', '-SA').replace('-NoDerivs', '-ND');

interface Entry {
  m: SfModel;
  d: SfDetails;
  lic: AssetLicense;
}
const entryOf = (m: SfModel, riggedSearch = false): Entry => ({
  m,
  d: modelDetails(m, { riggedSearch }),
  lic: sfLicense(m)
});
const RIG_LABEL: Record<SfDetails['rig'], string> = {
  confirmed: 'Rigged (Sketchfab rigged filter)',
  tagged: 'Tagged as rigged by the author — checked on import',
  unknown: 'Not stated — the skeleton is detected on import'
};
const thumbOf = (m: SfModel) => {
  const t = [...(m.thumbnails?.images ?? [])].sort((a, b) => a.width - b.width);
  return t.find((x) => x.width >= 256)?.url ?? t.at(-1)?.url ?? null;
};

/**
 * Sketchfab browser: catalogue of locations / outdoor / architecture / film sets / asset types,
 * search with the Data API's server-side filters (category, downloadable, licence, faces,
 * animated, PBR, sort) plus per-page size and texture filters, a preview with the official 3D
 * embed, licence checks, favourites, and import as one object or as an editable environment.
 * Search and preview are public API calls; downloads use the user's own connected account.
 */
export function SketchfabBrowser() {
  const close = () => useEditor.getState().setUi({ dialog: null });
  const [tab, setTab] = useState<'browse' | 'favourites'>('browse');
  const [q, setQ] = useState('');
  const [f, setF] = useState<SfFilters>(() => ({
    ...DEFAULT_SF_FILTERS,
    category: initialCategory
  }));
  const [models, setModels] = useState<SfModel[]>([]);
  /** the loaded pages came from a rigged=true search */
  const [riggedPages, setRiggedPages] = useState(false);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [sel, setSel] = useState<Entry | null>(null);
  const [show3d, setShow3d] = useState(false);
  const [favs, setFavs] = useState<SfFavourite[]>(() => loadFavourites());
  const [route, setRoute] = useState<SketchfabRoute | null>(null);
  const [account, setAccount] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [dl, setDl] = useState<{ p: number; label: string } | null>(null);
  // download archive: highest texture resolution by default (remembered on this device)
  const [archive, setArchiveState] = useState<SfArchiveChoice>(() => {
    const v = localStorage.getItem('vcs.sf.archive');
    return v === 'glb' || v === 'gltf' ? v : 'auto';
  });
  const setArchive = (v: SfArchiveChoice) => {
    setArchiveState(v);
    localStorage.setItem('vcs.sf.archive', v);
  };
  const abort = useRef<AbortController | null>(null);
  const dlAbort = useRef<AbortController | null>(null);
  const connected = !!route && route.via !== 'none';
  const cat = catalogItem(f.category);

  const refreshRoute = () => void SketchfabAccount.route().then(setRoute);
  useEffect(refreshRoute, []);
  useEffect(() => () => (abort.current?.abort(), dlAbort.current?.abort()), []);
  // rate-limit countdown
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const load = async (url: string, append: boolean) => {
    abort.current?.abort();
    const ac = new AbortController();
    abort.current = ac;
    setLoading(true);
    setErr(null);
    try {
      const page = await sketchfabPage(url, ac.signal);
      setModels((prev) => (append ? [...prev, ...page.results] : page.results));
      setRiggedPages(new URL(url).searchParams.get('rigged') === 'true');
      setNext(page.next);
    } catch (e) {
      if ((e as Error).name === 'AbortError') return;
      if (e instanceof SketchfabRateLimit) setCooldown(e.retryAfter);
      setErr((e as Error).message);
    } finally {
      if (abort.current === ac) setLoading(false);
    }
  };
  useEffect(() => {
    if (tab !== 'browse' || cooldown > 0) return;
    const t = setTimeout(() => void load(sketchfabSearchUrl(q, f), false), q ? 400 : 0);
    return () => clearTimeout(t);
  }, [q, f, tab]); // eslint-disable-line react-hooks/exhaustive-deps

  const entries = useMemo(() => models.map((m) => entryOf(m, riggedPages)), [models, riggedPages]);
  const visible = useMemo(() => entries.filter((e) => passesClientFilters(e.d, e.lic.commercialUse, f)), [entries, f]);
  const hidden = entries.length - visible.length;
  const isFav = (uid: string) => favs.some((x) => x.uid === uid);
  const fav = (e: Entry) =>
    setFavs((l) =>
      toggleFavourite(l, {
        uid: e.m.uid,
        name: e.m.name,
        thumbnail: thumbOf(e.m),
        author: e.lic.author,
        license: e.lic.name,
        viewerUrl: e.m.viewerUrl
      })
    );
  const set = <K extends keyof SfFilters>(k: K, v: SfFilters[K]) => setF((x) => ({ ...x, [k]: v }));

  const select = (e: Entry) => {
    setSel(e);
    setShow3d(false);
    refreshRoute(); // the account may have been connected elsewhere meanwhile
  };
  const openFavourite = async (x: SfFavourite) => {
    try {
      select(entryOf(await sketchfabModel(x.uid)));
    } catch (e) {
      if (e instanceof SketchfabRateLimit) setCooldown(e.retryAfter);
      useEditor.getState().toast((e as Error).message, 'error');
    }
  };

  const check = sel ? importCheck(sel.d, sel.lic, connected) : null;
  const doImport = async (asEnvironment: boolean) => {
    if (!sel || !Sketchfab.download) return;
    const ac = new AbortController();
    dlAbort.current = ac;
    setDl({ p: 0, label: 'Starting…' });
    try {
      const pick = pickArchive(archiveOptions(sel.m), archive);
      const r = await Sketchfab.download(sketchfabItem(sel.m, connected), {
        resolution: '1k',
        asEnvironment,
        // the archive Sketchfab reports with the largest textures (or the one chosen); none
        // reported: the one chosen, else Sketchfab's default (GLB)
        archive: pick?.id ?? (archive === 'auto' ? undefined : archive),
        signal: ac.signal,
        onProgress: (p, label) => setDl({ p, label })
      });
      useEditor.getState().toast(r.message, 'success');
      if (asEnvironment) close();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') useEditor.getState().toast((e as Error).message, 'error');
    } finally {
      setDl(null);
      dlAbort.current = null;
    }
  };

  const card = (e: Entry) => (
    <div key={e.m.uid} data-testid="sf-card" className={cx('group relative overflow-hidden rounded-md border bg-ink-800', sel?.m.uid === e.m.uid ? 'border-accent' : 'border-ink-700')}>
      <button type="button" className="block w-full text-left" onClick={() => select(e)} title="Preview">
        {thumbOf(e.m) ? <img src={thumbOf(e.m)!} alt={e.m.name} loading="lazy" className="aspect-video w-full bg-ink-900 object-cover" /> : <div className="aspect-video w-full bg-ink-900" />}
        <div className="space-y-1 p-1.5">
          <div className="truncate text-[11px] font-medium">{e.m.name}</div>
          <div className="truncate text-[9px] text-ink-400">{e.lic.author ?? '—'}</div>
          <div className="flex flex-wrap gap-0.5">
            {e.d.faces != null && (
              <Badge title={`${e.d.faces.toLocaleString()} faces`}>
                {e.d.polyClass ? `${e.d.polyClass} · ` : ''}
                {e.d.faces >= 1000 ? `${Math.round(e.d.faces / 1000)}k` : e.d.faces} f
              </Badge>
            )}
            {e.d.sizeBytes != null && <Badge title="GLB download size">{formatBytes(e.d.sizeBytes)}</Badge>}
            {!!e.d.textureMaxRes && <Badge title={`${e.d.textureCount ?? '?'} textures, largest ${e.d.textureMaxRes}px`}>{e.d.textureMaxRes >= 1024 ? `${Math.round(e.d.textureMaxRes / 1024)}K` : e.d.textureMaxRes} tex</Badge>}
            {e.d.animated && <Badge tone="info">Animated</Badge>}
            {e.d.rig !== 'unknown' && (
              <Badge tone="info" title={RIG_LABEL[e.d.rig]}>
                Rigged{e.d.rig === 'tagged' ? '?' : ''}
              </Badge>
            )}
            <Badge tone={e.lic.commercialUse === false ? 'warn' : 'ok'} title={e.lic.name}>
              {shortLicense(e.lic.name).slice(0, 14)}
            </Badge>
            {!e.d.downloadableOnSite && <Badge tone="warn">View only</Badge>}
          </div>
        </div>
      </button>
      <button type="button" aria-label={isFav(e.m.uid) ? 'Remove from favourites' : 'Add to favourites'} onClick={() => fav(e)} className={cx('absolute right-1 top-1 grid h-6 w-6 place-items-center rounded bg-black/55 text-[14px]', isFav(e.m.uid) ? 'text-accent' : 'text-white/80')}>
        {isFav(e.m.uid) ? '★' : '☆'}
      </button>
    </div>
  );

  return (
    <Modal title="Sketchfab — locations, sets & assets" onClose={close} huge>
      <div data-testid="sketchfab-browser" className="relative flex h-[min(76vh,760px)] min-h-[420px] gap-3">
        {/* catalogue */}
        <aside className="hidden w-44 shrink-0 space-y-2 overflow-y-auto pr-1 md:block" aria-label="Categories">
          <button type="button" onClick={() => set('category', '')} className={cx('w-full rounded px-2 py-1 text-left text-[11px]', !f.category ? 'bg-accent/20 text-accent' : 'hover:bg-ink-700')}>
            All of Sketchfab
          </button>
          {SKETCHFAB_CATALOG.map((g) => (
            <div key={g.id}>
              <div className="px-2 pb-0.5 text-[10px] font-semibold uppercase tracking-wide text-ink-400">{g.label}</div>
              {g.items.map((it) => (
                <button key={it.id} type="button" data-testid={`sf-cat-${it.id}`} onClick={() => set('category', it.id)} className={cx('w-full rounded px-2 py-0.5 text-left text-[11px]', f.category === it.id ? 'bg-accent/20 text-accent' : 'text-ink-200 hover:bg-ink-700')}>
                  {it.label}
                </button>
              ))}
            </div>
          ))}
        </aside>

        {/* search + results */}
        <section className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <Tabs
              value={tab}
              onChange={setTab}
              tabs={[
                { value: 'browse', label: 'Browse' },
                { value: 'favourites', label: `Favourites (${favs.length})` }
              ]}
            />
            <div className="flex-1" />
            <button type="button" onClick={() => setAccount((v) => !v)} className={cx('flex items-center gap-1 rounded px-2 py-1 text-[11px]', connected ? 'text-emerald-300' : 'text-amber-300', 'hover:bg-ink-700')}>
              <Icon name="user" size={12} />
              {route == null ? 'Account…' : connected ? `Connected${'user' in route && route.user ? ` · ${route.user.displayName}` : ''}` : 'Connect account to import'}
            </button>
          </div>
          {account && <SketchfabConnect onChange={refreshRoute} />}

          {tab === 'browse' ? (
            <>
              <div className="flex gap-2">
                <div className="flex-1">
                  <SearchField value={q} onChange={setQ} placeholder={cat ? `Search in ${cat.label}…` : 'Search props, furniture, characters, vehicles, buildings, interiors, locations…'} />
                </div>
                <Button size="sm" className="md:hidden" onClick={() => setFiltersOpen((v) => !v)}>
                  Filters
                </Button>
              </div>
              <div className={cx('grid grid-cols-2 gap-1 sm:grid-cols-4', !filtersOpen && 'max-md:hidden')} aria-label="Sketchfab filters">
                <Select
                  className="md:hidden"
                  value={f.category}
                  onChange={(v) => set('category', v)}
                  options={[
                    { value: '', label: 'All categories' },
                    ...SKETCHFAB_CATALOG.flatMap((g) =>
                      g.items.map((it) => ({
                        value: it.id,
                        label: it.label,
                        group: g.label
                      }))
                    )
                  ]}
                />
                <Select
                  value={f.downloadable}
                  onChange={(v) => set('downloadable', v)}
                  options={[
                    { value: 'yes', label: 'Downloadable only' },
                    { value: 'any', label: 'Include view-only' }
                  ]}
                />
                <Select value={f.license} onChange={(v) => set('license', v)} options={LICENSES} />
                <Select
                  value={f.poly}
                  onChange={(v) => set('poly', v)}
                  options={[
                    { value: 'any', label: 'Any polygon count' },
                    { value: 'low', label: 'Low poly (≤ 10k)' },
                    { value: 'medium', label: 'Medium (10k–100k)' },
                    { value: 'high', label: 'High poly (≥ 100k)' }
                  ]}
                />
                <Select
                  value={f.maxTexture}
                  onChange={(v) => set('maxTexture', v)}
                  options={[
                    { value: 0, label: 'Any texture size' },
                    { value: 1024, label: 'Textures ≤ 1K' },
                    { value: 2048, label: 'Textures ≤ 2K' },
                    { value: 4096, label: 'Textures ≤ 4K' }
                  ]}
                />
                <Select
                  value={f.maxSizeMB}
                  onChange={(v) => set('maxSizeMB', v)}
                  options={[
                    { value: 0, label: 'Any file size' },
                    { value: 10, label: '≤ 10 MB' },
                    { value: 25, label: '≤ 25 MB' },
                    { value: 50, label: '≤ 50 MB' },
                    { value: 100, label: '≤ 100 MB' },
                    { value: 250, label: '≤ 250 MB' }
                  ]}
                />
                <Select
                  value={f.motion}
                  onChange={(v) => set('motion', v)}
                  options={[
                    { value: 'any', label: 'Animated or static' },
                    { value: 'animated', label: 'Animated' },
                    { value: 'static', label: 'Static' }
                  ]}
                />
                <Select
                  value={f.pbr}
                  onChange={(v) => set('pbr', v)}
                  options={[
                    { value: 'any', label: 'Any material' },
                    { value: 'pbr', label: 'PBR materials' },
                    { value: 'non-pbr', label: 'Non-PBR' }
                  ]}
                />
                <Select
                  value={f.sort}
                  onChange={(v) => set('sort', v)}
                  options={[
                    { value: 'relevance', label: 'Relevance' },
                    { value: 'likes', label: 'Most liked' },
                    { value: 'views', label: 'Most viewed' },
                    { value: 'recent', label: 'Newest' }
                  ]}
                />
                <Select
                  value={f.rigged}
                  onChange={(v) => set('rigged', v)}
                  options={[
                    { value: 'any', label: 'Rigged or not' },
                    { value: 'yes', label: 'Rigged only' }
                  ]}
                />
                <Select
                  value={f.style}
                  onChange={(v) => set('style', v)}
                  options={[
                    { value: 'any', label: 'Any style' },
                    { value: 'realistic', label: 'Realistic (keyword)' },
                    { value: 'stylized', label: 'Stylized (keyword)' },
                    { value: 'lowpoly', label: 'Low poly (keyword)' }
                  ]}
                />
                <Select
                  value={f.body}
                  onChange={(v) => set('body', v)}
                  options={[
                    { value: 'any', label: 'Humanoid or not' },
                    { value: 'humanoid', label: 'Humanoid (keyword)' },
                    { value: 'non-humanoid', label: 'Non-humanoid (keyword)' }
                  ]}
                />
              </div>
              <div className="text-[10px] text-ink-400">
                {cat?.environment ? 'Full locations import best with “Import as environment” (separate, editable parts). ' : ''}
                {cat?.character ? 'Characters: “Rigged only” uses Sketchfab’s rig filter; style and humanoid are search keywords. The skeleton, clips and blendshapes are analysed on import. ' : ''}
                File size and texture size are checked on each page of results (Sketchfab’s search doesn’t filter them)
                {hidden > 0 ? ` — ${hidden} hidden on loaded pages` : ''}.
              </div>
              {err && (
                <div className="rounded bg-red-500/10 p-2 text-[11px] text-red-200" role="alert">
                  {err}
                  {cooldown > 0 && <span> Retry in {cooldown} s.</span>}
                  {cooldown === 0 && (
                    <button type="button" className="ml-2 underline" onClick={() => void load(sketchfabSearchUrl(q, f), false)}>
                      Retry
                    </button>
                  )}
                </div>
              )}
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className={cx('grid grid-cols-2 gap-2 sm:grid-cols-3', sel ? 'xl:grid-cols-4' : 'lg:grid-cols-4 xl:grid-cols-5')}>{visible.map(card)}</div>
                {loading && <div className="py-3 text-center text-[11px] text-ink-400">Loading…</div>}
                {!loading && !visible.length && !err && (
                  <div className="py-6 text-center text-[12px] text-ink-400">
                    No results
                    {hidden ? ' on this page with the size / texture filters — load more or relax them' : ''}.
                  </div>
                )}
                {next && !loading && cooldown === 0 && (
                  <Button size="sm" className="mt-2 w-full" onClick={() => void load(next, true)}>
                    Load more
                  </Button>
                )}
              </div>
            </>
          ) : (
            <div className="min-h-0 flex-1 overflow-y-auto">
              {!favs.length && <div className="py-6 text-center text-[12px] text-ink-400">No favourites yet — use ☆ on a result.</div>}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                {favs.map((x) => (
                  <div key={x.uid} className={cx('relative overflow-hidden rounded-md border bg-ink-800', sel?.m.uid === x.uid ? 'border-accent' : 'border-ink-700')}>
                    <button type="button" className="block w-full text-left" onClick={() => void openFavourite(x)}>
                      {x.thumbnail ? <img src={x.thumbnail} alt={x.name} loading="lazy" className="aspect-video w-full bg-ink-900 object-cover" /> : <div className="aspect-video w-full bg-ink-900" />}
                      <div className="p-1.5">
                        <div className="truncate text-[11px] font-medium">{x.name}</div>
                        <div className="truncate text-[9px] text-ink-400">
                          {x.author ?? '—'} · {shortLicense(x.license)}
                        </div>
                      </div>
                    </button>
                    <button type="button" aria-label="Remove from favourites" onClick={() => setFavs((l) => toggleFavourite(l, x))} className="absolute right-1 top-1 grid h-6 w-6 place-items-center rounded bg-black/55 text-[14px] text-accent">
                      ★
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* preview */}
        {sel && (
          <aside data-testid="sf-preview" className="absolute inset-0 z-10 flex flex-col gap-2 overflow-y-auto rounded-lg border border-ink-700 bg-ink-850 p-2 md:static md:w-80 md:shrink-0">
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1">
                <div className="text-[13px] font-semibold leading-tight">{sel.m.name}</div>
                <div className="text-[11px] text-ink-400">
                  by{' '}
                  {sel.d.authorUrl ? (
                    <a href={sel.d.authorUrl} target="_blank" rel="noreferrer noopener" className="text-accent hover:underline">
                      {sel.lic.author ?? 'unknown'}
                    </a>
                  ) : (
                    (sel.lic.author ?? 'unknown')
                  )}
                </div>
              </div>
              <button type="button" aria-label={isFav(sel.m.uid) ? 'Remove from favourites' : 'Add to favourites'} title="Add to favourites" onClick={() => fav(sel)} className={cx('text-[18px]', isFav(sel.m.uid) ? 'text-accent' : 'text-ink-300')}>
                {isFav(sel.m.uid) ? '★' : '☆'}
              </button>
            </div>
            <div className="aspect-video w-full overflow-hidden rounded bg-ink-900">
              {show3d && sel.d.embedUrl ? (
                <iframe title={`${sel.m.name} — 3D preview`} src={`${sel.d.embedUrl}?autostart=1&ui_theme=dark&ui_infos=0&ui_watermark=1&dnt=1`} className="h-full w-full" allow="autoplay; fullscreen; xr-spatial-tracking" allowFullScreen />
              ) : sel.d.thumbnailLarge ? (
                <img src={sel.d.thumbnailLarge} alt={sel.m.name} className="h-full w-full object-cover" />
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px]">
              <span className="text-ink-400">Licence</span>
              <a href={sel.lic.url ?? sel.m.viewerUrl} target="_blank" rel="noreferrer noopener" className="truncate text-accent hover:underline" title={sel.lic.name}>
                {shortLicense(sel.lic.name)}
              </a>
              <span className="text-ink-400">Polygons</span>
              <span>
                {sel.d.faces?.toLocaleString() ?? '—'} faces
                {sel.d.polyClass ? ` (${sel.d.polyClass})` : ''}
              </span>
              <span className="text-ink-400">Vertices</span>
              <span>{sel.d.vertices?.toLocaleString() ?? '—'}</span>
              <span className="text-ink-400">Download size</span>
              <span>{sel.d.sizeBytes != null ? formatBytes(sel.d.sizeBytes) : 'shown after sign-in'}</span>
              <span className="text-ink-400">Textures</span>
              <span>{sel.d.textureCount != null ? `${sel.d.textureCount}${sel.d.textureMaxRes ? `, up to ${sel.d.textureMaxRes}px` : ''}` : '—'}</span>
              <span className="text-ink-400">Formats</span>
              <span>{sel.d.formats.length ? sel.d.formats.join(', ') : '—'}</span>
              <span className="text-ink-400">Animation</span>
              <span>{sel.d.animated ? `${sel.m.animationCount} clip(s)` : 'none listed'}</span>
              <span className="text-ink-400">Rig</span>
              <span title={RIG_LABEL[sel.d.rig]}>{sel.d.rig === 'confirmed' ? 'Rigged' : sel.d.rig === 'tagged' ? 'Tagged “rigged”' : 'Detected on import'}</span>
              {sel.d.bodyHint && (
                <>
                  <span className="text-ink-400">Body (tags)</span>
                  <span>{sel.d.bodyHint === 'humanoid' ? 'Humanoid' : 'Non-humanoid'}</span>
                </>
              )}
              {sel.d.categories.length > 0 && (
                <>
                  <span className="text-ink-400">Category</span>
                  <span className="truncate">{sel.d.categories.join(', ')}</span>
                </>
              )}
            </div>
            {sel.d.description && <p className="line-clamp-3 text-[10px] text-ink-400">{sel.d.description}</p>}
            {check && (
              <div className="space-y-1 text-[10px]">
                {check.reason && <div className="rounded bg-amber-500/10 p-1.5 text-amber-200">{check.reason}</div>}
                {check.notes.map((n) => (
                  <div key={n} className="rounded bg-ink-900 p-1.5 text-ink-300">
                    {n}
                  </div>
                ))}
              </div>
            )}
            {!connected && check?.reason?.startsWith('Connect') && <SketchfabConnect onChange={refreshRoute} />}
            <ArchiveChoice options={archiveOptions(sel.m)} value={archive} onChange={setArchive} />
            {dl ? (
              <div className="space-y-1">
                <div className="h-6 overflow-hidden rounded bg-ink-900">
                  <div className="h-full bg-accent/60 text-[10px] leading-6" style={{ width: `${Math.round(dl.p * 100)}%` }}>
                    &nbsp;{dl.label}
                  </div>
                </div>
                <Button size="sm" className="w-full" onClick={() => dlAbort.current?.abort()}>
                  Cancel download
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-1">
                <Button size="sm" onClick={() => setShow3d((v) => !v)} disabled={!sel.d.embedUrl}>
                  {show3d ? 'Picture' : 'Preview 3D'}
                </Button>
                <a href={sel.m.viewerUrl} target="_blank" rel="noreferrer noopener" className="flex items-center justify-center gap-1 rounded-md bg-ink-700 px-2 text-[11px] hover:bg-ink-600">
                  <Icon name="link" size={12} /> Sketchfab page
                </a>
                <Button size="sm" variant={cat?.environment ? 'default' : 'primary'} disabled={!check?.ok} onClick={() => void doImport(false)}>
                  {cat?.character ? 'Import character' : 'Import as object'}
                </Button>
                {!cat?.character && (
                  <Button size="sm" variant={cat?.environment ? 'primary' : 'default'} disabled={!check?.ok} onClick={() => void doImport(true)}>
                    Import as environment
                  </Button>
                )}
                <Button size="sm" onClick={() => fav(sel)}>
                  {isFav(sel.m.uid) ? '★ Favourite' : '☆ Add to favourites'}
                </Button>
                <Button size="sm" onClick={() => setSel(null)}>
                  Cancel
                </Button>
              </div>
            )}
            <p className="text-[9px] leading-3 text-ink-500">Search and preview use Sketchfab’s public API and official viewer. Downloads go through your own account; the licence and author credit are saved with the asset and exported in CREDITS.txt.</p>
          </aside>
        )}
      </div>
    </Modal>
  );
}

/**
 * Which file to download: the archive with the highest texture resolution (Sketchfab reports it per
 * archive), or the GLB / glTF ZIP explicitly. Nothing is downsized on import: textures arrive at the
 * resolution of the archive (environment import offers an optional cap, keeping the original).
 */
function ArchiveChoice({ options, value, onChange }: { options: SfArchiveOption[]; value: SfArchiveChoice; onChange: (v: SfArchiveChoice) => void }) {
  const best = pickArchive(options, 'auto');
  const known = options.length > 0;
  const choices = [
    { value: 'auto', label: known && best ? `Full resolution — best archive (${archiveLabel(best)})` : 'Full resolution — best archive' },
    ...(known ? options : [{ id: 'glb', textureMaxRes: null, textureCount: null, size: null } as SfArchiveOption, { id: 'gltf', textureMaxRes: null, textureCount: null, size: null } as SfArchiveOption]).map((o) => ({ value: o.id, label: archiveLabel(o) }))
  ];
  const chosen = pickArchive(options, value);
  const differ = known && options.length > 1 && options[0].textureMaxRes !== options[1].textureMaxRes;
  return (
    <div className="space-y-1 text-[10px]" data-testid="sf-archive">
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-ink-400">Download</span>
        <Select value={value} onChange={(v) => onChange(v as SfArchiveChoice)} options={choices} />
      </div>
      <div className="leading-4 text-ink-500" data-testid="sf-archive-note" data-pick={chosen?.id ?? ''}>
        {known
          ? `${chosen ? `Downloads the ${chosen.id === 'glb' ? 'GLB' : 'glTF ZIP'}${chosen.textureMaxRes ? ` (textures up to ${chosen.textureMaxRes} px)` : ''}. ` : ''}${differ ? 'The archives differ in texture resolution. ' : ''}Textures are kept as downloaded (no automatic reduction).`
          : 'Sketchfab shows each archive’s texture size after you connect your account. Textures are kept as downloaded (no automatic reduction).'}
      </div>
    </div>
  );
}
