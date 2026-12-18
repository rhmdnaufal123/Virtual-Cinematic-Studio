import { describe, expect, it } from 'vitest';
import { classifyError, concurrencyFor, ImportError, ImportManager, isActive, type ImportJob } from '@/assets/ImportManager';
import { analyseCharacter, classifyMaterial, humanoidSlot, imageSize, normaliseBoneName } from '@/assets/CharacterAnalysis';
import { packGltf, parseGlb, WHITE_PNG, type GltfJson } from '@/assets/GlbWriter';
import { clipTime, resolveClip } from '@/animation/clips';

const tick = () => new Promise((r) => setTimeout(r, 0));
const manager = (n = 2) => new ImportManager(n, false);

describe('ImportManager', () => {
  it('runs a job through its stages and completes only when run() resolves', async () => {
    const m = manager();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const { job, done } = m.start({
      key: 'k1',
      provider: 'test',
      name: 'A',
      kind: 'model',
      run: async (ctx) => {
        ctx.stage('downloading', 0.5, 'half');
        ctx.stage('downloaded', 1);
        ctx.stage('loading', null, 'engine');
        await gate;
        ctx.stage('creating', 0);
        return { message: 'ok' };
      }
    });
    await tick();
    const mid = m.get(job.id)!;
    expect(mid.state).toBe('loading');
    expect(mid.progress).toBeNull(); // indeterminate, not a fake percentage
    release();
    const r = await done;
    expect(r.state).toBe('completed');
    expect(r.progress).toBe(1);
    expect(r.log.map((l) => l.state)).toEqual(['queued', 'preparing', 'downloading', 'downloaded', 'loading', 'creating', 'finalizing', 'completed'].filter((s) => r.log.some((l) => l.state === s)));
    expect(r.log.at(-1)!.state).toBe('completed');
  });

  it('progress never reaches 100 % before completion', async () => {
    const m = manager();
    const seen: number[] = [];
    m.subscribe(() => {
      const j = m.jobs[0];
      if (j && isActive(j.state) && j.progress !== null) seen.push(j.progress);
    });
    await m.start({
      key: 'p',
      provider: 't',
      name: 'P',
      kind: 'model',
      run: async (ctx) => {
        for (const s of ['downloading', 'downloaded', 'verifying', 'extracting', 'parsing', 'loading', 'creating', 'finalizing'] as const) ctx.stage(s, 1);
        return { message: '' };
      }
    }).done;
    expect(seen.length).toBeGreaterThan(4);
    expect(Math.max(...seen)).toBeLessThan(1);
    // monotonic over the stages
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1] - 1e-9);
  });

  it('dedupes an active job with the same key', async () => {
    const m = manager();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const a = m.start({ key: 'same', provider: 't', name: 'A', kind: 'model', run: async () => (await gate, { message: '' }) });
    const b = m.start({ key: 'same', provider: 't', name: 'A', kind: 'model', run: async () => ({ message: '' }) });
    expect(b.duplicate).toBe(true);
    expect(b.job.id).toBe(a.job.id);
    expect(m.jobs.length).toBe(1);
    release();
    await a.done;
  });

  it('rolls back what a failed attempt created, in reverse order, and marks it retryable', async () => {
    const m = manager();
    const undone: string[] = [];
    const r = await m.start({
      key: 'f',
      provider: 't',
      name: 'F',
      kind: 'model',
      run: async (ctx) => {
        ctx.created({ assetId: 'a1' });
        ctx.onRollback(() => void undone.push('asset'));
        ctx.created({ objectId: 'o1' });
        ctx.onRollback(() => void undone.push('object'));
        throw new ImportError('timeout', 'Loading timed out');
      }
    }).done;
    expect(r.state).toBe('failed');
    expect(r.errorKind).toBe('timeout');
    expect(r.retryable).toBe(true);
    expect(r.assetIds).toEqual([]);
    expect(r.objectIds).toEqual([]);
    expect(undone).toEqual(['object', 'asset']);
  });

  it('cancel aborts the running attempt and rolls back', async () => {
    const m = manager();
    const undone: string[] = [];
    const { job, done } = m.start({
      key: 'c',
      provider: 't',
      name: 'C',
      kind: 'model',
      run: (ctx) =>
        new Promise((_, rej) => {
          ctx.onRollback(() => void undone.push('x'));
          ctx.signal.addEventListener('abort', () => rej(ctx.signal.reason));
        })
    });
    await tick();
    m.cancel(job.id);
    const r = await done;
    expect(r.state).toBe('cancelled');
    expect(undone).toEqual(['x']);
  });

  it('retry reuses the per-job cache and does not create a second job', async () => {
    const m = manager();
    let downloads = 0;
    let fail = true;
    const { job, done } = m.start({
      key: 'r',
      provider: 't',
      name: 'R',
      kind: 'model',
      run: async (ctx) => {
        if (!ctx.cache.has('bytes')) {
          downloads++;
          ctx.cache.set('bytes', new Uint8Array(4));
        }
        if (fail) throw new ImportError('gpu', 'context lost');
        return { message: 'done' };
      }
    });
    expect((await done).state).toBe('failed');
    fail = false;
    const r = await m.retry(job.id)!;
    expect(r.state).toBe('completed');
    expect(r.attempts).toBe(2);
    expect(downloads).toBe(1);
    expect(m.jobs.length).toBe(1);
  });

  it('a stage timeout fails the job instead of hanging', async () => {
    const m = manager();
    const r = await m.start({ key: 't', provider: 't', name: 'T', kind: 'model', run: async (ctx) => (await ctx.timeout(new Promise(() => undefined), 20, 'Loading'), { message: '' }) }).done;
    expect(r.state).toBe('failed');
    expect(r.errorKind).toBe('timeout');
  });

  it('limits concurrency and queues the rest', async () => {
    const m = manager(1);
    const gates: Array<() => void> = [];
    const mk = (k: string) => m.start({ key: k, provider: 't', name: k, kind: 'model', run: () => new Promise((r) => gates.push(() => r({ message: '' }))) });
    const a = mk('a');
    const b = mk('b');
    await tick();
    expect(m.get(a.job.id)!.state).not.toBe('queued');
    expect(m.get(b.job.id)!.state).toBe('queued');
    gates.shift()!();
    await a.done;
    await tick();
    expect(m.get(b.job.id)!.state).not.toBe('queued');
    gates.shift()!();
    await b.done;
  });

  it('classifies errors and picks a per-device concurrency', () => {
    expect(classifyError(new DOMException('x', 'AbortError')).kind).toBe('cancelled');
    expect(classifyError(new Error('HTTP 429 Too Many Requests')).kind).toBe('rate-limit');
    expect(classifyError(new RangeError('Array buffer allocation failed')).kind).toBe('memory');
    expect(classifyError(new Error('Failed to fetch')).kind).toBe('network');
    expect(concurrencyFor('phone')).toBe(1);
    expect(concurrencyFor('tablet')).toBe(2);
    expect(concurrencyFor('desktop')).toBeGreaterThanOrEqual(2);
  });

  it('job snapshots are immutable (React can compare them)', async () => {
    const m = manager();
    const snaps: ImportJob[][] = [];
    m.subscribe(() => snaps.push(m.jobs));
    await m.start({ key: 'i', provider: 't', name: 'I', kind: 'model', run: async () => ({ message: '' }) }).done;
    expect(new Set(snaps).size).toBe(snaps.length);
  });
});

