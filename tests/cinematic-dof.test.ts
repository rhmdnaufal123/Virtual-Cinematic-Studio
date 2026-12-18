import { describe, expect, it } from 'vitest';
import { bladesFor, bokehKernel, cocFraction, DOF_QUALITY, resolveDofQuality } from '@/rendering/CinematicDof';
import { resolveOptics } from '@/camera/CameraOptics';
import { blurDiscMm } from '@/camera/Optics';
import { defaultCameraData } from '@/project/defaults';

const opts = { rings: 3, shape: 'circular' as const, blades: 0, rotationDeg: 0, squeeze: 1, bokeh: true };

describe('bokeh kernel', () => {
  it('has 1 + 7k taps per ring, inside the unit aperture', () => {
    for (const q of Object.values(DOF_QUALITY)) {
      const k = bokehKernel({ ...opts, rings: q.rings });
      const n = k.length / 4;
      expect(n).toBe(1 + (7 * q.rings * (q.rings + 1)) / 2);
      for (let i = 0; i < n; i++) expect(Math.hypot(k[i * 4], k[i * 4 + 1])).toBeLessThanOrEqual(1 + 1e-6);
    }
  });
  it('hexagonal taps lie on a hexagon: outer ring between apothem and circumradius', () => {
    const k = bokehKernel({ ...opts, shape: 'hexagonal' });
    const n = k.length / 4;
    let min = 9, max = 0;
    for (let i = 0; i < n; i++) if (k[i * 4 + 2] === 1) {
      const r = Math.hypot(k[i * 4], k[i * 4 + 1]);
      min = Math.min(min, r);
      max = Math.max(max, r);
    }
    expect(min).toBeGreaterThanOrEqual(Math.cos(Math.PI / 6) - 1e-4);
    expect(max).toBeLessThanOrEqual(1 + 1e-6);
    expect(max - min).toBeGreaterThan(0.05);
  });
  it('anamorphic bokeh is an oval 1/squeeze wide', () => {
    const k = bokehKernel({ ...opts, shape: 'anamorphic', squeeze: 2 });
    let mx = 0, my = 0;
    for (let i = 0; i < k.length / 4; i++) {
      mx = Math.max(mx, Math.abs(k[i * 4]));
      my = Math.max(my, Math.abs(k[i * 4 + 1]));
    }
    expect(mx / my).toBeCloseTo(0.5, 1);
  });
  it('bokeh off weights taps by a Gaussian; on = uniform disc', () => {
    const on = bokehKernel(opts), off = bokehKernel({ ...opts, bokeh: false });
    expect(on[on.length - 1]).toBe(1);
    expect(off[off.length - 1]).toBeLessThan(0.2);
  });
  it('blade counts per shape', () => {
    expect(bladesFor('hexagonal', 0)).toBe(6);
    expect(bladesFor('octagonal', 0)).toBe(8);
    expect(bladesFor('custom', 5)).toBe(5);
    expect(bladesFor('custom', 2)).toBe(0);
    expect(bladesFor('circular', 9)).toBe(0);
  });
});

describe('physical circle of confusion', () => {
  it('matches the thin-lens blur disc and is signed (near < 0 < far)', () => {
    const cam = defaultCameraData('sony-fx9', 'zeiss-supreme-85');
    cam.settings.focalLengthMm = 85;
    cam.settings.aperture = 2.8;
    cam.settings.focusDistanceM = 2;
    cam.optics.breathing = 0;
    const o = resolveOptics(cam);
    const { focusM, cocInfinity } = o.physicalDof;
    expect(focusM).toBeCloseTo(2, 5);
    for (const d of [1, 1.9, 2.1, 3, 10]) {
      const c = cocFraction(cocInfinity, focusM, d);
      const disc = blurDiscMm(85, 2.8, 2, d) / 2 / o.gate.heightMm;
      expect(Math.abs(c)).toBeCloseTo(disc, 6);
      expect(Math.sign(c)).toBe(d < 2 ? -1 : 1);
    }
    // a face 10 cm behind focus gets a small blur, not the maximum (the old ramp's failure)
    expect(cocFraction(cocInfinity, focusM, 2.1)).toBeLessThan(DOF_QUALITY.balanced.maxCoc * 0.15);
    expect(cocFraction(cocInfinity, focusM, 2)).toBe(0);
  });
});

describe('DOF quality resolution', () => {
  it('camera overrides graphics; final renders use at least Cinematic; legacy low = performance', () => {
    expect(resolveDofQuality('balanced', 'auto', 'high')).toBe('balanced');
    expect(resolveDofQuality(undefined, undefined, 'high')).toBe('balanced');
    expect(resolveDofQuality('balanced', 'ultra', 'high')).toBe('ultra');
    expect(resolveDofQuality('performance', 'auto', 'high', true)).toBe('cinematic');
    expect(resolveDofQuality('ultra', 'auto', 'high', true)).toBe('ultra');
    expect(resolveDofQuality('cinematic', 'auto', 'low')).toBe('performance');
  });
});
