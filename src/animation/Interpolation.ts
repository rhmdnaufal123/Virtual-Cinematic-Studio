import type { Interpolation, Keyframe, Timeline, Track, TrackProperty } from '@/project/types';

/** Indices of components that are angles in degrees, per property (unwrapped when blending). */
const ANGLE_COMPONENTS: Partial<Record<TrackProperty, number[]>> = { transform: [3, 4, 5] };

export const DEFAULT_EASE: [number, number, number, number] = [0.42, 0, 0.58, 1];

/** Fixed curves of the named easings (CSS ease-in / ease-out / ease-in-out). */
export const EASE_PRESETS: Record<'ease-in' | 'ease-out' | 'ease-in-out', [number, number, number, number]> = {
  'ease-in': [0.42, 0, 1, 1],
  'ease-out': [0, 0, 0.58, 1],
  'ease-in-out': [0.42, 0, 0.58, 1]
};

export const INTERPOLATION_LABELS: Record<Interpolation, string> = {
  linear: 'Linear',
  'ease-in': 'Ease In',
  'ease-out': 'Ease Out',
  'ease-in-out': 'Ease In Out',
  smooth: 'Smooth',
  bezier: 'Bezier Curve',
  step: 'Step (hold)'
};

/** 0..1 → 0..1 for a segment leaving a key with this interpolation (null = smooth / step). */
export function easeFor(interp: Interpolation, u: number, handles?: [number, number, number, number]): number | null {
  if (interp === 'linear') return u;
  if (interp === 'bezier') return cubicBezierEase(u, handles ?? DEFAULT_EASE);
  if (interp === 'ease-in' || interp === 'ease-out' || interp === 'ease-in-out') return cubicBezierEase(u, EASE_PRESETS[interp]);
  return null;
}

/** Solves a CSS-style cubic-bezier easing curve for x → y. */
export function cubicBezierEase(x: number, [x1, y1, x2, y2]: [number, number, number, number]): number {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  let t = x;
  for (let i = 0; i < 8; i++) {
    const xt = ((ax * t + bx) * t + cx) * t - x;
    const d = (3 * ax * t + 2 * bx) * t + cx;
    if (Math.abs(xt) < 1e-6 || Math.abs(d) < 1e-6) break;
    t -= xt / d;
  }
  t = Math.min(1, Math.max(0, t));
  return ((ay * t + by) * t + cy) * t;
}

function wrapAngle(d: number): number {
  return ((((d + 180) % 360) + 360) % 360) - 180;
}

/** Catmull-Rom (cardinal, tension 0) between p1 and p2. */
export function catmull(p0: number, p1: number, p2: number, p3: number, t: number, dt0: number, dt1: number, dt2: number): number {
  // non-uniform tangents scaled by segment durations
  const m1 = ((p2 - p0) / (dt0 + dt1)) * dt1;
  const m2 = ((p3 - p1) / (dt1 + dt2)) * dt1;
  const t2 = t * t;
  const t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2 + (t3 - t2) * m2;
}

/** Returns keys with angle components unwrapped so that consecutive keys take the short path. */
function unwrapped(keys: Keyframe[], angleIdx: number[] | undefined): number[][] {
  const out = keys.map((k) => [...k.value]);
  if (!angleIdx) return out;
  for (let i = 1; i < out.length; i++) {
    for (const a of angleIdx) {
      if (a < out[i].length) out[i][a] = out[i - 1][a] + wrapAngle(out[i][a] - out[i - 1][a]);
    }
  }
  return out;
}

export function evaluateTrack(track: Track, frame: number): number[] | null {
  const keys = track.keys;
  if (!keys.length) return null;
  if (frame <= keys[0].frame) return [...keys[0].value];
  const last = keys[keys.length - 1];
  if (frame >= last.frame) return [...last.value];
  let i = 0;
  while (i < keys.length - 1 && keys[i + 1].frame <= frame) i++;
  const k1 = keys[i];
  const k2 = keys[i + 1];
  const span = k2.frame - k1.frame;
  const u = span > 0 ? (frame - k1.frame) / span : 0;
  if (k1.interp === 'step') return [...k1.value];
  const vals = unwrapped(keys, ANGLE_COMPONENTS[track.property]);
  const v1 = vals[i];
  const v2 = vals[i + 1];
  const n = Math.min(v1.length, v2.length);
  const out: number[] = new Array(n);
  const e = easeFor(k1.interp, u, k1.ease);
  if (e !== null) {
    for (let c = 0; c < n; c++) out[c] = v1[c] + (v2[c] - v1[c]) * e;
    return out;
  }
  // smooth: Catmull-Rom through neighbouring keys (C1-continuous path)
  const v0 = vals[i - 1] ?? v1;
  const v3 = vals[i + 2] ?? v2;
  const dt0 = i > 0 ? k1.frame - keys[i - 1].frame : span;
  const dt2 = i + 2 < keys.length ? keys[i + 2].frame - k2.frame : span;
  for (let c = 0; c < n; c++) out[c] = catmull(v0[c], v1[c], v2[c], v3[c], u, dt0, span, dt2);
  return out;
}

/** All property values animated at `frame`, keyed by target id then property. */
export function evaluateTimeline(tl: Timeline, frame: number): Map<string, Map<TrackProperty, number[]>> {
  const out = new Map<string, Map<TrackProperty, number[]>>();
  for (const t of tl.tracks) {
    if (t.muted) continue;
    const v = evaluateTrack(t, frame);
    if (!v) continue;
    let m = out.get(t.targetId);
    if (!m) out.set(t.targetId, (m = new Map()));
    m.set(t.property, v);
  }
  return out;
}

/** Active camera at `frame` from camera-cut markers (last marker with cameraId at or before frame). */
export function cameraAtFrame(tl: Timeline, frame: number): string | null {
  let best: { frame: number; id: string } | null = null;
  for (const m of tl.markers) {
    if (m.cameraId && m.frame <= frame && (!best || m.frame >= best.frame)) best = { frame: m.frame, id: m.cameraId };
  }
  return best?.id ?? null;
}

export function frameToTimecode(frame: number, fps: number): string {
  const f = Math.max(0, Math.round(frame));
  const ifps = Math.round(fps);
  const totalSec = Math.floor(f / ifps);
  const ff = f % ifps;
  const ss = totalSec % 60;
  const mm = Math.floor(totalSec / 60) % 60;
  const hh = Math.floor(totalSec / 3600);
  const p = (n: number) => n.toString().padStart(2, '0');
  return `${p(hh)}:${p(mm)}:${p(ss)}:${p(ff)}`;
}
