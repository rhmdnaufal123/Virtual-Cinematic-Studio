import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS, type QualitySettings } from '../src/engine/CineView';
import { AdaptiveGovernor, IdleTracker, MAX_LEVEL, diagnose, drsMode, effectiveQuality, ladderNotes, withDrsMode, type TrendSample } from '../src/engine/PerformanceManager';
import { giObjectsChanged } from '../src/engine/giDirty';

const base: QualitySettings = {
  preset: 'tablet-high',
  ...QUALITY_PRESETS['tablet-high']
};

describe('adaptive quality ladder', () => {
  it('level 0 and adaptive off leave the settings untouched', () => {
    expect(effectiveQuality(base, 0)).toBe(base);
    expect(effectiveQuality({ ...base, adaptive: false }, 4)).toEqual({
      ...base,
      adaptive: false
    });
  });
  it('steps are cumulative and gradual', () => {
    const l1 = effectiveQuality(base, 1);
    expect(l1.renderScale).toBeCloseTo(0.9);
    expect(l1.ssao).toBe(true);
    const l2 = effectiveQuality(base, 2);
    expect(l2.ssao).toBe(false);
    expect(l2.bloom).toBe(true);
    const l4 = effectiveQuality(base, 4);
    expect(l4.bloom).toBe(false);
    expect(l4.shadowResolution).toBe(1024);
    expect(l4.msaa).toBe(1);
    expect(l4.ledLights).toBe(12);
    const top = effectiveQuality(base, MAX_LEVEL);
    expect(top.renderScale).toBeCloseTo(0.5);
    // depth of field / bokeh are never stepped down (the Camera Preview's picture)
    expect(top.dof).toBe(base.dof);
    expect(top.dofQuality).toBe(base.dofQuality);
    expect(top.clouds).toBe('none');
    expect(top.shadowResolution).toBe(512);
    // the stored settings are never modified
    expect(base.ssao).toBe(true);
  });
  it('fixed resolution keeps the render scale and only trims effects', () => {
    const fixed = { ...base, ...withDrsMode(base, '80') } as QualitySettings;
    expect(drsMode(fixed)).toBe('80');
    expect(effectiveQuality(fixed, 3).renderScale).toBeCloseTo(0.8);
    expect(effectiveQuality(fixed, 3).bloom).toBe(false);
    expect(ladderNotes(fixed, 2)).toEqual(['Ambient occlusion off']);
    expect(drsMode({ ...base, ...withDrsMode(base, 'auto') } as QualitySettings)).toBe('auto');
    expect(
      drsMode({
        ...base,
        ...withDrsMode(base, 'custom', 0.65)
      } as QualitySettings)
    ).toBe('custom');
  });
  it('offers the 100 / 90 / 80 / 75 / 67 / 50 % render scales', () => {
    for (const m of ['100', '90', '80', '75', '70', '67', '50'] as const) {
      const q = { ...base, ...withDrsMode(base, m) } as QualitySettings;
      expect(q.renderScale).toBeCloseTo(Number(m) / 100);
      expect(q.dynamicResolution).toBe(false);
      expect(drsMode(q)).toBe(m);
    }
  });
});

describe('adaptive governor', () => {
  const feed = (g: AdaptiveGovernor, fps: number, n: number, cap = 0, gpuMs: number | null = null) => {
    const out: number[] = [];
    for (let i = 0; i < n; i++) {
      const r = g.push({ fps, cpuMs: 4, gpuMs, cap });
      if (r !== null) out.push(r);
    }
    return out;
  };
  it('steps down after two slow windows, one level at a time', () => {
    const g = new AdaptiveGovernor(30);
    expect(feed(g, 25, 7)).toEqual([]);
    expect(feed(g, 25, 1)).toEqual([1]);
    expect(feed(g, 25, 8)).toEqual([2]);
  });
  it('steps up slowly and does not oscillate around the threshold', () => {
    const g = new AdaptiveGovernor(30);
    feed(g, 20, 8); // → level 1
    expect(g.level).toBe(1);
    // headroom: 5 windows (20 samples) before stepping up
    expect(feed(g, 45, 19)).toEqual([]);
    expect(feed(g, 45, 1)).toEqual([0]);
    // the step up was too much: back down, and the next step up waits twice as long
    feed(g, 22, 8);
    expect(g.level).toBe(1);
    expect(g.holdWindows).toBe(10);
    expect(feed(g, 45, 39)).toEqual([]);
    expect(feed(g, 45, 1)).toEqual([0]);
    let changes = 0;
    // alternating good / bad windows never flips more than the back-off allows
    for (let i = 0; i < 40; i++) changes += feed(g, i % 2 ? 45 : 24, 4).length;
    expect(changes).toBeLessThan(8);
  });
  it('skipped samples (idle, hidden, loading) are not judged', () => {
    const g = new AdaptiveGovernor(30);
    for (let i = 0; i < 40; i++) g.push({ fps: 2, cpuMs: 1, gpuMs: null, cap: 0, skip: true });
    expect(g.level).toBe(0);
  });
  it('a frame cap is not headroom unless the GPU timer shows spare time', () => {
    const g = new AdaptiveGovernor(30);
    feed(g, 20, 8, 30);
    expect(g.level).toBe(1);
    // capped at 30 with a busy GPU (30 ms of a 33 ms budget): stay
    expect(feed(g, 30, 40, 30, 30)).toEqual([]);
    // capped at 30 with an idle GPU (8 ms): step up
    expect(feed(g, 30, 20, 30, 8)).toEqual([0]);
  });
});