/** a small skinned humanoid glTF (structure only; no buffers needed for the analysis) */
function humanoidGltf(): GltfJson {
  const names = ['Armature', 'mixamorig:Hips', 'mixamorig:Spine', 'mixamorig:Neck', 'mixamorig:Head', 'mixamorig:LeftArm', 'mixamorig:RightArm', 'mixamorig:LeftUpLeg', 'mixamorig:RightUpLeg', 'Body'];
  const nodes: Array<Record<string, unknown>> = names.map((name) => ({ name }));
  nodes[0].children = [1, 9];
  nodes[1].children = [2, 7, 8];
  nodes[2].children = [3, 5, 6];
  nodes[3].children = [4];
  nodes[9].mesh = 0;
  nodes[9].skin = 0;
  return {
    asset: { version: '2.0' },
    scenes: [{ nodes: [0] }],
    scene: 0,
    nodes,
    skins: [{ joints: [1, 2, 3, 4, 5, 6, 7, 8] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, targets: [{}, {}] }], extras: { targetNames: ['Blink', 'Smile'] } }],
    accessors: [{ count: 3, type: 'VEC3', componentType: 5126 }, { count: 2, type: 'SCALAR', componentType: 5126, max: [1.25] }],
    animations: [{ channels: [{}, {}], samplers: [{ input: 1 }] }, { name: 'Walk', channels: [{}], samplers: [{ input: 1 }] }],
    materials: [{ name: 'Body_Skin' }, { name: 'Hair_mat' }, { name: 'Eye_L' }, { name: 'Jacket' }, { name: 'Metal' }]
  } as unknown as GltfJson;
}

