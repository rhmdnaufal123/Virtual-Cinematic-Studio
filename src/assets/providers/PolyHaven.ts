import { useEditor } from '@/app/store';
import { defaultMaterial } from '@/project/defaults';
import { packGltf, type GltfJson } from '../GlbWriter';
import { placeAsset, storeAsset } from '../Importer';
import { imports } from '@/app/imports';
import { ImportError } from '../ImportManager';
import { runModelImport } from '../OnlineImport';
import { downloadJob, followJob } from './jobs';
import { fetchBytes, fetchJson } from './net';
import type { AssetProvider, DownloadOptions, DownloadResult, ProviderItem, ProviderKind } from './types';

/**
 * Poly Haven (https://polyhaven.com) — CC0 HDRIs, textures and models via the public API
 * (https://api.polyhaven.com). The API is CORS-enabled. Per Poly Haven's API terms the UI shows
 * a visible “Powered by Poly Haven” credit and never implies endorsement.
 */
const API = 'https://api.polyhaven.com';
const LICENSE = { name: 'CC0 1.0 (Public Domain)', url: 'https://polyhaven.com/license', attributionRequired: false, commercialUse: true } as const;
const TYPE: Record<ProviderKind, string> = { hdri: 'hdris', texture: 'textures', model: 'models' };
const PAGE = 36;

interface PhAsset {
  name: string;
  categories?: string[];
  tags?: string[];
  authors?: Record<string, string>;
  polycount?: number;
  max_resolution?: [number, number];
  download_count?: number;
}

const listCache = new Map<ProviderKind, Promise<Array<[string, PhAsset]>>>();

function list(kind: ProviderKind, signal?: AbortSignal) {
  let p = listCache.get(kind);
  if (!p) {
    p = fetchJson<Record<string, PhAsset>>(`${API}/assets?t=${TYPE[kind]}`, signal).then((d) => Object.entries(d).sort((a, b) => (b[1].download_count ?? 0) - (a[1].download_count ?? 0)));
    p.catch(() => listCache.delete(kind));
    listCache.set(kind, p);
  }
  return p;
}

function toItem(id: string, a: PhAsset, kind: ProviderKind): ProviderItem {
  const author = a.authors ? Object.keys(a.authors).join(', ') : null;
  return {
    id,
    name: a.name,
    kind,
    thumbnail: `https://cdn.polyhaven.com/asset_img/thumbs/${id}.png?width=256&height=256`,
    author,
    license: { ...LICENSE, author, sourceUrl: `https://polyhaven.com/a/${id}` },
    sourceUrl: `https://polyhaven.com/a/${id}`,
    info: kind === 'model' && a.polycount ? `${a.polycount.toLocaleString()} polys` : a.max_resolution ? `up to ${Math.round(a.max_resolution[0] / 1024)}K` : undefined,
    downloadable: true
  };
}

type Files = Record<string, Record<string, Record<string, { url: string; size: number; include?: Record<string, { url: string; size: number }> }>>>;

function pickRes<T>(byRes: Record<string, T> | undefined, want: string): [string, T] | null {
  if (!byRes) return null;
  if (want === 'max') {
    // the highest resolution offered ('16k' > '8k' > … by the number)
    const keys = Object.keys(byRes).filter((k) => /^\d+k$/i.test(k)).sort((a, b) => parseInt(b) - parseInt(a));
    return keys.length ? [keys[0], byRes[keys[0]]] : null;
  }
  const order = ['1k', '2k', '4k', '8k'];
  const start = Math.max(0, order.indexOf(want));
  for (let i = start; i >= 0; i--) if (byRes[order[i]]) return [order[i], byRes[order[i]]];
  for (const r of order) if (byRes[r]) return [r, byRes[r]];
  return null;
}

export const PolyHaven: AssetProvider = {
  id: 'polyhaven',
  name: 'Poly Haven',
  homepage: 'https://polyhaven.com',
  kinds: ['hdri', 'texture', 'model'],
  credit: 'Powered by Poly Haven — CC0 assets. Poly Haven does not endorse this app.',
  access: 'direct',
  async search(query, kind, cursor, signal) {
    const all = await list(kind, signal);
    const q = query.trim().toLowerCase();
    const hits = q ? all.filter(([id, a]) => `${id} ${a.name} ${(a.tags ?? []).join(' ')} ${(a.categories ?? []).join(' ')}`.toLowerCase().includes(q)) : all;
    const start = cursor ? Number(cursor) : 0;
    return { items: hits.slice(start, start + PAGE).map(([id, a]) => toItem(id, a, kind)), next: start + PAGE < hits.length ? String(start + PAGE) : null, total: hits.length };
  },
  download(item, opts) {
    // models run the full staged import (verify, parse, engine load, placement); HDRIs and
    // texture sets run as simple download jobs
    if (item.kind === 'model')
      return (async () => {
        const { job, done } = imports.start({
          key: `polyhaven:${item.id}:${opts.resolution}`,
          provider: 'polyhaven',
          name: item.name,
          kind: 'model',
          run: (ctx) =>
            runModelImport(ctx, {
              provider: 'polyhaven',
              providerAssetId: item.id,
              name: item.name,
              license: item.license,
              thumbnail: item.thumbnail,
              tags: ['polyhaven'],
              download: (onBytes, signal) => polyHavenModel(item, opts.resolution, onBytes, signal)
            })
        });
        return followJob(job.id, done, opts);
      })();
    return downloadJob(`polyhaven:${item.id}:${opts.resolution}`, 'polyhaven', item.name, item.kind === 'hdri' ? 'hdri' : 'texture', opts, (o) => polyHavenDownload(item, o));
  }
};

