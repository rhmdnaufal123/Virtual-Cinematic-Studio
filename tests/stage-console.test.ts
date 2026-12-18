import { describe, expect, it } from 'vitest';
import type { LightData, SceneDoc, SceneObject } from '../src/project/types';
import { applyConsole, consoleTargets, stageGroups } from '../src/lighting/StageConsole';
import { STAGE_RIGS, buildStageRig, followTargets } from '../src/lighting/StageRigs';
import { FIXTURES, getFixture } from '../src/lighting/Fixtures';
import { defaultLightData } from '../src/project/defaults';
import { aimAngles, beamDirection, targetInBase } from '../src/lighting/MovingHead';
import { Quat, Vec3 } from 'playcanvas';

function sceneOf(objs: SceneObject[]): SceneDoc {
  const objects: Record<string, SceneObject> = {};
  for (const o of objs) objects[o.id] = o;
  return { objects, order: objs.map((o) => o.id) } as unknown as SceneDoc;
}

const light = (o: SceneObject) => o.data as LightData;

describe('stage fixtures', () => {
  it('stage category exists with generic (non-branded) fixtures', () => {
    const stage = FIXTURES.filter((f) => f.category === 'stage');
    expect(stage.length).toBeGreaterThanOrEqual(12);
    expect(stage.every((f) => f.manufacturer === null && f.productUrl === null)).toBe(true);
  });
  it('moving heads get head data, long range and no shadows by default', () => {
    const d = defaultLightData('stage-beam');
    expect(d.head).toBeTruthy();
    expect(d.castShadows).toBe(false);
    expect(d.range).toBeGreaterThanOrEqual(40);
    expect(defaultLightData('stage-par-led').head).toBeUndefined();
    // the tilt-only bar never pans
    expect(defaultLightData('stage-bar').head!.size).toBe(0);
  });
});

describe('stage rigs', () => {
  for (const r of STAGE_RIGS)
    it(`${r.id}: fixtures in groups, hung heads aim at their home targets`, () => {
      const { objects, haze } = buildStageRig(r.id, [0, 0, 0], [0, 1.6, 6]);
      const lights = objects.filter((o) => o.kind === 'light');
      expect(lights.length).toBeGreaterThan(4);
      expect(lights.every((o) => !!light(o).stageGroup)).toBe(true);
      expect(haze).toBeGreaterThan(0);
      for (const o of lights) {
        const d = light(o);
        const spec = getFixture(d.fixtureId).head;
        if (!spec || !d.head) continue;
        // the home pan / tilt must actually be inside the fixture's range
        expect(Math.abs(d.head.pan)).toBeLessThanOrEqual(spec.pan + 1e-6);
        expect(Math.abs(d.head.tilt)).toBeLessThanOrEqual(spec.tilt + 1e-6);
      }
    });
  it('hung heads point down at the subject (beam direction from home pan / tilt)', () => {
    const { objects } = buildStageRig('concert', [0, 0, 0], [0, 1.6, 6]);
    const wash = objects.find((o) => o.name === 'Front wash 1')!;
    const d = light(wash);
    const r = wash.transform.rotation;
    expect(Math.abs(r[0])).toBe(180);
    const q = new Quat().setFromEulerAngles(r[0], r[1], r[2]);
    const local = beamDirection(d.head!.pan, d.head!.tilt);
    const w = q.transformVector(new Vec3(local.x, local.y, local.z), new Vec3());
    const spec = getFixture(d.fixtureId).head!;
    const pos = wash.transform.position;
    const pivotWorld = q.transformVector(new Vec3(0, spec.pivot, 0), new Vec3());
    const to = [0 - (pos[0] + pivotWorld.x), 1.4 - (pos[1] + pivotWorld.y), 0 - (pos[2] + pivotWorld.z)];
    const len = Math.hypot(to[0], to[1], to[2]);
    const dot = (w.x * to[0] + w.y * to[1] + w.z * to[2]) / len;
    expect(dot).toBeGreaterThan(0.999);
    expect(w.y).toBeLessThan(0); // pointing down from the truss
  });
  it('the theatre followspot follows the subject', () => {
    const { objects } = buildStageRig('theatre', [0, 0, 0], [0, 1.6, 6]);
    followTargets(objects, 'subject-1');
    const fs = objects.find((o) => light(o)?.fixtureId === 'stage-followspot')!;
    expect(light(fs).head!.program).toBe('follow');
    expect(light(fs).head!.targetId).toBe('subject-1');
  });
});

