import { describe, expect, it } from 'vitest';
import {
  angleFromShutter,
  blurDiscMm,
  computeGate,
  cropFactor,
  depthOfField,
  effectiveFocalLength,
  engineExposure,
  ev100,
  fieldOfView,
  kelvinToRgb,
  parseAspect,
  shutterFromAngle
} from '@/camera/Optics';
import { CAMERA_DATABASE } from '@/camera/CameraDatabase';
import { LENS_DATABASE } from '@/camera/LensDatabase';

const close = (a: number, b: number, tol = 0.05) => expect(Math.abs(a - b)).toBeLessThanOrEqual(tol);

describe('aspect & gate', () => {
  it('parses aspect strings', () => {
    close(parseAspect('2.39:1'), 2.39, 1e-9);
    close(parseAspect('16:9'), 16 / 9, 1e-9);
    close(parseAspect('1.85'), 1.85, 1e-9);
    close(parseAspect('nonsense'), 16 / 9, 1e-9);
  });
  it('crops height for wide delivery on a 3:2 sensor', () => {
    const g = computeGate(36, 24, 2.39);
    close(g.widthMm, 36, 1e-9);
    close(g.heightMm, 36 / 2.39, 1e-6);
  });
  it('crops width for narrow delivery', () => {
    const g = computeGate(36, 24, 1);
    close(g.widthMm, 24, 1e-9);
    close(g.heightMm, 24, 1e-9);
  });
  it('2x anamorphic on 4:3 yields ~2.67:1 before crop and 2.39 after', () => {
    const g = computeGate(22.0, 16.5, 2.39, 2);
    // desqueezed sensor 2.67 > 2.39 → width is cropped, full height used
    close(g.heightMm, 16.5, 1e-9);
    close((g.widthMm * 2) / g.heightMm, 2.39, 1e-6);
  });
});

describe('field of view', () => {
  it('50 mm on full-frame 3:2 → 39.6° horizontal, 27.0° vertical, 46.8° diagonal', () => {
    const fov = fieldOfView(computeGate(36, 24, 1.5), 50);
    close(fov.horizontal, 39.6, 0.1);
    close(fov.vertical, 27.0, 0.1);
    close(fov.diagonal, 46.8, 0.1);
  });
  it('anamorphic squeeze widens the horizontal field', () => {
    const sph = fieldOfView(computeGate(22, 16.5, 2.39 / 2, 1), 50);
    const ana = fieldOfView(computeGate(22, 16.5, 2.39, 2), 50);
    expect(ana.horizontal).toBeGreaterThan(sph.horizontal * 1.8);
    close(ana.vertical, sph.vertical, 0.01);
  });
  it('crop factor of Super 35 (24.9 × 18.7 mm 4-perf) ≈ 1.39', () => {
    close(cropFactor(24.89, 18.66), 1.39, 0.01);
    close(cropFactor(36, 24), 1, 1e-9);
  });
});

describe('focus, breathing, depth of field', () => {
  it('no breathing keeps nominal focal length', () => {
    expect(effectiveFocalLength(50, 1, 0)).toBe(50);
  });
  it('full thin-lens breathing at 1 m on 50 mm ≈ 52.6 mm', () => {
    close(effectiveFocalLength(50, 1, 1), 52.63, 0.05);
  });
  it('50 mm f/2.8 at 3 m, CoC 0.029 → about 2.5 m – 3.7 m', () => {
    const d = depthOfField(50, 2.8, 3, 0.029);
    close(d.hyperfocalM, 30.84, 0.1);
    close(d.nearM, 2.74, 0.05);
    close(d.farM, 3.31, 0.05);
  });
  it('focusing beyond hyperfocal gives infinite far limit', () => {
    const d = depthOfField(24, 8, 10, 0.029);
    expect(d.farM).toBe(Infinity);
  });
  it('blur disc is zero at the focus plane and grows away from it', () => {
    expect(blurDiscMm(50, 2, 3, 3)).toBeCloseTo(0, 9);
    expect(blurDiscMm(50, 2, 3, 10)).toBeGreaterThan(blurDiscMm(50, 2, 3, 5));
    expect(blurDiscMm(50, 1.4, 3, 10)).toBeGreaterThan(blurDiscMm(50, 4, 3, 10));
  });
});

describe('exposure', () => {
  it('shutter angle ↔ speed', () => {
    close(shutterFromAngle(180, 24), 1 / 48, 1e-12);
    close(angleFromShutter(1 / 50, 25), 180, 1e-9);
  });
  it('EV100: f/16 1/100 s ISO 100 ≈ 14.6 (sunny-16)', () => {
    close(ev100(16, 1 / 100, 100), 14.64, 0.01);
  });
  it('doubling ISO lowers EV100 by one stop', () => {
    close(ev100(2.8, 1 / 48, 800) - ev100(2.8, 1 / 48, 1600), 1, 1e-9);
  });
  it('engine exposure halves per added stop and follows compensation', () => {
    close(engineExposure(10) / engineExposure(11), 2, 1e-9);
    close(engineExposure(10, 1) / engineExposure(10), 2, 1e-9);
  });
});

describe('colour temperature', () => {
  it('warm light is red-heavy, cool light blue-heavy, 6500 K near neutral', () => {
    const [r1, , b1] = kelvinToRgb(2700);
    const [r2, , b2] = kelvinToRgb(10000);
    const [r3, g3, b3] = kelvinToRgb(6500);
    expect(r1).toBeGreaterThan(b1);
    expect(b2).toBeGreaterThan(r2);
    expect(Math.max(r3, g3, b3) - Math.min(r3, g3, b3)).toBeLessThan(0.12);
  });
});

describe('databases', () => {
  it('every camera has an official source URL and consistent sensor modes', () => {
    const ids = new Set<string>();
    for (const c of CAMERA_DATABASE) {
      expect(ids.has(c.id), c.id).toBe(false);
      ids.add(c.id);
      // the generic "virtual" body is not a product and must not pretend to have a source
      if (c.category === 'virtual') expect(c.verification.sourceUrl).toBe('');
      else expect(c.verification.sourceUrl, c.id).toMatch(/^https:\/\//);
      expect(c.sensorWidthMm, c.id).toBeGreaterThan(0);
      expect(c.sensorModes.length, c.id).toBeGreaterThan(0);
      // real bodies: every recording mode fits on the physical sensor (the virtual body emulates any format)
      if (c.category !== 'virtual')
        for (const m of c.sensorModes) {
          expect(m.widthMm, `${c.id}/${m.id}`).toBeLessThanOrEqual(c.sensorWidthMm + 0.01);
          expect(m.heightMm, `${c.id}/${m.id}`).toBeLessThanOrEqual(c.sensorHeightMm + 0.01);
        }
    }
  });
  it('every lens has an official source URL and a sane focal range', () => {
    const ids = new Set<string>();
    for (const l of LENS_DATABASE) {
      expect(ids.has(l.id), l.id).toBe(false);
      ids.add(l.id);
      if (l.id.startsWith('virtual')) expect(l.verification.notes).toMatch(/not a real product/i);
      else expect(l.verification.sourceUrl, l.id).toMatch(/^https:\/\//);
      expect(l.focalMinMm, l.id).toBeGreaterThan(0);
      expect(l.focalMaxMm, l.id).toBeGreaterThanOrEqual(l.focalMinMm);
    }
  });
});
