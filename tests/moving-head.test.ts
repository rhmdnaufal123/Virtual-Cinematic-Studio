import { describe, expect, it } from 'vitest';
import { aimAngles, beamDirection, defaultHead, groupOffsets, headAngles, HEAD_PROGRAMS } from '../src/lighting/MovingHead';
import { sampleFx, defaultFx } from '../src/lighting/LedFx';

describe('moving head', () => {
  it('beam direction: tilt 0 straight out of the base, tilt 90 to the front, pan turns about +Y', () => {
    const up = beamDirection(0, 0);
    expect(up.y).toBeCloseTo(1);
    const front = beamDirection(0, 90);
    expect(front.z).toBeCloseTo(-1);
    const left = beamDirection(90, 90);
    expect(left.x).toBeCloseTo(-1);
  });
  it('aimAngles points the beam at the target (round trip) and stays within limits', () => {
    const pts = [{ x: 2, y: -1, z: -1 }, { x: -4, y: -1, z: 3 }, { x: 0.5, y: 8, z: 0.2 }, { x: 3, y: 2, z: 0 }, { x: -0.3, y: 5, z: -2 }];
    for (const p of pts) {
      const a = aimAngles(p, { pan: 270, tilt: 135 })!;
      const d = beamDirection(a.pan, a.tilt);
      const l = Math.hypot(p.x, p.y, p.z);
      expect(d.x * (p.x / l) + d.y * (p.y / l) + d.z * (p.z / l)).toBeGreaterThan(0.9999);
      expect(Math.abs(a.pan)).toBeLessThanOrEqual(270);
      expect(Math.abs(a.tilt)).toBeLessThanOrEqual(135);
    }
  });
  it('a point behind the base (beyond the tilt range) is clamped to the limit', () => {
    const a = aimAngles({ x: 0.5, y: -8, z: 0.2 }, { pan: 270, tilt: 135 })!;
    expect(Math.abs(a.tilt)).toBe(135);
  });
  it('aimAngles keeps the pan near the previous pan (no spin while following)', () => {
    const a = aimAngles({ x: -1, y: -2, z: 0.01 }, { pan: 270, tilt: 135 }, 250)!;
    expect(Math.abs(a.pan - 250)).toBeLessThan(100);
  });
  it('every program is deterministic in time and stays within the limits', () => {
    for (const p of HEAD_PROGRAMS) {
      const h = defaultHead({ program: p.id, speed: 0.7, size: 200, tiltSize: 120, phase: 0.3, fan: 0.8 });
      for (const t of [0, 0.4, 1.7, 13.2]) {
        const a = headAngles(h, t, { pan: 270, tilt: 135 }, { pan: 10, tilt: 20 });
        expect(a).toEqual(headAngles(h, t, { pan: 270, tilt: 135 }, { pan: 10, tilt: 20 }));
        expect(Math.abs(a.pan)).toBeLessThanOrEqual(270);
        expect(Math.abs(a.tilt)).toBeLessThanOrEqual(135);
      }
    }
  });
  it('circle moves pan and tilt; static holds home; phase shifts the cycle', () => {
    const c = defaultHead({ program: 'circle', speed: 1, size: 30, tiltSize: 20, pan: 0, tilt: 45 });
    expect(headAngles(c, 0)).toEqual({ pan: 30, tilt: 45 });
    expect(headAngles(c, 0.25).tilt).toBeCloseTo(65);
    expect(headAngles({ ...c, program: 'static' }, 3.3)).toEqual({ pan: 0, tilt: 45 });
    expect(headAngles({ ...c, phase: 0.25 }, 0).tilt).toBeCloseTo(headAngles(c, 0.25).tilt);
  });
  it('follow uses the target angles, else holds home', () => {
    const h = defaultHead({ program: 'follow', pan: 5, tilt: 50 });
    expect(headAngles(h, 1, undefined, { pan: -40, tilt: 70 })).toEqual({ pan: -40, tilt: 70 });
    expect(headAngles(h, 1, undefined, null)).toEqual({ pan: 5, tilt: 50 });
  });
  it('group offsets spread phases and fan positions', () => {
    const g = groupOffsets(4, 1);
    expect(g.map((x) => x.phase)).toEqual([0, 0.25, 0.5, 0.75]);
    expect(g[0].fan).toBe(-1);
    expect(g[3].fan).toBe(1);
    expect(groupOffsets(3, 0).every((x) => x.phase === 0)).toBe(true);
  });
  it('fx phase offsets the effect cycle (colour chase across fixtures)', () => {
    const fx = { ...defaultFx('flash'), speed: 1 };
    const a = sampleFx(fx, [1, 1, 1], 0);
    const b = sampleFx({ ...fx, phase: 1 }, [1, 1, 1], 0);
    expect(b.rgb).toEqual(sampleFx(fx, [1, 1, 1], 1).rgb);
    expect(a.rgb).not.toEqual(b.rgb);
  });
});
