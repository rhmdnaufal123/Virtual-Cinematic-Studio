import type { FocusArea, FocusSettings, FocusSpeed } from '@/project/types';

/**
 * Autofocus, renderer-independent: where to measure (sample pattern of the focus area), which
 * measured subject wins (priority), and how the lens moves to it (a focus servo working in
 * diopters, like a focus ring). The engine casts the rays against the scene and feeds the hits in.
 *
 * Modes: MF (no automation), AF (automatic: refocuses when the subject changes beyond the
 * sensitivity threshold for longer than the hold time), AF-C (continuous: follows every change,
 * hold only bridges a lost subject), AF-S (single: focuses once on a trigger, then locks).
 */

export const DEFAULT_FOCUS: FocusSettings = {
  mode: 'manual',
  area: 'center',
  areaSize: 0.35,
  point: [0, 0],
  targetId: null,
  track: false,
  locked: false,
  speed: 'normal',
  customSeconds: 0.6,
  transition: 'smooth',
  sensitivity: 0.5,
  hold: 0.3,
  priority: 'nearest',
  minM: 0,
  maxM: 1000
};

export function focusSettings(f: Partial<FocusSettings> | undefined): FocusSettings {
  return { ...DEFAULT_FOCUS, ...(f ?? {}) };
}

export const FOCUS_MODE_LABELS: Record<FocusSettings['mode'], string> = { manual: 'MF', af: 'AF', 'af-c': 'AF-C', 'af-s': 'AF-S' };
export const FOCUS_AREA_LABELS: Record<FocusArea, string> = { center: 'Center', wide: 'Wide', zone: 'Zone', spot: 'Spot', object: 'Selected object', touch: 'Touch' };

/** Transition time (s) for a full pull, per speed preset. */
export function focusSeconds(speed: FocusSpeed, custom: number): number {
  if (speed === 'slow') return 1.4;
  if (speed === 'fast') return 0.18;
  if (speed === 'custom') return Math.max(0.02, custom);
  return 0.55;
}

/** A focus area as drawn on the frame: gate coords −1..1, y up (half extents). */
export interface FocusAreaShape {
  kind: 'box' | 'circle';
  cx: number;
  cy: number;
  hx: number;
  hy: number;
}

/**
 * The focus area exactly as the autofocus measures it. The viewport draws this same shape, so the
 * box on screen is the region the rays sample. Sizes are fractions of the frame height (x is
 * divided by the gate aspect to stay square on screen), except Wide, which covers the gate.
 */
export function focusAreaShape(area: FocusArea, size: number, point: [number, number], aspect: number): FocusAreaShape | null {
  const a = Math.max(0.2, aspect);
  const s = Math.max(0.05, Math.min(1, size));
  // keep an off-centre zone / point inside the frame
  const inside = (cx: number, cy: number, hx: number, hy: number): FocusAreaShape => ({ kind: 'box', cx: Math.max(-1 + hx, Math.min(1 - hx, cx)), cy: Math.max(-1 + hy, Math.min(1 - hy, cy)), hx, hy });
  switch (area) {
    case 'spot':
      return { kind: 'circle', cx: 0, cy: 0, hx: 0.025 / a, hy: 0.025 };
    case 'center':
      return { kind: 'box', cx: 0, cy: 0, hx: 0.09 / a, hy: 0.09 };
    case 'wide': {
      // Area size scales the wide area too: 0.1 → 45 % of the gate, 1 → 90 %
      const h = 0.4 + 0.5 * s;
      return { kind: 'box', cx: 0, cy: 0, hx: h, hy: h };
    }
    case 'zone':
      return inside(point[0], point[1], (s * 0.5) / a, s * 0.5);
    case 'touch': {
      const b = inside(point[0], point[1], 0.05 / a, 0.05);
      return { ...b, kind: 'circle' };
    }
    case 'object':
      return null;
  }
}

/** Sample points (gate coords −1..1, y up) for a focus area: a grid inside its shape. */
export function samplePattern(area: FocusArea, size: number, point: [number, number], aspect: number): Array<[number, number]> {
  const sh = focusAreaShape(area, size, point, aspect);
  if (!sh || area === 'spot') return [[0, 0]];
  const grid = (ex: number, ey: number, n: number) => {
    const out: Array<[number, number]> = [];
    for (let j = 0; j < n; j++)
      for (let i = 0; i < n; i++) {
        const u = n === 1 ? 0 : (i / (n - 1)) * 2 - 1;
        const v = n === 1 ? 0 : (j / (n - 1)) * 2 - 1;
        out.push([clamp1(sh.cx + u * ex), clamp1(sh.cy + v * ey)]);
      }
    return out;
  };
  // a circle's grid stays inside the circle (corners at the rim)
  const k = sh.kind === 'circle' ? Math.SQRT1_2 : 1;
  const n = area === 'wide' ? 5 : area === 'zone' && size >= 0.5 ? 5 : 3;
  return grid(sh.hx * k, sh.hy * k, n);
}

