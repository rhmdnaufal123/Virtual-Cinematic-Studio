import { afterEach, describe, expect, it, vi } from 'vitest';
import { cssZoom, localFraction, localFrame } from '../src/ui/components/zoom';

// A timeline-like box 1000 px wide (own px) at viewport x = 100 inside a parent with `zoom: z`.
function box(z: number, rectMode: 'standard' | 'legacy') {
  const parent = { zoom: String(z), parentElement: null };
  const visualLeft = 100;
  const el = {
    zoom: '1',
    parentElement: parent,
    offsetWidth: 1000,
    offsetHeight: 200,
    getBoundingClientRect: () =>
      rectMode === 'standard' ? { left: visualLeft, top: 50, width: 1000 * z, height: 200 * z } : { left: visualLeft / z, top: 50 / z, width: 1000, height: 200 }
  };
  vi.stubGlobal('getComputedStyle', (n: { zoom: string }) => ({ zoom: n.zoom }));
  return el as unknown as HTMLElement;
}

afterEach(() => vi.unstubAllGlobals());

describe('pointer geometry under CSS zoom', () => {
  for (const mode of ['standard', 'legacy'] as const)
    for (const z of [0.85, 1, 1.3])
      it(`${mode} rects, zoom ${z}: a viewport x maps to the box's own px`, () => {
        const el = box(z, mode);
        expect(cssZoom(el)).toBeCloseTo(z);
        const f = localFrame(el);
        // own px 400 is drawn at viewport 100 + 400·z
        expect(f.x(100 + 400 * z)).toBeCloseTo(400, 6);
        expect(f.y(50 + 100 * z)).toBeCloseTo(100, 6);
        expect(localFraction(el, 100 + 250 * z, 50).fx).toBeCloseTo(0.25, 6);
      });
});
