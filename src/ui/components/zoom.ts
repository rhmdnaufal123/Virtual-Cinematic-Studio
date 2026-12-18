/**
 * Pointer geometry under CSS `zoom` (Customize UI → panel scale zooms the top bar, docked panels and
 * the timeline). Inside a zoomed box, `left` / `width` and the other layout values are in the box's
 * own (unzoomed) px, while `clientX` is in viewport px; mixing the two put the timeline playhead
 * short of the finger at a scale below 1 (and past it above 1).
 *
 * Browsers disagree on getBoundingClientRect under zoom: the standard behaviour (Chrome 128+,
 * Firefox, recent Safari) reports zoomed (viewport) px, older WebKit reports the box's own px. The
 * helpers tell the two apart by comparing the rect width with the layout width.
 */

/** Effective CSS zoom of an element: the product of `zoom` on it and on its ancestors. */
export function cssZoom(el: Element | null): number {
  let z = 1;
  for (let n = el; n; n = n.parentElement) {
    const v = parseFloat(getComputedStyle(n).zoom);
    if (Number.isFinite(v) && v > 0) z *= v;
  }
  return z;
}

export interface LocalFrame {
  /** effective zoom: viewport px per local px */
  z: number;
  /** viewport x → the element's own px from its left edge */
  x: (clientX: number) => number;
  /** viewport y → the element's own px from its top edge */
  y: (clientY: number) => number;
}

/**
 * Converts pointer coordinates to `el`'s own layout px (what its children's left / width use).
 * Measure once per gesture (pointerdown) and reuse while the gesture runs.
 */
export function localFrame(el: Element): LocalFrame {
  const z = cssZoom(el);
  const r = el.getBoundingClientRect();
  const w = layoutSize(el).w;
  // standard: rect in viewport px (width ≈ w·z); older WebKit: rect in own px (width ≈ w)
  const rectZoomed = z === 1 || w === 0 || Math.abs(r.width - w * z) <= Math.abs(r.width - w);
  const left = rectZoomed ? r.left : r.left * z;
  const top = rectZoomed ? r.top : r.top * z;
  return { z, x: (cx) => (cx - left) / z, y: (cy) => (cy - top) / z };
}

/** Layout (own px) size: offsetWidth for HTML boxes, clientWidth for an outer <svg>. */
function layoutSize(el: Element): { w: number; h: number } {
  const h = el as HTMLElement;
  return typeof h.offsetWidth === 'number' ? { w: h.offsetWidth, h: h.offsetHeight } : { w: el.clientWidth, h: el.clientHeight };
}

/** Pointer position as a fraction (0..1) of `el`'s width and height. */
export function localFraction(el: Element, clientX: number, clientY: number): { fx: number; fy: number } {
  const f = localFrame(el);
  const { w, h } = layoutSize(el);
  return { fx: f.x(clientX) / Math.max(1, w), fy: f.y(clientY) / Math.max(1, h) };
}
