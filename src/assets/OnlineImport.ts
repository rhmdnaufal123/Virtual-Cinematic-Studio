/**
 * Staged import of a downloaded 3D model (Sketchfab GLB or glTF ZIP) through the Import
 * Manager: Preparing → Downloading → Download complete → Verifying → Extracting (ZIP, in a
 * worker) → Parsing → Loading assets (project storage + engine load of meshes, materials,
 * textures, skins, animations) → Creating scene objects → Finalizing → Completed. Every stage
 * has a timeout; whatever a failed attempt created is removed again.
 */
import { unzip } from 'fflate';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import { Storage } from '@/project/Storage';
import type { AssetLicense, AssetMeta } from '@/project/types';
import { gltfExtensionReport, gltfStats, packGltf, parseGlb, type GltfJson } from './GlbWriter';
import { analyseCharacter, type CharacterInfo } from './CharacterAnalysis';
import { placeAsset, storeAsset } from './Importer';
import { ImportError, type ImportContext, type ImportOutcome } from './ImportManager';

export interface ModelImportSpec {
  provider: string;
  providerAssetId: string;
  name: string;
  license: AssetLicense;
  thumbnail: string | null;
  tags?: string[];
  /** fetches the file; progress gets (loaded, total) bytes (total 0 = unknown) */
  download: (onProgress: (loaded: number, total: number) => void, signal: AbortSignal) => Promise<Uint8Array>;
  /** open the environment setup instead of placing one object */
  asEnvironment?: boolean;
  /** place in the scene (default true) */
  place?: boolean;
  /**
   * Which file of the provider's was downloaded (Sketchfab: glb / gltf archive). An earlier import
   * of another variant is not reused; assets from before variants were recorded count as 'glb'.
   */
  variant?: string;
}

export type FileKind = 'glb' | 'zip' | 'gltf' | 'unknown';

/** What the downloaded bytes are, from their first bytes (not from a file name). */
export function sniff(bytes: Uint8Array): FileKind {
  if (bytes.length >= 12 && bytes[0] === 0x67 && bytes[1] === 0x6c && bytes[2] === 0x54 && bytes[3] === 0x46) return 'glb';
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 3 || bytes[2] === 5 || bytes[2] === 7)) return 'zip';
  let i = 0;
  while (i < bytes.length && i < 64 && (bytes[i] === 0x20 || bytes[i] === 0x0a || bytes[i] === 0x0d || bytes[i] === 0x09 || bytes[i] === 0xef || bytes[i] === 0xbb || bytes[i] === 0xbf)) i++;
  if (bytes[i] === 0x7b) return 'gltf';
  return 'unknown';
}

/** Checks references a malformed file would break the engine on (out-of-range node / mesh / skin ids, cycles). */
export function validateHierarchy(json: GltfJson): string | null {
  const j = json as GltfJson & { nodes?: Array<{ children?: number[]; mesh?: number; skin?: number }>; scenes?: Array<{ nodes?: number[] }>; skins?: Array<{ joints: number[] }> };
  const nodes = j.nodes ?? [];
  const meshes = j.meshes?.length ?? 0;
  const skins = j.skins?.length ?? 0;
  if (!nodes.length) return 'The file has no nodes (nothing to show).';
  const seenParent = new Map<number, number>();
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.mesh !== undefined && (n.mesh < 0 || n.mesh >= meshes)) return `Node ${i} refers to mesh ${n.mesh}, which does not exist.`;
    if (n.skin !== undefined && (n.skin < 0 || n.skin >= skins)) return `Node ${i} refers to skin ${n.skin}, which does not exist.`;
    for (const c of n.children ?? []) {
      if (c < 0 || c >= nodes.length) return `Node ${i} has a child ${c} that does not exist.`;
      if (seenParent.has(c)) return `Node ${c} has two parents (${seenParent.get(c)} and ${i}).`;
      seenParent.set(c, i);
    }
  }
  // cycles: walk up from every node
  for (let i = 0; i < nodes.length; i++) {
    let p = seenParent.get(i);
    let steps = 0;
    while (p !== undefined) {
      if (p === i || ++steps > nodes.length) return `The node hierarchy has a cycle at node ${i}.`;
      p = seenParent.get(p);
    }
  }
  for (const s of j.skins ?? []) for (const jt of s.joints ?? []) if (jt < 0 || jt >= nodes.length) return `A skin refers to joint node ${jt}, which does not exist.`;
  for (const sc of j.scenes ?? []) for (const r of sc.nodes ?? []) if (r < 0 || r >= nodes.length) return `A scene refers to node ${r}, which does not exist.`;
  return null;
}