describe('CharacterAnalysis', () => {
  it('detects a rigged, animated humanoid with blendshapes', () => {
    const c = analyseCharacter(humanoidGltf(), null);
    expect(c.rigged).toBe(true);
    expect(c.animated).toBe(true);
    expect(c.humanoid).toBe(true);
    expect(c.kinds).toEqual(['rigged', 'animated', 'humanoid']);
    expect(c.joints).toBe(8);
    expect(c.rootBone).toBe('mixamorig:Hips');
    expect(c.humanoidMap.hips).toBe('mixamorig:Hips');
    expect(c.humanoidMap.leftUpperArm).toBe('mixamorig:LeftArm');
    expect(c.morphTargets).toBe(2);
    expect(c.morphNames).toEqual(['Blink', 'Smile']);
    // clip names follow the engine (glTF name, else animation_<index>)
    expect(c.clips.map((x) => x.name)).toEqual(['animation_0', 'Walk']);
    expect(c.clips[0].duration).toBeCloseTo(1.25);
    expect(c.materials.map((m) => m.group)).toEqual(['skin', 'hair', 'eye', 'clothing', 'other']);
  });

  it('a static mesh is not reported as rigged or animated', () => {
    const j = { asset: { version: '2.0' }, nodes: [{ name: 'Chair', mesh: 0 }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }] } as unknown as GltfJson;
    const c = analyseCharacter(j, null);
    expect(c.kinds).toEqual(['static']);
    expect(c.rigged || c.animated || c.humanoid).toBe(false);
  });

  it('a skinned quadruped is rigged but non-humanoid', () => {
    const j = { asset: { version: '2.0' }, nodes: [{ name: 'root', children: [1] }, { name: 'spine', children: [2] }, { name: 'tail' }], skins: [{ joints: [0, 1, 2] }] } as unknown as GltfJson;
    expect(analyseCharacter(j, null).kinds).toEqual(['rigged', 'non-humanoid']);
  });

  it('normalises common rig prefixes and sides', () => {
    expect(normaliseBoneName('mixamorig:LeftHand')).toBe(normaliseBoneName('LeftHand'));
    expect(humanoidSlot('Bip01 L Thigh')).toBe('leftUpperLeg');
    expect(humanoidSlot('upperarm_r')).toBe('rightUpperArm');
    expect(humanoidSlot('DEF-spine')).toBe('spine');
    expect(humanoidSlot('Camera')).toBeNull();
    expect(classifyMaterial('Eyelashes')).toBe('hair');
  });

  it('reads image sizes from PNG headers', () => {
    expect(imageSize(WHITE_PNG)).toEqual({ w: 1, h: 1 });
  });
});

