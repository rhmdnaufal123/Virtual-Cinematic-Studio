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

import { RIG_SPECS, heightRoom, walkLift } from '../src/camera/RigConstraints';

describe('up / down height room of a piloted support', () => {
  it('handheld above its 2.1 m limit: up blocked, down free (▲ shows MAX)', () => {
    const r = heightRoom('handheld', 2.6, 0)!;
    expect(r.hi).toBe(RIG_SPECS.handheld.height[1]);
    expect(r.up).toBe(false);
    expect(r.down).toBe(true);
  });
  it('handheld at 1.2 m: both directions free', () => {
    expect(heightRoom('handheld', 1.2, 0)).toMatchObject({ up: true, down: true });
  });
  it('measured from the ground below, not from y = 0', () => {
    expect(heightRoom('handheld', 3.2, 2)!.up).toBe(true);
  });
  it('supports where up / down is not a height control give null', () => {
    expect(heightRoom('slider', 1, 0)).toBeNull();
    expect(heightRoom('crane', 1, 0)).toBeNull();
    expect(heightRoom('vehicle', 1, 0)).toBeNull();
  });
  it('walking lift follows the speed setting (0.6 – 3 m/s)', () => {
    expect(walkLift(1)).toBe(0.6);
    expect(walkLift(4)).toBe(0.6);
    expect(walkLift(20)).toBe(3);
  });
});
