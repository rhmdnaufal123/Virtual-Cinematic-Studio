import { unzipSync } from 'fflate';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import { Storage } from '@/project/Storage';
import { createId, makeObject, transform } from '@/project/defaults';
import { importProjectFile } from '@/project/ProjectIO';
import type { AssetLicense, AssetMeta, AssetType, Vec3T } from '@/project/types';
import { buildGlb, gltfExtensionReport, gltfStats, packGltf, parseGlb, type GltfJson, type MeshInput } from './GlbWriter';
import { analyseCharacter } from './CharacterAnalysis';

/** Mesh / material counts plus the character analysis (rig, clips, blendshapes) of a GLB. */
export function modelStats(glb: Uint8Array) {
  const { json, bin } = parseGlb(glb);
  return { ...gltfStats(json), character: analyseCharacter(json, bin) };
}
import { parseCube } from '@/rendering/CubeLut';
import { isSplatPly, parseMtl, parseObj, parsePlyMesh, parseStl, readPlyHeader } from './MeshParsers';

export const USER_LICENSE: AssetLicense = { name: 'User-provided (check your own rights)', url: null, attributionRequired: false, commercialUse: null, author: null, sourceUrl: null };

export interface ImportResult {
  file: string;
  ok: boolean;
  message: string;
  assetId?: string;
  /** Unit conversion the importer suggests when placing (OBJ in cm, STL in mm). */
  scale?: number;
}

/** Formats that need an offline converter — explained honestly instead of failing silently. */
const UNSUPPORTED: Record<string, string> = {
  fbx: 'FBX is a proprietary Autodesk format with no reliable in-browser loader. Convert it to GLB (Blender: File → Import FBX → Export glTF 2.0 Binary, or Autodesk FBX2glTF) and import the .glb.',
  usdz: 'USDZ/USD needs a USD runtime that is not available in the browser. Convert to GLB (Blender 3.x+ imports USD; Apple Reality Converter exports .glb via usdzconvert workflows).',
  usd: 'USD needs a USD runtime that is not available in the browser. Convert to GLB with Blender and import the .glb.',
  usda: 'USD needs a USD runtime that is not available in the browser. Convert to GLB with Blender and import the .glb.',
  usdc: 'USD needs a USD runtime that is not available in the browser. Convert to GLB with Blender and import the .glb.',
  blend: 'Blender files must be exported from Blender (File → Export → glTF 2.0 Binary).',
  dae: 'Collada is not supported directly. Convert to GLB (Blender imports .dae).',
  '3ds': '3DS is not supported directly. Convert to GLB (Blender).',
  abc: 'Alembic caches are not supported in the browser. Export as GLB with baked animation.',
  exr: 'OpenEXR decoding is not available in this build. Convert the HDRI to Radiance .hdr (e.g. with Blender, GIMP or Poly Haven’s .hdr download) and import that.',
  bvh: 'BVH motion files cannot yet be retargeted onto the built-in mannequins. Retarget in Blender onto a rigged character and import it as an animated GLB.',
  max: 'Native 3ds Max files cannot be read outside 3ds Max. Export GLB/FBX from Max and convert FBX to GLB.',
  c4d: 'Cinema 4D files cannot be read outside Cinema 4D. Export glTF from C4D.'
};

const TEXTURE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'ktx2', 'basis', 'avif']);
const AUDIO_EXT = new Set(['mp3', 'wav', 'ogg', 'oga', 'm4a', 'aac', 'flac', 'opus', 'webm']);

