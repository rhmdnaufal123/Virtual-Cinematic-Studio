/**
 * Size of the 3D viewport itself (not the screen). On an iPad with a library column and the
 * inspector docked, the viewport can be ~580 px wide: the floating controls then switch to their
 * compact forms (icon-only action bar, smaller sticks, short camera strip) so the picture stays
 * visible. Pure layout: nothing in the scene changes.
 */
import { useEffect, type RefObject } from 'react';
import { create } from 'zustand';

export interface VpSize {
  w: number;
  h: number;
}

export const useViewportSize = create<VpSize>(() => ({ w: 0, h: 0 }));

/** Width below which the floating controls use their compact forms. */
export const COMPACT_W = 760;
/** Height below which they do too (short landscape viewports, timeline docked). */
export const COMPACT_H = 500;

/** Compact when the viewport is narrow or short (0 = not measured yet: not compact). */
export function isCompactViewport(s: VpSize): boolean {
  return (s.w > 0 && s.w < COMPACT_W) || (s.h > 0 && s.h < COMPACT_H);
}

/** Phone viewport this short (landscape with the Animation dock open): the sticks shrink further. */
export const SHORT_H = 300;
export const SHORT_STICK = 0.66;
export function isShortViewport(s: VpSize): boolean {
  return s.h > 0 && s.h < SHORT_H;
}
export function useShortViewport(): boolean {
  return useViewportSize(isShortViewport);
}

export function useCompactViewport(): boolean {
  return useViewportSize(isCompactViewport);
}

/** Keeps the store at the size of `ref` (the viewport's container) while mounted. */
export function useViewportProbe(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const w = Math.round(el.clientWidth);
      const h = Math.round(el.clientHeight);
      const s = useViewportSize.getState();
      if (s.w !== w || s.h !== h) useViewportSize.setState({ w, h });
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [ref]);
}

/** Stick size factor in a compact viewport (on top of the user's own stick scale). */
export const COMPACT_STICK = 0.8;
/** Hold buttons (up / down / roll / zoom): 44 px, 38 px in a compact viewport. */
export const holdPx = (compact: boolean) => (compact ? 38 : 44);
/** Height of the stick groups (the stick is the tallest part) for a stick scale. */
export const stickPx = (scale: number) => Math.round(120 * scale);