function unzipAsync(bytes: Uint8Array, ctx: ImportContext): Promise<Record<string, Uint8Array>> {
  return new Promise((resolve, reject) => {
    // fflate decompresses in Web Workers: the page stays responsive on large archives
    const term = unzip(bytes, (err, data) => {
      ctx.signal.removeEventListener('abort', onAbort);
      if (err) reject(new ImportError('corrupted-archive', `The ZIP archive is damaged or incomplete (${err.message}).`));
      else resolve(data);
    });
    const onAbort = () => {
      term();
      reject(new DOMException('Import cancelled', 'AbortError'));
    };
    ctx.signal.addEventListener('abort', onAbort, { once: true });
  });
}

const UNSUPPORTED_IN_ZIP: Record<string, string> = {
  fbx: 'FBX', obj: 'OBJ', blend: 'Blender', usdz: 'USDZ', dae: 'Collada', '3ds': '3DS', max: '3ds Max', c4d: 'Cinema 4D'
};

/** Bytes → one GLB (packs glTF + buffers + textures). */
async function toGlb(bytes: Uint8Array, ctx: ImportContext): Promise<{ glb: Uint8Array; missing: string[] }> {
  const kind = sniff(bytes);
  if (kind === 'glb') return { glb: bytes, missing: [] };
  let files: Record<string, Uint8Array> = {};
  let gltfName: string | null = null;
  if (kind === 'zip') {
    ctx.stage('extracting', null, 'Unpacking the archive');
    files = await ctx.timeout(unzipAsync(bytes, ctx), 120000, 'Unpacking the archive');
    const names = Object.keys(files).filter((n) => !n.endsWith('/') && !n.startsWith('__MACOSX'));
    const glbName = names.find((n) => /\.glb$/i.test(n));
    if (glbName && sniff(files[glbName]) === 'glb') return { glb: files[glbName], missing: [] };
    gltfName = names.find((n) => /(^|\/)scene\.gltf$/i.test(n)) ?? names.find((n) => /\.gltf$/i.test(n)) ?? null;
    if (!gltfName) {
      const other = names.map((n) => (/\.([a-z0-9]+)$/i.exec(n)?.[1] ?? '').toLowerCase()).find((e) => UNSUPPORTED_IN_ZIP[e]);
      throw new ImportError('unsupported', other ? `The archive has a ${UNSUPPORTED_IN_ZIP[other]} file but no glTF; convert it to GLB (e.g. in Blender) and import that.` : 'The archive contains no glTF / GLB model.');
    }
  } else if (kind === 'gltf') {
    files = { 'scene.gltf': bytes };
    gltfName = 'scene.gltf';
  } else throw new ImportError('invalid-file', 'The downloaded file is not a GLB, glTF or ZIP (it may be an error page or a damaged download).');
  ctx.stage('parsing', 0, 'Reading glTF');
  let json: GltfJson;
  try {
    json = JSON.parse(new TextDecoder().decode(files[gltfName])) as GltfJson;
  } catch (e) {
    throw new ImportError('invalid-file', `The glTF file is not valid JSON (${(e as Error).message}).`);
  }
  const dir = gltfName.includes('/') ? gltfName.slice(0, gltfName.lastIndexOf('/') + 1) : '';
  const lower = new Map(Object.keys(files).map((k) => [k.toLowerCase(), k]));
  const find = (uri: string) => {
    const k = files[dir + uri] ? dir + uri : files[uri] ? uri : (lower.get((dir + uri).toLowerCase()) ?? lower.get(uri.toLowerCase()));
    return k ? files[k] : null;
  };
  ctx.stage('parsing', 0.3, 'Packing buffers and textures');
  return packGltf(json, async (uri) => find(uri));
}