describe('stage console', () => {
  const rig = () => sceneOf(buildStageRig('concert', [0, 0, 0], [0, 1.6, 6]).objects);
  it('targets: all stage fixtures, heads only, a group, ordered across the rig', () => {
    const sc = rig();
    const all = consoleTargets(sc, { kind: 'all' }, []);
    const heads = consoleTargets(sc, { kind: 'heads' }, []);
    const back = consoleTargets(sc, { kind: 'group', name: 'Back truss' }, []);
    expect(all.length).toBe(22);
    expect(heads.length).toBe(16);
    expect(back.length).toBe(6);
    // ordered left → right along the truss (x for a camera on +z)
    const xs = back.map((id) => sc.objects[id].transform.position[0]);
    expect([...xs].sort((a, b) => a - b)).toEqual(xs);
    expect(stageGroups(sc)).toEqual(['Back truss', 'Front truss', 'Floor beams', 'Uplights', 'Blinders']);
  });
  it('program with spread gives each head its own phase and fan position', () => {
    const sc = rig();
    const ids = consoleTargets(sc, { kind: 'group', name: 'Floor beams' }, []);
    const n = applyConsole(sc, ids, { kind: 'program', program: 'ballyhoo', speed: 0.5, size: 60, tiltSize: 30, spread: 1 });
    expect(n).toBe(6);
    const hs = ids.map((id) => light(sc.objects[id]).head!);
    expect(hs.every((h) => h.program === 'ballyhoo' && h.speed === 0.5)).toBe(true);
    expect(new Set(hs.map((h) => h.phase)).size).toBe(6);
    expect(hs[0].fan).toBe(-1);
    expect(hs[5].fan).toBe(1);
  });
  it('colour skips white-only fixtures; white clamps to each fixture range; dimmer / zoom / group', () => {
    const sc = rig();
    const all = consoleTargets(sc, { kind: 'all' }, []);
    applyConsole(sc, all, { kind: 'colour', color: '#00ff00' });
    const blinder = Object.values(sc.objects).find((o) => o.name === 'Blinder L')!;
    expect(light(blinder).color).not.toBe('#00ff00');
    const spot = Object.values(sc.objects).find((o) => o.name === 'Back spot 1')!;
    expect(light(spot).color).toBe('#00ff00');
    applyConsole(sc, all, { kind: 'white', kelvin: 9000 });
    expect(light(spot).kelvin).toBe(7000); // the spot's white engine is fixed at 7000 K
    applyConsole(sc, all, { kind: 'dimmer', value: 0 });
    expect(all.every((id) => light(sc.objects[id]).dimmer === 0)).toBe(true);
    applyConsole(sc, [spot.id], { kind: 'zoom', beam: 30 });
    expect(light(spot).outerCone).toBe(30);
    expect(light(spot).innerCone).toBeLessThanOrEqual(30);
    applyConsole(sc, [spot.id], { kind: 'group', name: 'Solo' });
    expect(light(spot).stageGroup).toBe('Solo');
  });
  it('fx chase: phases across fixtures; colour effects only on RGB fixtures', () => {
    const sc = rig();
    const all = consoleTargets(sc, { kind: 'all' }, []);
    applyConsole(sc, all, { kind: 'fx', mode: 'cycle', speed: 1, spread: 1 });
    const blinder = Object.values(sc.objects).find((o) => o.name === 'Blinder L')!;
    expect(light(blinder).fx).toBeNull();
    const fxs = all.map((id) => light(sc.objects[id]).fx).filter(Boolean);
    expect(new Set(fxs.map((f) => f!.phase)).size).toBeGreaterThan(5);
    applyConsole(sc, all, { kind: 'fx', mode: 'static', speed: 1, spread: 0 });
    expect(all.every((id) => !light(sc.objects[id]).fx)).toBe(true);
  });
  it('follow aims a hung head at a point below it (targetInBase + aimAngles)', () => {
    const q = new Quat().setFromEulerAngles(180, 30, 0);
    const a = aimAngles(targetInBase([2, 5, -3], q, 0.35, [0, 1.5, 0]), { pan: 270, tilt: 135 }, 0)!;
    expect(a).toBeTruthy();
    const local = beamDirection(a.pan, a.tilt);
    const w = q.transformVector(new Vec3(local.x, local.y, local.z), new Vec3());
    const piv = q.transformVector(new Vec3(0, 0.35, 0), new Vec3());
    const to = [0 - (2 + piv.x), 1.5 - (5 + piv.y), 0 - (-3 + piv.z)];
    const len = Math.hypot(...to);
    expect((w.x * to[0] + w.y * to[1] + w.z * to[2]) / len).toBeGreaterThan(0.9999);
  });
});