const ext = (name: string) => (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
const base = (name: string) => name.split('/').pop()!.replace(/\.[^.]+$/, '');

function mimeFor(e: string, type: AssetType): string {
  const map: Record<string, string> = { glb: 'model/gltf-binary', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif', ktx2: 'image/ktx2', hdr: 'image/vnd.radiance', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', aac: 'audio/aac', flac: 'audio/flac', opus: 'audio/opus', webm: 'audio/webm', ply: 'application/ply', sog: 'application/octet-stream', cube: 'text/plain' };
  return map[e] ?? (type === 'model' ? 'model/gltf-binary' : 'application/octet-stream');
}

export async function storeAsset(opts: { name: string; type: AssetType; fileName: string; data: Blob; license?: AssetLicense; provider?: string | null; providerAssetId?: string | null; stats?: AssetMeta['stats']; thumbnail?: string | null; tags?: string[]; description?: string }): Promise<AssetMeta> {
  const id = createId('asset');
  await Storage.putBlob(id, opts.data);
  const now = Date.now();
  const meta: AssetMeta = {
    id,
    name: opts.name,
    type: opts.type,
    fileName: opts.fileName,
    mime: opts.data.type || mimeFor(ext(opts.fileName), opts.type),
    size: opts.data.size,
    storage: 'local',
    remoteUrl: null,
    provider: opts.provider ?? null,
    providerAssetId: opts.providerAssetId ?? null,
    license: opts.license ?? USER_LICENSE,
    thumbnail: opts.thumbnail ?? null,
    tags: opts.tags ?? [],
    folder: opts.type,
    description: opts.description ?? '',
    favorite: false,
    createdAt: now,
    lastUsedAt: now,
    stats: opts.stats ?? null
  };
  useEditor.getState().addAsset(meta);
  return meta;
}

function extentOf(meshes: MeshInput[]) {
  let m = 0;
  for (const me of meshes) for (let i = 0; i < me.positions.length; i++) m = Math.max(m, Math.abs(me.positions[i]));
  return m;
}

/** Puts an imported asset into the scene at the drop point / in front of the camera. */
/** Returns the new scene object's id (models and splats), else null. */
export function placeAsset(meta: AssetMeta, point?: Vec3T | null, scale = 1): string | null {
  const s = useEditor.getState();
  const p = point ?? engine()?.placementPoint() ?? [0, 0, 0];
  s.updateAsset(meta.id, (a) => void (a.lastUsedAt = Date.now()));
  if (meta.type === 'model') {
    const o = makeObject('model', { assetId: meta.id, material: null, clip: meta.stats?.character?.clips[0]?.name ?? meta.stats?.animations?.[0] ?? null, physics: 'none' }, { name: meta.name, transform: transform(p, [0, 0, 0], [scale, scale, scale]) });
    s.addObject(o);
    return o.id;
  } else if (meta.type === 'splat') {
    // most splat captures are Y-down (COLMAP convention) → flip upright
    const o = makeObject('splat', { assetId: meta.id, quality: 'medium' }, { name: meta.name, transform: transform(p, [180, 0, 0], [1, 1, 1]) });
    s.addObject(o);
    return o.id;
  } else if (meta.type === 'hdri') {
    s.mutateScene((sc) => {
      sc.environment.sky.mode = 'hdri';
      sc.environment.sky.hdriAssetId = meta.id;
    });
  } else if (meta.type === 'audio') {
    const frame = Math.round(s.playback.frame);
    s.mutateScene((sc) => void sc.timeline.audio.push({ id: createId('aud'), assetId: meta.id, startFrame: frame, volume: 1, attachToId: null, kind: 'music' }));
  }
  return null;
}

/**
 * Imports dropped / picked files. Multi-file glTF (gltf + bin + textures) and OBJ + MTL are
 * matched by name within the same batch. ZIPs are expanded (or opened as projects).
 */
export async function importFiles(files: File[], opts: { place?: boolean; point?: Vec3T | null; previewModels?: boolean } = {}): Promise<ImportResult[]> {
  const place = opts.place ?? true;
  // with previewModels, models wait in the previewer (Import / Import and Place / Replace / Cancel)
  const doPlace = (meta: AssetMeta, point?: Vec3T | null, scale?: number) => {
    if (!place || (opts.previewModels && meta.type === 'model')) return;
    placeAsset(meta, point, scale);
  };
  const results: ImportResult[] = [];
  // expand ZIPs
  const all: File[] = [];
  for (const f of files) {
    if (ext(f.name) === 'zip') {
      const entries = unzipSync(new Uint8Array(await f.arrayBuffer()));
      if (entries['project.json']) {
        try {
          await importProjectFile(f);
          results.push({ file: f.name, ok: true, message: 'Project imported' });
        } catch (e) {
          results.push({ file: f.name, ok: false, message: (e as Error).message });
        }
        continue;
      }
      for (const [path, data] of Object.entries(entries)) if (!path.endsWith('/') && !path.startsWith('__MACOSX')) all.push(new File([data as BlobPart], path));
    } else all.push(f);
  }
  const byName = new Map<string, File>();
  for (const f of all) {
    byName.set(f.name.toLowerCase(), f);
    byName.set(f.name.split('/').pop()!.toLowerCase(), f);
  }
  const resolve = async (uri: string) => {
    const f = byName.get(uri.toLowerCase()) ?? byName.get(uri.split('/').pop()!.toLowerCase());
    return f ? new Uint8Array(await f.arrayBuffer()) : null;
  };
  const consumed = new Set<File>();
  // glTF first so their buffers/textures are not imported separately
  for (const f of all.filter((x) => ext(x.name) === 'gltf')) {
    try {
      const json = JSON.parse(await f.text()) as GltfJson;
      for (const b of json.buffers ?? []) if (b.uri && !b.uri.startsWith('data:')) consumed.add(byName.get(decodeURIComponent(b.uri).split('/').pop()!.toLowerCase())!);
      for (const i of json.images ?? []) if (i.uri && !i.uri.startsWith('data:')) consumed.add(byName.get(decodeURIComponent(i.uri).split('/').pop()!.toLowerCase())!);
      const { glb, missing } = await packGltf(json, resolve);
      const meta = await storeAsset({ name: base(f.name), type: 'model', fileName: `${base(f.name)}.glb`, data: new Blob([glb as BlobPart], { type: 'model/gltf-binary' }), stats: modelStats(glb), description: json.asset?.copyright ? `© ${json.asset.copyright}` : '' });
      doPlace(meta, opts.point);
      results.push({ file: f.name, ok: true, message: missing.length ? `Imported, but missing: ${missing.join(', ')} (drop them together with the .gltf)` : 'glTF packed to GLB', assetId: meta.id });
    } catch (e) {
      results.push({ file: f.name, ok: false, message: (e as Error).message });
    }
    consumed.add(f);
  }
  for (const f of all.filter((x) => ext(x.name) === 'obj')) {
    try {
      const text = await f.text();
      const mtlName = /^mtllib\s+(.+)$/m.exec(text)?.[1]?.trim();
      const mtlFile = mtlName ? byName.get(mtlName.toLowerCase()) ?? byName.get(mtlName.split('/').pop()!.toLowerCase()) : undefined;
      if (mtlFile) consumed.add(mtlFile);
      const meshes = parseObj(text, mtlFile ? parseMtl(await mtlFile.text()) : null);
      if (!meshes.length) throw new Error('No faces found in OBJ.');
      const extent = extentOf(meshes);
      const scale = extent > 50 ? 0.01 : 1; // centimetre-authored OBJs
      const glb = buildGlb(meshes);
      const meta = await storeAsset({ name: base(f.name), type: 'model', fileName: `${base(f.name)}.glb`, data: new Blob([glb as BlobPart], { type: 'model/gltf-binary' }), stats: modelStats(glb) });
      doPlace(meta, opts.point, scale);
      results.push({ file: f.name, ok: true, message: `OBJ converted to GLB${mtlFile ? ' with MTL colours' : ''}${scale !== 1 ? ' (scaled ×0.01, looked like cm units)' : ''}. Texture maps from MTL are not converted — assign them in the material editor.`, assetId: meta.id, scale });
    } catch (e) {
      results.push({ file: f.name, ok: false, message: (e as Error).message });
    }
    consumed.add(f);
  }
  for (const f of all) {
    if (consumed.has(f)) continue;
    const e = ext(f.name);
    try {
      if (e === 'glb') {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const info = parseGlb(bytes);
        const ext = gltfExtensionReport(info.json);
        const meta = await storeAsset({ name: base(f.name), type: 'model', fileName: f.name.split('/').pop()!, data: new Blob([bytes as BlobPart], { type: 'model/gltf-binary' }), stats: modelStats(bytes), description: info.json.asset?.copyright ? `© ${info.json.asset.copyright}` : '' });
        doPlace(meta, opts.point);
        results.push({ file: f.name, ok: true, message: gltfImportMessage(ext), assetId: meta.id });
      } else if (e === 'stl') {
        const meshes = parseStl(await f.arrayBuffer());
        const extent = extentOf(meshes);
        const scale = extent > 20 ? 0.001 : 1;
        const glb = buildGlb(meshes);
        const meta = await storeAsset({ name: base(f.name), type: 'model', fileName: `${base(f.name)}.glb`, data: new Blob([glb as BlobPart]), stats: modelStats(glb) });
        doPlace(meta, opts.point, scale);
        results.push({ file: f.name, ok: true, message: `STL converted (Z-up → Y-up${scale !== 1 ? ', mm → m' : ''})`, assetId: meta.id, scale });
      } else if (e === 'ply') {
        const bytes = new Uint8Array(await f.arrayBuffer());
        const h = readPlyHeader(bytes);
        if (isSplatPly(h)) {
          const meta = await storeAsset({ name: base(f.name), type: 'splat', fileName: f.name.split('/').pop()!, data: new Blob([bytes as BlobPart]) });
          doPlace(meta, opts.point);
          results.push({ file: f.name, ok: true, message: `Gaussian splat (${h.elements.find((x) => x.name === 'vertex')?.count.toLocaleString() ?? '?'} splats)`, assetId: meta.id });
        } else {
          const meshes = parsePlyMesh(bytes);
          const glb = buildGlb(meshes);
          const meta = await storeAsset({ name: base(f.name), type: 'model', fileName: `${base(f.name)}.glb`, data: new Blob([glb as BlobPart]), stats: modelStats(glb) });
          doPlace(meta, opts.point);
          results.push({ file: f.name, ok: true, message: 'PLY mesh converted to GLB', assetId: meta.id });
        }
      } else if (e === 'sog') {
        const meta = await storeAsset({ name: base(f.name), type: 'splat', fileName: f.name.split('/').pop()!, data: f });
        doPlace(meta, opts.point);
        results.push({ file: f.name, ok: true, message: 'Gaussian splat (SOG)', assetId: meta.id });
      } else if (e === 'hdr') {
        const meta = await storeAsset({ name: base(f.name), type: 'hdri', fileName: f.name.split('/').pop()!, data: f });
        doPlace(meta);
        results.push({ file: f.name, ok: true, message: 'HDRI imported and set as environment', assetId: meta.id });
      } else if (TEXTURE_EXT.has(e)) {
        const meta = await storeAsset({ name: base(f.name), type: 'texture', fileName: f.name.split('/').pop()!, data: f, thumbnail: e === 'ktx2' || e === 'basis' ? null : await imageThumb(f) });
        results.push({ file: f.name, ok: true, message: 'Texture added — assign it in a material', assetId: meta.id });
      } else if (AUDIO_EXT.has(e)) {
        const meta = await storeAsset({ name: base(f.name), type: 'audio', fileName: f.name.split('/').pop()!, data: f });
        doPlace(meta);
        results.push({ file: f.name, ok: true, message: 'Audio added to the timeline at the playhead', assetId: meta.id });
      } else if (e === 'cube') {
        const lut = parseCube(await f.text()); // validate before storing
        const meta = await storeAsset({ name: lut.title || base(f.name), type: 'lut', fileName: f.name.split('/').pop()!, data: f, description: `3D LUT ${lut.size}³` });
        results.push({ file: f.name, ok: true, message: `${lut.size}³ LUT added — choose it under Camera → Post / look`, assetId: meta.id });
      } else if (e === 'json') {
        await importProjectFile(f);
        results.push({ file: f.name, ok: true, message: 'Project imported' });
      } else if (UNSUPPORTED[e]) {
        results.push({ file: f.name, ok: false, message: UNSUPPORTED[e] });
      } else if (e === 'bin' || e === 'mtl') {
        results.push({ file: f.name, ok: false, message: 'Companion file — drop it together with its .gltf / .obj.' });
      } else {
        results.push({ file: f.name, ok: false, message: `Unsupported file type “.${e || '?'}”.` });
      }
    } catch (err) {
      results.push({ file: f.name, ok: false, message: (err as Error).message });
    }
  }
  return results;
}

async function imageThumb(f: Blob): Promise<string | null> {
  try {
    const bmp = await createImageBitmap(f);
    const c = document.createElement('canvas');
    const s = 96 / Math.max(bmp.width, bmp.height);
    c.width = Math.max(1, Math.round(bmp.width * s));
    c.height = Math.max(1, Math.round(bmp.height * s));
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  } catch {
    return null;
  }
}

/** Import message for a glTF / GLB: which decoders it uses, and required extensions the engine lacks. */
function gltfImportMessage(ext: { compression: string[]; unsupported: string[] }, prefix = 'Imported'): string {
  const names: Record<string, string> = { KHR_draco_mesh_compression: 'Draco', KHR_texture_basisu: 'KTX2/Basis', EXT_meshopt_compression: 'meshopt', KHR_meshopt_compression: 'meshopt' };
  const dec = [...new Set(ext.compression.map((e) => names[e]))];
  let m = dec.length ? `${prefix} (${dec.join(' + ')} compressed, decoded on load)` : prefix;
  if (ext.unsupported.length) m += ` — requires ${ext.unsupported.join(', ')}, which this engine does not support: it may not load`;
  return m;
}

export const ACCEPT = '.glb,.gltf,.bin,.obj,.mtl,.stl,.ply,.sog,.hdr,.exr,.png,.jpg,.jpeg,.webp,.avif,.ktx2,.basis,.mp3,.wav,.ogg,.m4a,.aac,.flac,.opus,.zip,.json,.cube,.fbx,.usdz,.usd,.bvh';
