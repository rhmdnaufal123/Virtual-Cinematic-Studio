/**
 * Touch gesture rules for the viewport, kept pure so they can be unit-tested.
 *
 * Priority (highest first): gizmo handle under the finger → long press (context menu) →
 * two-finger gesture → one-finger drag (look / orbit, or the active tool) → tap (select).
 * A two-finger gesture locks to ONE of pinch (zoom), rotate (twist) or pan, whichever moved
 * clearly first, until the fingers lift — so a pinch does not also pan and twist the view.
 */

export type TwoFingerGesture = 'pinch' | 'rotate' | 'pan';

/** Movement (px) before a two-finger gesture decides what it is. */
export const TWO_FINGER_LOCK_PX = 14;

/**
 * Classify accumulated two-finger motion since the gesture began: change in finger distance
 * (px), change in angle (radians) at the current finger spread (px), and midpoint travel (px).
 * Returns null until one of them passes the lock threshold.
 */
export function classifyTwoFinger(dDist: number, dAngle: number, spread: number, dMid: number): TwoFingerGesture | null {
  const pinch = Math.abs(dDist);
  const rotate = Math.abs(dAngle) * Math.max(1, spread) * 0.5; // arc length travelled by each finger
  const pan = Math.abs(dMid);
  const best = Math.max(pinch, rotate, pan);
  if (best < TWO_FINGER_LOCK_PX) return null;
  if (best === pinch) return 'pinch';
  if (best === rotate) return 'rotate';
  return 'pan';
}

/** Double tap: two taps within 320 ms and 32 px. */
export function isDoubleTap(prev: { t: number; x: number; y: number } | null, t: number, x: number, y: number): boolean {
  return !!prev && t - prev.t < 320 && Math.hypot(x - prev.x, y - prev.y) < 32;
}

/** Two-finger tap (undo): both fingers down and up within 300 ms, neither moved more than 12 px. */
export function isTwoFingerTap(durationMs: number, maxMovePx: number, fingers: number): boolean {
  return fingers === 2 && durationMs < 300 && maxMovePx <= 12;
}