export interface ModelImportResult extends ImportOutcome {
  asset: AssetMeta;
  objectId: string | null;
  character: CharacterInfo;
}

/** Runs the staged import; meant to be called from an ImportManager job. */
export async function runModelImport(ctx: ImportContext, spec: ModelImportSpec): Promise<ModelImportResult> {
  const st = () => useEditor.getState();
  ctx.stage('preparing', 0, 'Checking the project');
  const e = engine();
  if (!e) throw new ImportError('gpu', 'The renderer is not ready.');
  // already downloaded into this project (and still stored): reuse it, never a second copy
  const variantOf = (a: AssetMeta) => a.tags?.find((t) => t.startsWith('archive:'))?.slice(8) ?? 'glb';
  let asset: AssetMeta | null = st().project.assets.find((a) => a.provider === spec.provider && a.providerAssetId === spec.providerAssetId && a.type === 'model' && (!spec.variant || variantOf(a) === spec.variant)) ?? null;
  if (asset && !(await ctx.timeout(Storage.getBlob(asset.id), 30000, 'Reading project storage'))) asset = null;
  let character: CharacterInfo | null = asset?.stats?.character ?? null;
  let missing: string[] = [];
  const reused = !!asset;
  if (!asset) {
    // ── download (bytes cached for Retry) ──
    let bytes = ctx.cache.get('bytes') as Uint8Array | undefined;
    if (!bytes) {
      ctx.stage('downloading', null, 'Requesting download');
      bytes = await spec.download((loaded, total) => ctx.progress(total ? loaded / total : null, total ? `${(loaded / 1048576).toFixed(1)} of ${(total / 1048576).toFixed(1)} MB` : `${(loaded / 1048576).toFixed(1)} MB`), ctx.signal);
    }
    ctx.stage('downloaded', 1, `${(bytes.byteLength / 1048576).toFixed(1)} MB`);
    // ── verify ──
    ctx.stage('verifying', 0, 'Checking the file');
    if (!bytes.byteLength) throw new ImportError('invalid-file', 'The download is empty.');
    const kind = sniff(bytes);
    if (kind === 'unknown') throw new ImportError('invalid-file', 'The downloaded file is not a GLB, glTF or ZIP (it may be an error page or a damaged download).');
    if (kind === 'glb' && bytes.byteLength >= 12) {
      const declared = new DataView(bytes.buffer, bytes.byteOffset, 12).getUint32(8, true);
      if (declared > bytes.byteLength) throw new ImportError('interrupted', `The GLB is incomplete (${(bytes.byteLength / 1048576).toFixed(1)} of ${(declared / 1048576).toFixed(1)} MB) — the download was cut short. Retry.`);
    }
    const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (mem && bytes.byteLength > mem * 1024 * 1024 * 1024 * 0.25) throw new ImportError('memory', `This model (${(bytes.byteLength / 1048576).toFixed(0)} MB) is too large for this device's memory (${mem} GB). Choose a smaller model or one with lower texture resolution.`);
    // only verified bytes are kept for Retry; a damaged download is fetched again
    ctx.cache.set('bytes', bytes);
    // ── extract / parse ──
    const packed = await toGlb(bytes, ctx).catch((err) => {
      if (err instanceof ImportError && (err.kind === 'corrupted-archive' || err.kind === 'invalid-file')) ctx.cache.delete('bytes');
      throw err;
    });
    missing = packed.missing;
    ctx.stage('parsing', 0.7, 'Checking the scene hierarchy');
    let info;
    try {
      info = parseGlb(packed.glb);
    } catch (err) {
      throw new ImportError('invalid-file', `The model file is damaged (${(err as Error).message}).`);
    }
    const bad = validateHierarchy(info.json);
    if (bad) throw new ImportError('hierarchy', `Invalid model hierarchy: ${bad}`);
    const ext = gltfExtensionReport(info.json);
    if (ext.unsupported.length) throw new ImportError('unsupported', `The model requires ${ext.unsupported.join(', ')}, which this engine does not support.`);
    character = analyseCharacter(info.json, info.bin);
    // ── store ──
    ctx.stage('loading', 0, 'Saving into the project');
    const stats = { ...gltfStats(info.json), character };
    asset = await ctx.timeout(
      storeAsset({ name: spec.name, type: 'model', fileName: `${spec.providerAssetId}.glb`, data: new Blob([packed.glb as BlobPart], { type: 'model/gltf-binary' }), license: spec.license, provider: spec.provider, providerAssetId: spec.providerAssetId, thumbnail: spec.thumbnail, stats, tags: [...(spec.tags ?? []), ...(character.rigged ? ['character'] : []), ...(spec.variant ? [`archive:${spec.variant}`] : [])] }),
      60000,
      'Saving into project storage'
    ).catch((err) => {
      throw err instanceof ImportError ? err : new ImportError('storage', `Could not save the model into project storage: ${(err as Error).message}`);
    });
    const id = asset.id;
    ctx.created({ assetId: id });
    ctx.onRollback(async () => {
      st().removeAsset(id);
      engine()?.forgetContainer(id);
      await Storage.deleteBlob(id).catch(() => undefined);
    });
  }
  // ── engine load: meshes, materials, textures, skins, animations ──
  ctx.stage('loading', 0.3, 'Loading meshes, materials and textures');
  const loaded = await ctx.timeout(e.preloadModel(asset.id), 150000, 'Loading the model').catch((err) => {
    throw err instanceof ImportError ? err : new ImportError(/texture|image/i.test((err as Error).message) ? 'texture' : /material/i.test((err as Error).message) ? 'material' : 'unknown', `The model could not be loaded: ${(err as Error).message}`);
  });
  ctx.progress(1, `${loaded.meshes} meshes · ${loaded.materials} materials · ${loaded.textures} textures${loaded.skins ? ` · ${loaded.skins} skeleton${loaded.skins > 1 ? 's' : ''}` : ''}${loaded.animations.length ? ` · ${loaded.animations.length} clips` : ''}`);
  if (character && character.rigged && !loaded.skins) throw new ImportError('hierarchy', 'The file has a skeleton, but the engine loaded no skin for it.');
  // ── scene ──
  let objectId: string | null = null;
  const a = asset;
  if (spec.asEnvironment) {
    ctx.stage('creating', 0, 'Opening the environment setup');
    st().setEnvImport({ assetId: a.id });
  } else if (spec.place !== false) {
    ctx.stage('creating', 0, 'Adding to the scene');
    objectId = placeAsset(a);
    if (!objectId) throw new ImportError('unknown', 'The object could not be added to the scene.');
    const oid = objectId;
    ctx.created({ objectId: oid });
    ctx.onRollback(() => st().removeObjects([oid]));
    await ctx.timeout(e.waitObjectReady(oid), 60000, 'Showing the model in the scene');
  }
  ctx.stage('finalizing', 0, 'Finishing');
  st().updateAsset(a.id, (x) => void (x.lastUsedAt = Date.now()));
  const credit = `${spec.license.name}${spec.license.attributionRequired ? ' (credit the author)' : ''}`;
  const kinds = character ? character.kinds.map((k) => k[0].toUpperCase() + k.slice(1)).join(', ') : '';
  const message = `${spec.name}${reused ? ' (already in the project)' : ''} ${spec.asEnvironment ? 'ready — set it up as an environment' : objectId ? 'placed' : 'imported'}${kinds ? ` · ${kinds}` : ''} — ${credit}${missing.length ? ` · ${missing.length} missing texture${missing.length > 1 ? 's' : ''} replaced with white` : ''}`;
  return { message, asset: a, objectId, character: character ?? analyseCharacter({}, null) };
}