describe('glTF packing', () => {
  it('a missing texture becomes a valid placeholder PNG (CRC checked)', async () => {
    const json = { asset: { version: '2.0' }, images: [{ uri: 'missing.jpg' }], textures: [{ source: 0 }] } as unknown as GltfJson;
    const { glb, missing } = await packGltf(json, async () => null);
    expect(missing).toEqual(['missing.jpg']);
    const info = parseGlb(glb);
    const img = (info.json.images as Array<{ bufferView: number; mimeType: string }>)[0];
    expect(img.mimeType).toBe('image/png');
    // verify every PNG chunk CRC of the placeholder
    const crcTable = Array.from({ length: 256 }, (_, n) => {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      return c >>> 0;
    });
    const crc = (b: Uint8Array) => {
      let c = 0xffffffff;
      for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8);
      return (c ^ 0xffffffff) >>> 0;
    };
    const dv = new DataView(WHITE_PNG.buffer);
    for (let i = 8; i < WHITE_PNG.length; ) {
      const len = dv.getUint32(i);
      expect(crc(WHITE_PNG.subarray(i + 4, i + 8 + len))).toBe(dv.getUint32(i + 8 + len));
      i += 12 + len;
    }
  });
});

describe('clip playback', () => {
  it('maps legacy clip names to engine track names', () => {
    expect(resolveClip('Animation 1', ['animation_0'])).toBe('animation_0');
    expect(resolveClip('Walk', ['Walk', 'Run'])).toBe('Walk');
    expect(resolveClip('Nope', ['Walk'])).toBeNull();
    expect(resolveClip(null, ['Walk'])).toBeNull();
  });

  it('clip time depends only on the time given (loop, hold, speed, offset)', () => {
    expect(clipTime(2.5, 2, 1, 0, true)).toBeCloseTo(0.5);
    expect(clipTime(2.5, 2, 1, 0, false)).toBe(2);
    expect(clipTime(1, 2, 0.5, 0.25, true)).toBeCloseTo(0.75);
    expect(clipTime(-0.5, 2, 1, 0, true)).toBeCloseTo(1.5);
    expect(clipTime(3, 0, 1, 0, true)).toBe(0);
    // scrubbing back and forth returns the same pose time
    expect(clipTime(7.3, 2, 1.5, 0, true)).toBe(clipTime(7.3, 2, 1.5, 0, true));
  });
});

import { DEFAULT_SF_FILTERS, SKETCHFAB_CATALOG, modelDetails, passesClientFilters, sketchfabSearchUrl, type SfModel } from '@/assets/SketchfabCatalog';

describe('Sketchfab characters', () => {
  it('has the human, professional and fantasy character categories', () => {
    const ids = SKETCHFAB_CATALOG.flatMap((g) => g.items.filter((i) => i.character).map((i) => i.label));
    for (const l of ['Male Adult', 'Female Child', 'Elderly Female', 'Teenager', 'Low Poly Human', 'Doctor', 'Nurse', 'Pharmacist', 'Patient', 'Police Officer', 'Film Crew', 'Robot', 'Alien', 'Historical']) expect(ids).toContain(l);
  });

  it('rigged filter is sent to the API; style / humanoid are keywords', () => {
    const u = new URL(sketchfabSearchUrl('', { ...DEFAULT_SF_FILTERS, category: 'char-doctor', rigged: 'yes', style: 'stylized', body: 'humanoid' }));
    expect(u.searchParams.get('rigged')).toBe('true');
    expect(u.searchParams.get('categories')).toBe('people');
    expect(u.searchParams.get('q')).toBe('doctor stylized humanoid');
  });

  it('never assumes a rig: confirmed only from a rigged search, tagged from tags, else unknown', () => {
    const m: SfModel = { uid: 'x', name: 'Guy', viewerUrl: '', tags: [{ slug: 'character' }] };
    expect(modelDetails(m).rig).toBe('unknown');
    expect(modelDetails(m, { riggedSearch: true }).rig).toBe('confirmed');
    expect(modelDetails({ ...m, tags: [{ slug: 'rigged' }, { slug: 'woman' }] }).rig).toBe('tagged');
    expect(modelDetails({ ...m, tags: [{ slug: 'woman' }] }).bodyHint).toBe('humanoid');
    expect(passesClientFilters(modelDetails(m), true, { ...DEFAULT_SF_FILTERS, rigged: 'yes' })).toBe(false);
  });
});
