import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyLayout, type LayoutMetrics } from '@/ui/adaptive/layoutMode';
import { applySplit, splitFor, DEFAULT_TABLET } from '@/ui/adaptive/workspace';
import { resolveSnap, snapHeights } from '@/ui/adaptive/Sheet';
import { classifyTwoFinger, isDoubleTap, isTwoFingerTap } from '@/engine/Gestures';

const touch = (width: number, height: number): LayoutMetrics => ({ width, height, coarse: true, hover: false, touchPoints: 5, dpr: 3 });
const mouse = (width: number, height: number): LayoutMetrics => ({ width, height, coarse: false, hover: true, touchPoints: 0, dpr: 2 });

describe('classifyLayout', () => {
  it('phones in both orientations', () => {
    expect(classifyLayout(touch(390, 664)).mode).toBe('phone-portrait');
    expect(classifyLayout(touch(844, 390)).mode).toBe('phone-landscape');
    expect(classifyLayout(touch(932, 430)).mode).toBe('phone-landscape'); // Pro Max landscape: short side 430
  });
  it('tablets in both orientations (iPad mini to iPad Pro 13")', () => {
    expect(classifyLayout(touch(744, 1133)).mode).toBe('tablet-portrait');
    expect(classifyLayout(touch(1194, 834)).mode).toBe('tablet-landscape');
    expect(classifyLayout(touch(1376, 1032)).mode).toBe('tablet-landscape');
    expect(classifyLayout(touch(1024, 1366)).mode).toBe('tablet-portrait');
  });
  it('desktop for mouse windows, tablet presentation when the window is narrow', () => {
    expect(classifyLayout(mouse(1440, 900)).mode).toBe('desktop');
    expect(classifyLayout(mouse(1194, 834)).mode).toBe('desktop'); // a mouse at iPad size is still a workstation
    expect(classifyLayout(mouse(820, 900)).platform).toBe('tablet');
    expect(classifyLayout(mouse(500, 900)).platform).toBe('phone');
  });
  it('a large touch screen (touch monitor) is desktop; override forces a presentation', () => {
    expect(classifyLayout(touch(1920, 1080)).platform).toBe('desktop');
    expect(classifyLayout(mouse(1440, 900), 'tablet').mode).toBe('tablet-landscape');
    expect(classifyLayout(touch(390, 664), 'desktop').mode).toBe('desktop');
  });
  it('touch flag follows the pointer', () => {
    expect(classifyLayout(mouse(1440, 900)).touch).toBe(false);
    expect(classifyLayout(touch(1194, 834)).touch).toBe(true);
  });
});

describe('split presets', () => {
  it('each preset opens the expected panels; custom restores the saved arrangement', () => {
    expect(applySplit(DEFAULT_TABLET, 'viewport')).toMatchObject({ left: null, right: false, bottom: false });
    expect(applySplit(DEFAULT_TABLET, 'inspector')).toMatchObject({ left: null, right: true, bottom: false });
    expect(applySplit(DEFAULT_TABLET, 'scene')).toMatchObject({ left: 'scene', right: false, bottom: false });
    expect(applySplit(DEFAULT_TABLET, 'timeline')).toMatchObject({ left: null, right: false, bottom: true });
    expect(applySplit({ ...DEFAULT_TABLET, custom: { left: 'lighting', right: true, bottom: true } }, 'custom')).toMatchObject({ left: 'lighting', right: true, bottom: true });
  });
  it('a manual arrangement maps back to a preset or custom', () => {
    expect(splitFor(null, false, false)).toBe('viewport');
    expect(splitFor(null, true, false)).toBe('inspector');
    expect(splitFor('scene', false, false)).toBe('scene');
    expect(splitFor(null, false, true)).toBe('timeline');
    expect(splitFor('assets', true, false)).toBe('custom');
  });
});

