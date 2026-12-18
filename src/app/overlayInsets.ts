import { useEffect, type RefObject } from 'react';
/**
 * Height (CSS px from the top of the viewport) taken by the floating bars of the current layout
 * (tool strip, camera strip). Viewport overlays (PiP, view label, camera HUD) start below it.
 * Written by the layout (useTopInset), read by the engine when it places the PiP. Desktop keeps
 * the historical 84 px.
 */
export const overlayInsets = { top: 84 };

export function setTopInset(px: number | null) {
  overlayInsets.top = px ?? 84;
  const root = document.documentElement;
  if (px === null) root.style.removeProperty('--vp-top');
  else root.style.setProperty('--vp-top', `${Math.round(px)}px`);
}

/** Keeps the top inset at the bottom edge of `ref` (relative to its positioned parent, the viewport) while mounted. */
export function useTopInset(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current;
    const host = el?.offsetParent as HTMLElement | null;
    if (!el || !host) return;
    const measure = () => {
      const r = el.getBoundingClientRect();
      const h = host.getBoundingClientRect();
      setTopInset(Math.max(0, r.bottom - h.top) + 6);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(host);
    measure();
    return () => {
      ro.disconnect();
      setTopInset(null);
    };
  }, [ref]);
}
