/**
 * Stage console: one control surface for many stage fixtures at once (a lighting desk in
 * miniature). Operations are pure edits of the scene's light data, applied together as one undo
 * step by the UI; spreads (chases, waves, fans) are worked out across the chosen fixtures in
 * their order across the rig.
 */
import type { HeadProgram, LedFxMode, LightData, SceneDoc, SceneObject, Vec3T } from '@/project/types';
import { getFixture } from './Fixtures';
import { defaultFx } from './LedFx';
import { defaultHead, groupOffsets } from './MovingHead';

export type ConsoleScope = { kind: 'all' } | { kind: 'selection' } | { kind: 'group'; name: string } | { kind: 'heads' };

type LightObj = SceneObject & { kind: 'light'; data: LightData };

const isLight = (o: SceneObject | undefined): o is LightObj => !!o && o.kind === 'light';

/** Stage fixtures of a scene (stage category or with a moving head). */
export function isStageLight(o: SceneObject | undefined): o is LightObj {
  return isLight(o) && (getFixture(o.data.fixtureId).category === 'stage' || !!o.data.head);
}

/** Group names in use, in scene order. */
export function stageGroups(scene: Pick<SceneDoc, 'objects' | 'order'>): string[] {
  const out: string[] = [];
  for (const id of scene.order) {
    const o = scene.objects[id];
    const g = isLight(o) ? o.data.stageGroup : undefined;
    if (g && !out.includes(g)) out.push(g);
  }
  return out;
}

/** World-ish position (sum of parent offsets; rigs are groups at their own position). */
function posOf(scene: Pick<SceneDoc, 'objects'>, o: SceneObject): Vec3T {
  const p: Vec3T = [...o.transform.position] as Vec3T;
  let parent = o.parentId ? scene.objects[o.parentId] : undefined;
  let guard = 0;
  while (parent && guard++ < 16) {
    for (let a = 0; a < 3; a++) p[a] += parent.transform.position[a];
    parent = parent.parentId ? scene.objects[parent.parentId] : undefined;
  }
  return p;
}

/**
 * Lights the console acts on, ordered across the rig (along its longest horizontal extent), so
 * chases run from one side to the other and fans open symmetrically.
 */
export function consoleTargets(scene: Pick<SceneDoc, 'objects' | 'order'>, scope: ConsoleScope, selection: string[]): string[] {
  let objs: LightObj[];
  if (scope.kind === 'selection') objs = selection.map((id) => scene.objects[id]).filter(isLight);
  else objs = scene.order.map((id) => scene.objects[id]).filter(isStageLight);
  if (scope.kind === 'group') objs = objs.filter((o) => o.data.stageGroup === scope.name);
  if (scope.kind === 'heads') objs = objs.filter((o) => !!o.data.head);
  if (objs.length < 2) return objs.map((o) => o.id);
  const ps = objs.map((o) => posOf(scene, o));
  const span = (a: number) => Math.max(...ps.map((p) => p[a])) - Math.min(...ps.map((p) => p[a]));
  const axis = span(0) >= span(2) ? 0 : 2;
  return objs
    .map((o, i) => ({ id: o.id, k: ps[i][axis], y: ps[i][1] }))
    .sort((a, b) => a.k - b.k || a.y - b.y)
    .map((x) => x.id);
}

export type ConsoleOp =
  | { kind: 'program'; program: HeadProgram; speed: number; size: number; tiltSize: number; spread: number }
  | { kind: 'position'; pan: number; tilt: number }
  | { kind: 'follow'; targetId: string | null }
  | { kind: 'colour'; color: string }
  | { kind: 'white'; kelvin: number }
  | { kind: 'fx'; mode: LedFxMode; speed: number; spread: number }
  | { kind: 'dimmer'; value: number }
  | { kind: 'zoom'; beam: number }
  | { kind: 'group'; name: string };

/** Applies one console operation to the lights `ids` (in rig order) of a draft scene. Returns how many fixtures it changed. */
export function applyConsole(scene: SceneDoc, ids: string[], op: ConsoleOp): number {
  const lights = ids.map((id) => scene.objects[id]).filter(isLight);
  const heads = lights.filter((o) => !!o.data.head);
  let n = 0;
  switch (op.kind) {
    case 'program': {
      const off = groupOffsets(heads.length, op.spread);
      heads.forEach((o, i) => {
        const h = (o.data.head = { ...(o.data.head ?? defaultHead()) });
        h.program = op.program;
        h.speed = op.speed;
        h.size = getFixture(o.data.fixtureId).head?.pan === 0 ? 0 : op.size;
        h.tiltSize = op.tiltSize;
        h.phase = off[i].phase;
        h.fan = off[i].fan;
        n++;
      });
      break;
    }
    case 'position':
      for (const o of heads) {
        const spec = getFixture(o.data.fixtureId).head;
        const h = (o.data.head = { ...o.data.head! });
        h.program = 'static';
        h.pan = spec?.pan === 0 ? 0 : op.pan;
        h.tilt = op.tilt;
        n++;
      }
      break;
    case 'follow':
      for (const o of heads) {
        const h = (o.data.head = { ...o.data.head! });
        h.program = op.targetId ? 'follow' : 'static';
        h.targetId = op.targetId;
        n++;
      }
      break;
    case 'colour':
      for (const o of lights) {
        if (!getFixture(o.data.fixtureId).rgb) continue;
        o.data.useKelvin = false;
        o.data.color = op.color;
        n++;
      }
      break;
    case 'white':
      for (const o of lights) {
        const r = getFixture(o.data.fixtureId).kelvinRange;
        o.data.useKelvin = true;
        o.data.kelvin = r ? Math.max(r[0], Math.min(r[1], op.kelvin)) : op.kelvin;
        n++;
      }
      break;
    case 'fx': {
      const off = groupOffsets(lights.length, op.spread);
      lights.forEach((o, i) => {
        if (op.mode === 'static') o.data.fx = null;
        else {
          const prev = o.data.fx;
          o.data.fx = { ...defaultFx(op.mode), speed: op.speed, palette: prev?.palette?.length ? [...prev.palette] : defaultFx(op.mode).palette, phase: off[i].phase };
          if (op.mode === 'cycle' || op.mode === 'flash' || op.mode === 'rainbow') {
            if (!getFixture(o.data.fixtureId).rgb) {
              o.data.fx = null;
              return;
            }
            o.data.useKelvin = false;
          }
        }
        n++;
      });
      break;
    }
    case 'dimmer':
      for (const o of lights) {
        o.data.dimmer = Math.max(0, Math.min(1, op.value));
        n++;
      }
      break;
    case 'zoom':
      for (const o of lights) {
        if (o.data.type !== 'spot') continue;
        const ratio = o.data.outerCone > 0 ? o.data.innerCone / o.data.outerCone : 0.5;
        const beam = Math.max(1, Math.min(170, op.beam));
        o.data.outerCone = beam;
        o.data.innerCone = Math.max(0.5, Math.min(beam, beam * ratio));
        n++;
      }
      break;
    case 'group':
      for (const o of lights) {
        if (op.name) o.data.stageGroup = op.name;
        else delete o.data.stageGroup;
        n++;
      }
      break;
  }
  return n;
}
