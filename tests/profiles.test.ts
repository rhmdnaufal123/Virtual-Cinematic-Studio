import { describe, expect, it } from 'vitest';
import { QUALITY_PRESETS } from '@/engine/CineView';

const cost = (p: keyof typeof QUALITY_PRESETS) => {
  const q = QUALITY_PRESETS[p];
  return q.renderScale * q.renderScale * q.maxPixelRatio * q.maxPixelRatio * q.msaa + (q.ssao ? 1 : 0) + q.shadowResolution / 2048 + q.ledLights / 16 + (q.bloom ? 0.3 : 0) + (q.dof ? 0.3 : 0);
};

describe('performance profiles', () => {
  it('has the desktop, tablet and mobile profiles', () => {
    for (const p of ['ultra', 'high', 'tablet-high', 'tablet-balanced', 'tablet-performance', 'mobile'] as const) expect(QUALITY_PRESETS[p]).toBeTruthy();
  });
  it('orders the profiles by cost', () => {
    expect(cost('ultra')).toBeGreaterThan(cost('tablet-high'));
    expect(cost('high')).toBeGreaterThan(cost('tablet-high'));
    expect(cost('tablet-high')).toBeGreaterThan(cost('tablet-balanced'));
    expect(cost('tablet-balanced')).toBeGreaterThan(cost('tablet-performance'));
    expect(cost('tablet-performance')).toBeGreaterThanOrEqual(cost('mobile'));
  });
  it('tablet profiles adapt resolution and cap the pixel ratio and frame rate', () => {
    for (const p of ['tablet-high', 'tablet-balanced', 'tablet-performance'] as const) {
      const q = QUALITY_PRESETS[p];
      expect(q.adaptive).toBe(true);
      expect(q.maxPixelRatio).toBeLessThanOrEqual(1.5);
      expect(q.fpsLimit).toBeGreaterThan(0);
    }
  });
});
