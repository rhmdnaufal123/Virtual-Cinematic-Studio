import { describe, expect, it } from 'vitest';
import { COMPACT_H, COMPACT_STICK, COMPACT_W, holdPx, isCompactViewport, stickPx } from '../src/ui/viewport/viewportSize';

describe('compact viewport', () => {
  it('is not compact before the viewport is measured', () => {
    expect(isCompactViewport({ w: 0, h: 0 })).toBe(false);
  });
  it('iPad 11 landscape with library + inspector docked (~590 × 535) is compact', () => {
    expect(isCompactViewport({ w: 594, h: 535 })).toBe(true);
  });
  it('a wide or full viewport is not compact', () => {
    expect(isCompactViewport({ w: 800, h: 560 })).toBe(false);
    expect(isCompactViewport({ w: 1126, h: 560 })).toBe(false);
  });
  it('a short viewport (timeline docked high) is compact', () => {
    expect(isCompactViewport({ w: 1000, h: COMPACT_H - 1 })).toBe(true);
    expect(isCompactViewport({ w: COMPACT_W, h: COMPACT_H })).toBe(false);
  });
  it('sizes: smaller sticks and hold buttons, still touch-sized', () => {
    expect(stickPx(COMPACT_STICK)).toBe(96);
    expect(stickPx(1)).toBe(120);
    expect(holdPx(true)).toBeGreaterThanOrEqual(36);
    expect(holdPx(false)).toBe(44);
  });
});