describe('bottom sheet snapping', () => {
  const H = 600;
  it('snap heights are ordered and fit the container', () => {
    const h = snapHeights(H);
    expect(h.peek).toBeLessThan(h.half);
    expect(h.half).toBeLessThan(h.full);
    expect(h.full).toBeLessThanOrEqual(H);
  });
  it('slow release lands on the nearest snap; far below the peek closes', () => {
    expect(resolveSnap(110, 0, H)).toBe('peek');
    expect(resolveSnap(320, 0, H)).toBe('half');
    expect(resolveSnap(560, 0, H)).toBe('full');
    expect(resolveSnap(30, 0, H)).toBeNull();
  });
  it('a flick jumps to the next snap in its direction', () => {
    expect(resolveSnap(320, 1.2, H)).toBe('full');
    expect(resolveSnap(320, -1.2, H)).toBe('half');
    expect(resolveSnap(290, -1.2, H)).toBe('peek');
    expect(resolveSnap(100, -1.2, H)).toBeNull();
  });
});

describe('touch gestures', () => {
  it('two-finger motion locks to the dominant gesture after the threshold', () => {
    expect(classifyTwoFinger(4, 0.01, 200, 5)).toBeNull();
    expect(classifyTwoFinger(40, 0.02, 200, 6)).toBe('pinch');
    expect(classifyTwoFinger(3, 0.4, 200, 6)).toBe('rotate');
    expect(classifyTwoFinger(2, 0.01, 200, 30)).toBe('pan');
  });
  it('double tap needs two taps close in time and space', () => {
    expect(isDoubleTap(null, 100, 10, 10)).toBe(false);
    expect(isDoubleTap({ t: 0, x: 10, y: 10 }, 200, 14, 12)).toBe(true);
    expect(isDoubleTap({ t: 0, x: 10, y: 10 }, 500, 10, 10)).toBe(false);
    expect(isDoubleTap({ t: 0, x: 10, y: 10 }, 200, 80, 10)).toBe(false);
  });
  it('two-finger tap = quick, still, exactly two fingers', () => {
    expect(isTwoFingerTap(150, 4, 2)).toBe(true);
    expect(isTwoFingerTap(450, 4, 2)).toBe(false);
    expect(isTwoFingerTap(150, 30, 2)).toBe(false);
    expect(isTwoFingerTap(150, 4, 3)).toBe(false);
  });
});

describe('workspace persistence', () => {
  beforeEach(() => {
    const mem = new Map<string, string>();
    vi.stubGlobal('localStorage', { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k) });
    vi.resetModules();
  });
  it('saves per platform and restores on the next load, filling new fields with defaults', async () => {
    const a = await import('@/ui/adaptive/workspace');
    a.useWorkspace.getState().setTablet({ split: 'scene', left: 'scene', leftW: 333 });
    a.useWorkspace.getState().setPhone({ tab: 'camera', snap: 'full' });
    a.useWorkspace.getState().setSticks('phone', { oneHanded: true, hand: 'left' });
    const raw = JSON.parse(localStorage.getItem('vcs.ws.tablet')!);
    delete raw.camBar; // as if saved by an older version
    localStorage.setItem('vcs.ws.tablet', JSON.stringify(raw));
    vi.resetModules();
    const b = await import('@/ui/adaptive/workspace');
    const st = b.useWorkspace.getState();
    expect(st.tablet).toMatchObject({ split: 'scene', left: 'scene', leftW: 333, camBar: true });
    expect(st.phone).toMatchObject({ tab: 'camera', snap: 'full' });
    expect(st.phone.sticks).toMatchObject({ oneHanded: true, hand: 'left', scale: 0.9 });
    expect(st.arranging).toBe(false);
  });
  it('reset restores the defaults of one platform only', async () => {
    const a = await import('@/ui/adaptive/workspace');
    a.useWorkspace.getState().setTablet({ leftW: 400 });
    a.useWorkspace.getState().setPhone({ tab: 'more' });
    a.useWorkspace.getState().resetWorkspace('tablet');
    expect(a.useWorkspace.getState().tablet.leftW).toBe(a.DEFAULT_TABLET.leftW);
    expect(a.useWorkspace.getState().phone.tab).toBe('more');
  });
});
