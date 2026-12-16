import { describe, expect, it } from 'vitest';
import { cellWeight, exposureStatus, halfToFloat, histograms, meter, MIDDLE_GREY, HIGHLIGHT_HEADROOM, type MeterSample } from '@/rendering/ExposureMeter';
import { engineExposure } from '@/camera/Optics';

/** A w×h sample filled by fn(u, v) → linear luminance (grey), v = 0 at the top of the frame. */
function sample(w: number, h: number, fn: (u: number, v: number) => number, topDown = false): MeterSample {
  const lin = new Float32Array(w * h * 4);
  const disp = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = topDown ? (y + 0.5) / h : 1 - (y + 0.5) / h;
      const L = fn((x + 0.5) / w, v);
      const i = (y * w + x) * 4;
      lin[i] = lin[i + 1] = lin[i + 2] = L;
      lin[i + 3] = 1;
      const d = Math.round(255 * Math.min(1, Math.pow(L, 1 / 2.2)));
      disp[i] = disp[i + 1] = disp[i + 2] = d;
      disp[i + 3] = 255;
    }
  }
  return { w, h, lin, disp, exposure: 1, at: 0 };
}

describe('exposure meter', () => {
  it('reads middle grey as proper (0 EV) in every averaging mode', () => {
    const s = sample(32, 18, () => MIDDLE_GREY);
    for (const mode of ['evaluative', 'center', 'spot'] as const) {
      const r = meter(s, { mode, spot: null });
      expect(Math.abs(r.offset)).toBeLessThan(1e-4);
      expect(r.status).toBe('proper');
    }
  });

  it('offset is log2(L / 0.18): one stop brighter = +1, two darker = −2', () => {
    expect(meter(sample(32, 18, () => 0.36), { mode: 'evaluative', spot: null }).offset).toBeCloseTo(1, 4);
    expect(meter(sample(32, 18, () => 0.045), { mode: 'evaluative', spot: null }).offset).toBeCloseTo(-2, 4);
  });

  it('status thresholds are ±0.5 stop', () => {
    expect(exposureStatus(0.49)).toBe('proper');
    expect(exposureStatus(-0.5)).toBe('proper');
    expect(exposureStatus(0.51)).toBe('over');
    expect(exposureStatus(-0.6)).toBe('under');
  });

  it('modes weigh the frame differently (bright centre, dark surround)', () => {
    const s = sample(64, 36, (u, v) => (Math.hypot(u - 0.5, v - 0.5) < 0.12 ? 1.44 : 0.045));
    const ev = meter(s, { mode: 'evaluative', spot: null }).offset;
    const cw = meter(s, { mode: 'center', spot: null }).offset;
    const sp = meter(s, { mode: 'spot', spot: [0.5, 0.5] }).offset;
    expect(sp).toBeCloseTo(3, 3); // 1.44 = 0.18 · 2³
    expect(cw).toBeGreaterThan(ev);
    expect(sp).toBeGreaterThan(cw);
  });

  it('spot follows the tapped point and respects row order (WebGL bottom-up vs WebGPU top-down)', () => {
    // top half bright (+2), bottom half grey (0)
    const fn = (_u: number, v: number) => (v < 0.5 ? 0.72 : 0.18);
    for (const topDown of [false, true]) {
      const s = sample(48, 27, fn, topDown);
      expect(meter(s, { mode: 'spot', spot: [0.5, 0.2], topDown }).offset).toBeCloseTo(2, 3);
      expect(meter(s, { mode: 'spot', spot: [0.5, 0.8], topDown }).offset).toBeCloseTo(0, 3);
    }
  });

  it('only cells inside the camera gate count', () => {
    // bright letterbox bars outside a gate covering the middle 50 % of the height
    const s = sample(64, 36, (_u, v) => (v < 0.25 || v > 0.75 ? 4 : 0.18));
    expect(meter(s, { mode: 'evaluative', spot: null, gate: { x: 0, y: 0.25, w: 1, h: 0.5 } }).offset).toBeCloseTo(0, 3);
    expect(meter(s, { mode: 'evaluative', spot: null }).offset).toBeGreaterThan(1);
  });

  it('highlight priority puts the 99.5th percentile 2.5 stops over grey', () => {
    const hi = MIDDLE_GREY * Math.pow(2, HIGHLIGHT_HEADROOM);
    const s = sample(40, 20, (u) => (u > 0.9 ? hi : 0.02));
    const r = meter(s, { mode: 'highlight', spot: null });
    expect(r.offset).toBeCloseTo(0, 3);
    expect(meter(sample(40, 20, (u) => (u > 0.9 ? hi * 4 : 0.02)), { mode: 'highlight', spot: null }).offset).toBeCloseTo(2, 3);
  });

  it('reports clipped and crushed percentages and histograms over the gated cells', () => {
    const s = sample(10, 10, (u) => (u < 0.3 ? 0 : u > 0.8 ? 2 : 0.18));
    const r = meter(s, { mode: 'evaluative', spot: null });
    expect(r.crushed).toBeCloseTo(30, 5);
    expect(r.clipped).toBeCloseTo(20, 5);
    const total = r.hist.l.reduce((a, b) => a + b, 0);
    expect(total).toBe(100);
    expect(r.hist.l[63]).toBe(20);
    expect(r.hist.l[0]).toBe(30);
    const h = histograms(s.disp, [0, 1, 2]);
    expect(h.r.reduce((a, b) => a + b, 0)).toBe(3);
  });

  it('spot weight is a small disc; evaluative never zero', () => {
    expect(cellWeight('spot', 0.5, 0.5, [0.5, 0.5], 16 / 9)).toBe(1);
    expect(cellWeight('spot', 0.6, 0.5, [0.5, 0.5], 16 / 9)).toBe(0);
    expect(cellWeight('evaluative', 0, 0, null, 16 / 9)).toBeGreaterThan(0.5);
    expect(cellWeight('center', 0.5, 0.5, null, 1)).toBe(1);
  });

  it('decodes half floats', () => {
    expect(halfToFloat(0x3c00)).toBe(1);
    expect(halfToFloat(0x3800)).toBe(0.5);
    expect(halfToFloat(0xc000)).toBe(-2);
    expect(halfToFloat(0x7c00)).toBe(Infinity);
    expect(halfToFloat(0x0001)).toBeCloseTo(5.96e-8, 10);
  });

  it('applied EV recovered from the engine exposure matches the camera EV', () => {
    for (const ev of [6, 9.5, 12, 15]) {
      const E = engineExposure(ev, 0);
      expect(Math.log2(50000 / (2.5 * E))).toBeCloseTo(ev, 6);
    }
    // compensation +1 doubles the exposure (one stop brighter image)
    expect(engineExposure(12, 1) / engineExposure(12, 0)).toBeCloseTo(2, 6);
  });
});