describe('on-demand rendering', () => {
  it('goes idle after the quiet period and renders keep-alive frames', () => {
    const t = new IdleTracker(1.5, 0.5);
    let drawn = 0;
    for (let i = 0; i < 60; i++) drawn += t.step(1 / 60, true) ? 1 : 0;
    expect(drawn).toBe(60);
    drawn = 0;
    for (let i = 0; i < 60 * 5; i++) drawn += t.step(1 / 60, false) ? 1 : 0;
    expect(t.idle).toBe(true);
    // 1.5 s at full rate (90 frames) + ~7 keep-alive frames in the remaining 3.5 s
    expect(drawn).toBeGreaterThan(90);
    expect(drawn).toBeLessThan(100);
    expect(t.step(1 / 60, true)).toBe(true);
    expect(t.idle).toBe(false);
  });
});

describe('long-session diagnosis', () => {
  const session = (f: (m: number) => Partial<TrendSample>, minutes = 30): TrendSample[] =>
    Array.from({ length: minutes * 6 }, (_, i) => {
      const m = i / 6;
      return {
        t: i * 10,
        fps: 60,
        cpuMs: 5,
        gpuMs: null,
        drawCalls: 300,
        triangles: 500000,
        textures: 60,
        buffers: 190,
        vramMB: 50,
        heapMB: 120,
        renderScale: 1,
        level: 0,
        idle: false,
        ...f(m)
      };
    });
  it('needs at least five minutes', () => {
    expect(diagnose(session(() => ({}), 2)).kind).toBe('insufficient');
  });
  it('stable session', () => {
    expect(diagnose(session(() => ({}))).kind).toBe('stable');
  });
  it('growing resources on an unchanged scene → leak', () => {
    expect(
      diagnose(
        session((m) => ({
          buffers: 190 + m * 10,
          vramMB: 50 + m * 3,
          fps: 60 - m
        }))
      ).kind
    ).toBe('leak');
  });
  it('heavier scene → complexity', () => {
    expect(
      diagnose(
        session((m) => ({
          drawCalls: 300 + m * 20,
          triangles: 500000 + m * 40000,
          fps: 60 - m
        }))
      ).kind
    ).toBe('complexity');
  });
  it('same scene, more CPU per frame → workload', () => {
    expect(diagnose(session((m) => ({ cpuMs: 5 + m * 0.5, fps: 60 - m }))).kind).toBe('workload');
  });
  it('same scene and resources, lower frame rate → likely thermal', () => {
    const d = diagnose(session((m) => ({ fps: 60 - m * 0.8 })));
    expect(d.kind).toBe('thermal');
    expect(d.summary).toMatch(/likely/);
  });
  it('idle samples are ignored', () => {
    expect(diagnose(session((m) => ({ idle: m > 10, fps: m > 10 ? 2 : 60 }))).kind).toBe('stable');
  });
});

describe('giObjectsChanged', () => {
  const cam = (focus: number, x = 0) => ({ id: 'c', name: 'Cam', parentId: null, visible: true, locked: false, tags: [], kind: 'camera', transform: { position: [x, 1, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, data: { settings: { focusDistanceM: focus } } }) as never;
  const prop = { id: 'p', name: 'Box', parentId: null, visible: true, locked: false, tags: [], kind: 'prop', transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1] }, data: {} } as never;
  it('ignores camera focus edits but not moves or other objects', () => {
    const a = { c: cam(2), p: prop };
    expect(giObjectsChanged(a, a)).toBe(false);
    expect(giObjectsChanged(a, { c: cam(5), p: prop })).toBe(false);
    expect(giObjectsChanged(a, { c: cam(2, 1), p: prop })).toBe(true);
    expect(giObjectsChanged(a, { c: cam(2), p: { ...(prop as object), visible: false } as never })).toBe(true);
    expect(giObjectsChanged(a, { c: cam(2) })).toBe(true);
    expect(giObjectsChanged(null, a)).toBe(true);
  });
});
