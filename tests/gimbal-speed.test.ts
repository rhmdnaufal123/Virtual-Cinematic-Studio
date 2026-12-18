import { describe, expect, it, beforeEach } from 'vitest';
import { loadLayout, placeAvoiding, type Rect } from '@/ui/mobile/GimbalSpeed';

const over = (p: { x: number; y: number }, w: number, h: number, z: Rect) => p.x < z.x + z.w && p.x + w > z.x && p.y < z.y + z.h && p.y + h > z.y;

describe('gimbal speed control placement', () => {
  const bounds = { w: 1000, h: 700 };
  const sticks: Rect[] = [
    { x: 16, y: 560, w: 120, h: 120 },
    { x: 146, y: 580, w: 44, h: 96 },
    { x: 864, y: 560, w: 120, h: 120 }
  ];

  it('keeps a free position as is', () => {
    expect(placeAvoiding(400, 300, 200, 40, bounds, sticks)).toEqual({ x: 400, y: 300 });
  });

  it('clamps into the viewport', () => {
    expect(placeAvoiding(-50, 900, 200, 40, bounds, [])).toEqual({ x: 8, y: 652 });
  });

  it('a drop on a joystick moves the panel off it', () => {
    for (const z of sticks) {
      const p = placeAvoiding(z.x + 10, z.y + 10, 200, 40, bounds, sticks);
      expect(sticks.some((s) => over(p, 200, 40, s))).toBe(false);
    }
  });

  it('finds a free spot in a crowded small landscape viewport', () => {
    const small = { w: 660, h: 300 };
    const zones: Rect[] = [
      { x: 16, y: 170, w: 120, h: 120 },
      { x: 146, y: 190, w: 44, h: 96 },
      { x: 524, y: 170, w: 120, h: 120 },
      { x: 422, y: 190, w: 96, h: 96 }
    ];
    const p = placeAvoiding(356, 114, 300, 182, small, zones);
    expect(zones.some((z) => over(p, 300, 182, z))).toBe(false);
    expect(p.x).toBeGreaterThanOrEqual(8);
    expect(p.y + 182).toBeLessThanOrEqual(292);
  });
});

describe('gimbal speed layout persistence', () => {
  beforeEach(() => {
    const m = new Map<string, string>();
    (globalThis as any).localStorage = { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => m.set(k, v), removeItem: (k: string) => m.delete(k) };
  });
  it('defaults to compact at the default place', () => {
    expect(loadLayout()).toEqual({ expanded: false, pos: null });
  });
  it('reads a saved layout and clamps fractions; ignores junk', () => {
    localStorage.setItem('vcs.gimbalSpeed', JSON.stringify({ expanded: true, pos: { fx: 1.4, fy: 0.3 } }));
    expect(loadLayout()).toEqual({ expanded: true, pos: { fx: 1, fy: 0.3 } });
    localStorage.setItem('vcs.gimbalSpeed', '{nope');
    expect(loadLayout()).toEqual({ expanded: false, pos: null });
  });
});