/**
 * Tracking follows the focus target anywhere in the frame. It needs a continuously measuring mode:
 * AF or AF-C. AF-S focuses once (on the target if there is one) and then locks; MF never moves.
 */
export function trackingActive(f: Pick<FocusSettings, 'mode' | 'track' | 'targetId'>): boolean {
  return (f.mode === 'af' || f.mode === 'af-c') && f.track && !!f.targetId;
}

/**
 * Body test for a skinned character (its bounds are far bigger than the body): distance along the
 * ray (d unit length) to the nearest bone segment the ray passes within `radius` of, or null when
 * the ray passes beside the body.
 */
export function rayBonesHit(o: [number, number, number], d: [number, number, number], segments: Array<[[number, number, number], [number, number, number]]>, radius: number): number | null {
  let best: number | null = null;
  for (const [a, b] of segments) {
    const r = raySegment(o, d, a, b);
    if (r.dist <= radius && r.t > 0 && (best === null || r.t < best)) best = r.t;
  }
  // the ray meets the surface of the limb, not its axis
  return best === null ? null : Math.max(1e-3, best - radius * 0.7);
}

/** Closest approach between a ray o + t·d (t ≥ 0) and a segment a–b: t along the ray, distance. */
export function raySegment(o: [number, number, number], d: [number, number, number], a: [number, number, number], b: [number, number, number]): { t: number; dist: number } {
  const u: [number, number, number] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const w: [number, number, number] = [o[0] - a[0], o[1] - a[1], o[2] - a[2]];
  const dot = (x: number[], y: number[]) => x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
  const A = dot(d, d);
  const B = dot(d, u);
  const C = dot(u, u);
  const D = dot(d, w);
  const E = dot(u, w);
  const den = A * C - B * B;
  let t = 0;
  let sg = 0;
  if (C < 1e-12) {
    t = Math.max(0, -D / A);
  } else {
    sg = den > 1e-12 ? Math.max(0, Math.min(1, (A * E - B * D) / den)) : 0;
    t = Math.max(0, (B * sg - D) / A);
    // re-project the segment parameter for the clamped t
    sg = Math.max(0, Math.min(1, (dot(u, [o[0] + d[0] * t - a[0], o[1] + d[1] * t - a[1], o[2] + d[2] * t - a[2]])) / C));
    t = Math.max(0, (B * sg - D) / A);
  }
  const p = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
  const q = [a[0] + u[0] * sg, a[1] + u[1] * sg, a[2] + u[2] * sg];
  return { t, dist: Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) };
}

const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** One measured ray: focal-plane distance (along the optical axis), what was hit, where in the gate. */
export interface FocusSample {
  /** Distance along the optical axis, m (Infinity = nothing hit). */
  d: number;
  objectId: string | null;
  gx: number;
  gy: number;
}

/** Picks the subject among the samples: nearest, closest to the area centre, or the focus target. */
export function chooseSubject(samples: FocusSample[], priority: FocusSettings['priority'], targetId: string | null, centre: [number, number] = [0, 0]): FocusSample | null {
  const hits = samples.filter((s) => Number.isFinite(s.d) && s.d > 0);
  if (!hits.length) return null;
  if (priority === 'target' && targetId) {
    const t = hits.filter((s) => s.objectId === targetId);
    if (t.length) return t.reduce((a, b) => (b.d < a.d ? b : a));
  }
  // objects before the set (walls / floor), which only win when nothing else is there
  const objects = hits.filter((s) => s.objectId);
  const pool = objects.length ? objects : hits;
  if (priority === 'center') {
    return pool.reduce((a, b) => (Math.hypot(b.gx - centre[0], b.gy - centre[1]) < Math.hypot(a.gx - centre[0], a.gy - centre[1]) ? b : a));
  }
  return pool.reduce((a, b) => (b.d < a.d ? b : a));
}

export type FocusState = 'idle' | 'searching' | 'focusing' | 'locked' | 'failed';

/**
 * The lens servo plus the AF decision logic. `measure` is the subject distance this tick (null =
 * nothing found). Works in diopters (1/m) so near pulls are proportionally finer, like a lens.
 */
export class FocusServo {
  /** Current lens focus distance, m. */
  distance: number;
  state: FocusState = 'idle';
  /** Subject distance being focused on (m) or null. */
  goal: number | null = null;
  private candidate: number | null = null;
  private candidateT = 0;
  private lostT = 0;
  private from = 0;
  private t = 0;
  private vel = 0;
  /** AF-S: done once; cleared by trigger(). */
  private single = false;
  constructor(distance: number) {
    this.distance = distance;
  }

  /** AF-S / touch: focus again on the next measurement. */
  trigger() {
    this.single = false;
    this.candidate = null;
    this.goal = null;
    this.state = 'searching';
  }