/** Poly Haven glTF + its files, packed into one GLB (missing files become placeholders). */
async function polyHavenModel(item: ProviderItem, res: DownloadOptions['resolution'], onBytes: (loaded: number, total: number) => void, signal: AbortSignal): Promise<Uint8Array> {
  const files = await fetchJson<Files>(`${API}/files/${item.id}`, signal);
  const r = pickRes(files.gltf, res);
  const g = r?.[1].gltf;
  if (!g) throw new ImportError('unsupported', 'No glTF available for this model.');
  const json = JSON.parse(new TextDecoder().decode(await fetchBytes(g.url, undefined, signal))) as GltfJson;
  const include = g.include ?? {};
  const paths = Object.keys(include);
  const total = paths.reduce((n, p) => n + (include[p].size ?? 0), 0);
  let loaded = 0;
  const cache = new Map<string, Uint8Array>();
  await Promise.all(
    paths.map(async (p) => {
      const b = await fetchBytes(include[p].url, undefined, signal);
      cache.set(p, b);
      loaded += b.byteLength;
      onBytes(loaded, Math.max(total, loaded));
    })
  );
  const { glb } = await packGltf(json, async (uri) => cache.get(uri) ?? cache.get(uri.replace(/^\.\//, '')) ?? null);
  return glb;
}

async function polyHavenDownload(item: ProviderItem, opts: DownloadOptions): Promise<DownloadResult> {
    const files = await fetchJson<Files>(`${API}/files/${item.id}`, opts.signal);
    const prog = (label: string) => (l: number, t: number) => opts.onProgress?.(t ? l / t : 0, label);
    const common = { license: item.license, provider: 'polyhaven', providerAssetId: item.id, thumbnail: item.thumbnail, tags: ['polyhaven'] };
    if (item.kind === 'hdri') {
      const r = pickRes(files.hdri, opts.resolution);
      if (!r?.[1].hdr) throw new Error('No .hdr file available for this HDRI.');
      const bytes = await fetchBytes(r[1].hdr.url, prog(`Downloading ${r[0]} HDRI`), opts.signal);
      const meta = await storeAsset({ ...common, name: `${item.name} (${r[0]})`, type: 'hdri', fileName: `${item.id}_${r[0]}.hdr`, data: new Blob([bytes as BlobPart], { type: 'image/vnd.radiance' }) });
      placeAsset(meta);
      return { assetIds: [meta.id], type: 'hdri', message: `${item.name} set as environment` };
    }
    // texture set → texture assets + a material applied to the selected prop/model
    const maps: Array<[string, keyof ReturnType<typeof defaultMaterial>['maps']]> = [
      ['Diffuse', 'baseColor'],
      ['nor_gl', 'normal'],
      ['Rough', 'roughness'],
      ['AO', 'ao'],
      ['Displacement', 'height']
    ];
    const mat = defaultMaterial('#ffffff');
    const ids: string[] = [];
    let i = 0;
    for (const [key, slot] of maps) {
      const r = pickRes(files[key], opts.resolution);
      const f = r?.[1].jpg ?? r?.[1].png;
      if (!f) continue;
      opts.onProgress?.(i++ / maps.length, `Downloading ${key}`);
      const bytes = await fetchBytes(f.url, undefined, opts.signal);
      const meta = await storeAsset({ ...common, name: `${item.name} ${key} ${r![0]}`, type: 'texture', fileName: f.url.split('/').pop()!, data: new Blob([bytes as BlobPart], { type: f.url.endsWith('.png') ? 'image/png' : 'image/jpeg' }) });
      mat.maps[slot] = meta.id;
      ids.push(meta.id);
    }
    mat.roughness = 1;
    mat.tiling = [2, 2];
    const s = useEditor.getState();
    const sel = s.selection[0] ? s.scene().objects[s.selection[0]] : null;
    if (sel && (sel.kind === 'prop' || sel.kind === 'model')) {
      s.updateObject(sel.id, (o) => void ((o.kind === 'prop' || o.kind === 'model') && (o.data.material = mat)));
      return { assetIds: ids, type: 'texture', message: `${item.name} applied to ${sel.name}` };
    }
    return { assetIds: ids, type: 'texture', message: `${ids.length} maps added — select a prop and pick them in the material editor` };
}
