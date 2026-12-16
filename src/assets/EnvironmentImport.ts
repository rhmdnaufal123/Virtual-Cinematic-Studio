/**
 * Turns an analysed environment GLB into scene objects: one group for the environment (its
 * transform holds the setup: unit scale, ground level, centre), named sub-groups from the
 * source hierarchy, and one model object per part, each showing its own glTF node of the shared
 * asset. Parts stay separate (select, move, hide, delete, re-material, light, collide each one);
 * nothing is merged. Architecture parts become floor / wall / ceiling snap surfaces.
 */
import { Mat4, Vec3 } from 'playcanvas';
import { useEditor } from '@/app/store';
import { makeObject, transform } from '@/project/defaults';
import type { AssetMeta, EnvironmentInfo, SceneObject, SnapSurfaceKind, Transform, Vec3T } from '@/project/types';
import { analyseEnvironment, partsForPreset, type EnvAnalysis, type EnvPreset, type PartRole } from './EnvironmentAnalysis';
import { parseGlb } from './GlbWriter';
import { bakedReport, defaultEnvLighting, type BakedReport, type RelightGltf, type RelightMode } from '@/lighting/EnvironmentRelight';

export interface EnvSetup {
  preset: EnvPreset;
  /** metres per glTF unit (detected; user can override) */
  scale: number;
  /** put the floor at y = 0 */
  groundLevel: boolean;
  /** centre the environment on the placement point */
  center: boolean;
  /** static collision for walk / fly and physics */
  collision: boolean;
  /** lock floors, walls and ceilings (Full Scene) */
  lockArchitecture: boolean;
  /** lighting: the scene's (baked light off), the file's own baked look, or both */
  lighting: RelightMode;
}

export function defaultSetup(a: EnvAnalysis, preset: EnvPreset = 'full'): EnvSetup {
  return { preset, scale: a.unitScale, groundLevel: true, center: true, collision: true, lockArchitecture: preset === 'full', lighting: 'scene' };
}

/** Material indices used by floors, walls and ceilings (an emissive map there is a lightmap). */
export function architectureMaterials(json: { nodes?: Array<{ mesh?: number }>; meshes?: Array<{ primitives: Array<{ material?: number }> }> }, a: EnvAnalysis): Set<number> {
  const out = new Set<number>();
  for (const p of a.parts) {
    if (!ARCH.has(p.role) || p.role === 'door' || p.role === 'window') continue;
    const mesh = json.nodes?.[p.node]?.mesh;
    for (const pr of mesh !== undefined ? json.meshes?.[mesh]?.primitives ?? [] : []) if (pr.material !== undefined) out.add(pr.material);
  }
  return out;
}

/** Baked lighting in an environment file (materials and lights), for the import dialog and the Inspector. */
export function environmentBakedReport(json: unknown, a: EnvAnalysis): BakedReport {
  return bakedReport(json as RelightGltf, architectureMaterials(json as never, a));
}

const SURFACE: Partial<Record<PartRole, SnapSurfaceKind>> = { floor: 'floor', stairs: 'floor', wall: 'wall', door: 'wall', window: 'wall', ceiling: 'ceiling' };
const ARCH = new Set<PartRole>(['floor', 'wall', 'ceiling', 'door', 'window', 'stairs', 'architecture']);

const r = (v: number, d = 4) => Math.round(v * 10 ** d) / 10 ** d;

/** glTF world matrix → object transform (degrees, XYZ like the rest of the app). */
export function matrixToTransform(m: number[]): Transform {
  const M = new Mat4();
  M.set(m);
  const p = M.getTranslation(new Vec3());
  const s = M.getScale(new Vec3());
  const e = M.getEulerAngles(new Vec3());
  return { position: [r(p.x), r(p.y), r(p.z)], rotation: [r(e.x, 3), r(e.y, 3), r(e.z, 3)], scale: [r(s.x, 5), r(s.y, 5), r(s.z, 5)] };
}

/** Builds (does not add) the objects for an environment. The first one is the environment group. */
export function buildEnvironmentObjects(meta: AssetMeta, a: EnvAnalysis, setup: EnvSetup, point: Vec3T = [0, 0, 0], baked?: BakedReport): SceneObject[] {
  const s = setup.scale;
  const pos: Vec3T = [point[0] - (setup.center ? a.center[0] * s : 0), point[1] - (setup.groundLevel ? a.ground * s : 0), point[2] - (setup.center ? a.center[1] * s : 0)];
  const env: EnvironmentInfo = {
    assetId: meta.id,
    preset: setup.preset,
    unitScale: s,
    ground: a.ground,
    center: a.center,
    navBounds: a.navBounds ? { min: [a.navBounds.min[0] * (s / a.unitScale), a.navBounds.min[1] * (s / a.unitScale)], max: [a.navBounds.max[0] * (s / a.unitScale), a.navBounds.max[1] * (s / a.unitScale)] } : null,
    counts: { ...a.counts },
    collision: setup.collision,
    lighting: defaultEnvLighting(setup.lighting ?? 'scene'),
    ...(baked ? { baked } : {})
  };
  const group = makeObject('group', { env }, { name: meta.name, transform: transform(pos, [0, 0, 0], [s, s, s]) });
  group.tags = ['environment', ...(meta.provider ? [meta.provider] : [])];
  const out: SceneObject[] = [group];
  const physics = setup.collision ? 'static' : 'none';
  if (setup.preset === 'static') {
    const whole = makeObject('model', { assetId: meta.id, material: null, clip: null, physics }, { name: `${meta.name} (static)`, parentId: group.id });
    whole.locked = true;
    whole.tags = ['env-part', 'env:architecture'];
    whole.snap = { surface: 'auto' };
    out.push(whole);
    return out;
  }
  const parts = partsForPreset(a, setup.preset);
  const groupIds = new Map<number, string>();
  for (const p of parts) {
    if (p.group === null || groupIds.has(p.group)) continue;
    const g = makeObject('group', {}, { name: a.groups[p.group].name, parentId: group.id });
    groupIds.set(p.group, g.id);
    out.push(g);
  }
  const used = new Map<string, number>();
  for (const p of parts) {
    const n = used.get(p.name) ?? 0;
    used.set(p.name, n + 1);
    const o = makeObject(
      'model',
      { assetId: meta.id, material: null, clip: null, physics, node: p.node, subtree: p.subtree, role: p.role },
      { name: n ? `${p.name} ${n + 1}` : p.name, parentId: p.group !== null ? groupIds.get(p.group)! : group.id, transform: matrixToTransform(p.matrix) }
    );
    o.tags = ['env-part', `env:${p.role}`];
    if (SURFACE[p.role]) o.snap = { surface: SURFACE[p.role] };
    if (setup.lockArchitecture && ARCH.has(p.role)) o.locked = true;
    out.push(o);
  }
  return out;
}

/** Reads, analyses and adds an environment asset to the scene; returns the group id. */
export async function importEnvironment(meta: AssetMeta, bytes: Uint8Array, setup?: Partial<EnvSetup>, point?: Vec3T): Promise<{ groupId: string; parts: number; analysis: EnvAnalysis }> {
  const json = parseGlb(bytes).json;
  const a = analyseEnvironment(json as never);
  const full = { ...defaultSetup(a, setup?.preset ?? 'full'), ...setup };
  const objs = buildEnvironmentObjects(meta, a, full, point ?? [0, 0, 0], environmentBakedReport(json, a));
  const s = useEditor.getState();
  s.addObjects(objs);
  s.select([objs[0].id]);
  return { groupId: objs[0].id, parts: objs.filter((o) => o.kind === 'model').length, analysis: a };
}