  /** Jump without a transition (mode switches, cuts). */
  snap(d: number) {
    this.distance = d;
    this.goal = d;
    this.vel = 0;
  }

  step(measure: number | null, dt: number, f: FocusSettings, limits: { min: number; max: number }): number {
    const lo = Math.max(limits.min, f.minM, 0.05);
    const hi = Math.max(lo, Math.min(limits.max, f.maxM || Infinity));
    if (f.mode === 'manual') {
      this.state = 'idle';
      return this.distance;
    }
    if (f.locked || (f.mode === 'af-s' && this.single && this.goal !== null && this.state === 'locked')) {
      this.state = 'locked';
      return this.distance;
    }
    // --- decide the goal ---
    const valid = measure !== null && Number.isFinite(measure) && measure > 0;
    const m = valid ? Math.min(hi, Math.max(lo, measure!)) : null;
    const outOfRange = valid && (measure! < lo * 0.98 || measure! > hi * 1.02);
    if (m === null) {
      this.lostT += dt;
      // keep the last focus for the hold time, then report the loss
      if (this.lostT > Math.max(0.15, f.hold)) this.state = this.goal === null ? 'searching' : 'failed';
    } else {
      this.lostT = 0;
      const thr = threshold(f);
      const diff = this.goal === null ? Infinity : Math.abs(1 / m - 1 / this.goal);
      if (this.goal === null || f.mode === 'af-s') {
        this.setGoal(m);
      } else if (diff > thr) {
        if (f.mode === 'af-c') this.setGoal(m);
        else {
          // AF: a new subject must persist for the hold time (no flicker between subjects)
          if (this.candidate === null || Math.abs(1 / m - 1 / this.candidate) > thr) {
            this.candidate = m;
            this.candidateT = 0;
          } else this.candidateT += dt;
          if (this.candidateT >= f.hold) this.setGoal(m);
        }
      } else {
        this.candidate = null;
        // within the threshold: AF-C keeps following small moves continuously
        if (f.mode === 'af-c') this.goal = m;
      }
    }
    // --- drive the lens toward the goal ---
    if (this.goal !== null) {
      const T = focusSeconds(f.speed, f.customSeconds);
      const cur = 1 / this.distance;
      const tgt = 1 / this.goal;
      let next = cur;
      if (f.transition === 'linear') {
        // constant ring speed: a full 0.1 m → ∞ pull (10 D) takes ~T × 4
        const rate = 2.5 / T;
        next = cur + Math.sign(tgt - cur) * Math.min(Math.abs(tgt - cur), rate * dt);
      } else if (f.transition === 'ease') {
        this.t = Math.min(T, this.t + dt);
        const u = this.t / T;
        const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        next = this.from + (tgt - this.from) * e;
        if (u >= 1) next = tgt;
      } else {
        // critically damped spring: no overshoot, eases in and out
        const w = 4 / T;
        const acc = w * w * (tgt - cur) - 2 * w * this.vel;
        this.vel += acc * dt;
        next = cur + this.vel * dt;
        if ((tgt - cur) * (tgt - next) < 0) {
          next = tgt;
          this.vel = 0;
        }
      }
      this.distance = 1 / Math.max(1 / 5000, next);
      const settled = Math.abs(1 / this.distance - tgt) < 0.004;
      if (settled) {
        this.distance = this.goal;
        this.vel = 0;
        if (m === null && this.lostT > Math.max(0.15, f.hold)) this.state = 'failed';
        else if (outOfRange) this.state = 'failed';
        else {
          this.state = 'locked';
          if (f.mode === 'af-s') this.single = true;
        }
      } else if (m !== null || this.lostT <= Math.max(0.15, f.hold)) this.state = 'focusing';
    }
    return this.distance;
  }

  private setGoal(m: number) {
    if (this.goal !== null && Math.abs(1 / m - 1 / this.goal) < 1e-6) return;
    this.goal = m;
    this.candidate = null;
    this.candidateT = 0;
    this.from = 1 / this.distance;
    this.t = 0;
  }
}

/** Refocus threshold in diopters from the sensitivity (1 = reacts to tiny changes). */
export function threshold(f: Pick<FocusSettings, 'sensitivity' | 'mode'>): number {
  const s = Math.max(0, Math.min(1, f.sensitivity));
  const base = 0.12 * Math.pow(1 - s, 1.5) + 0.004;
  return f.mode === 'af-c' ? base * 0.5 : base;
}

/** Focus distance along the optical axis from camera position / forward to a world point. */
export function focalPlaneDistance(cam: [number, number, number], fwd: [number, number, number], p: [number, number, number]): number {
  return (p[0] - cam[0]) * fwd[0] + (p[1] - cam[1]) * fwd[1] + (p[2] - cam[2]) * fwd[2];
}
