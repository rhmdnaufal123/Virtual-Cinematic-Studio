/**
 * Moving-head stage fixtures: pan / tilt movement programs and aiming. Pure functions of time, so
 * the viewport, timeline playback and the final render all show the same movement (the engine
 * passes the timeline time while playing or rendering, the wall clock in the editor).
 *
 * Angles: pan turns the yoke about the base's +Y; tilt is measured from the base axis (+Y, tilt 0
 * = beam straight out of the base) toward the base's front (−Z, tilt +90). See MovingHead.
 */
import { Quat, Vec3 } from 'playcanvas';
import type { HeadProgram, MovingHead, Vec3T } from '@/project/types';

export interface HeadProgramInfo {
  id: HeadProgram;
  label: string;
  help: string;
}

export const HEAD_PROGRAMS: HeadProgramInfo[] = [
  { id: 'static', label: 'Static', help: 'Holds the home pan / tilt.' },
  { id: 'circle', label: 'Circle', help: 'Beam draws a circle around the home position (pan and tilt 90° apart).' },
  { id: 'figure8', label: 'Figure 8', help: 'Pan once, tilt twice per cycle: a lying figure eight.' },
  { id: 'pan-sweep', label: 'Pan sweep', help: 'Side to side around the home pan.' },
  { id: 'tilt-wave', label: 'Tilt wave', help: 'Up and down around the home tilt; offset phases across a row make a wave.' },
  { id: 'ballyhoo', label: 'Ballyhoo', help: 'Wide, fast pan and tilt sweeps at different rates (crowd / audience sweeps).' },
  { id: 'fan', label: 'Fan in / out', help: 'Beams of a group open and close like a fan around the centre (uses each fixture’s fan position).' },
  { id: 'random', label: 'Random', help: 'Smooth pseudo-random movement, different per fixture (phase), repeatable on every playback.' },
  { id: 'follow', label: 'Follow target', help: 'Keeps the beam on the chosen object wherever it or the fixture moves.' }
];

export function programInfo(id: HeadProgram): HeadProgramInfo {
  return HEAD_PROGRAMS.find((p) => p.id === id) ?? HEAD_PROGRAMS[0];
}

export function defaultHead(over: Partial<MovingHead> = {}): MovingHead {
  return { pan: 0, tilt: 45, program: 'static', speed: 0.2, size: 40, tiltSize: 25, phase: 0, fan: 0, targetId: null, ...over };
}

export function headAnimated(h: MovingHead | null | undefined): boolean {
  return !!h && h.program !== 'static' && (h.program === 'follow' || h.speed > 0);
}

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Pan / tilt limits of a fixture (± half range). */
export interface HeadLimits {
  pan: number;
  tilt: number;
}

export const DEFAULT_LIMITS: HeadLimits = { pan: 270, tilt: 135 };

/**
 * Pan / tilt of the head at time `t` (s). `follow` is the pan / tilt that points at the target
 * (program "follow"; null = no target, the home position is held).
 */
export function headAngles(h: MovingHead, t: number, limits: HeadLimits = DEFAULT_LIMITS, follow: { pan: number; tilt: number } | null = null): { pan: number; tilt: number } {
  let pan = h.pan;
  let tilt = h.tilt;
  const x = t * Math.max(0, h.speed) + (h.phase ?? 0);
  const a = TAU * x;
  switch (h.program) {
    case 'circle':
      pan += h.size * Math.cos(a);
      tilt += h.tiltSize * Math.sin(a);
      break;
    case 'figure8':
      pan += h.size * Math.sin(a);
      tilt += h.tiltSize * Math.sin(2 * a);
      break;
    case 'pan-sweep':
      pan += h.size * Math.sin(a);
      break;
    case 'tilt-wave':
      tilt += h.tiltSize * Math.sin(a);
      break;
    case 'ballyhoo':
      pan += h.size * Math.sin(a);
      tilt += h.tiltSize * Math.sin(a * 1.618 + 1.3);
      break;
    case 'fan': {
      const open = 0.5 - 0.5 * Math.cos(a); // 0 closed … 1 open
      pan += h.size * h.fan * open;
      tilt += h.tiltSize * Math.abs(h.fan) * open * 0.5;
      break;
    }
    case 'random': {
      // a few incommensurate sines per axis, seeded by the phase: smooth, never repeating visibly
      const s = (h.phase ?? 0) * 17.31;
      pan += h.size * (0.55 * Math.sin(a * 0.73 + s) + 0.3 * Math.sin(a * 1.91 + s * 2.1) + 0.15 * Math.sin(a * 3.07 + s * 0.7));
      tilt += h.tiltSize * (0.55 * Math.sin(a * 0.61 + s * 1.3) + 0.3 * Math.sin(a * 1.37 + s * 0.4) + 0.15 * Math.sin(a * 2.83 + s * 1.9));
      break;
    }
    case 'follow':
      if (follow) {
        pan = follow.pan;
        tilt = follow.tilt;
      }
      break;
    default:
      break;
  }
  return { pan: clamp(pan, -limits.pan, limits.pan), tilt: clamp(tilt, -limits.tilt, limits.tilt) };
}

/**
 * Pan / tilt that point the beam at a point given in the base's local frame (relative to the tilt
 * pivot). Picks the solution nearest to `prev` pan (a head reaches most points two ways: pan φ with
 * tilt θ, or pan φ ± 180 with tilt −θ), so a followed target never makes the yoke spin round.
 */
export function aimAngles(local: { x: number; y: number; z: number }, limits: HeadLimits = DEFAULT_LIMITS, prevPan = 0): { pan: number; tilt: number } | null {
  const { x, y, z } = local;
  const horiz = Math.hypot(x, z);
  if (horiz + Math.abs(y) < 1e-4) return null;
  // beam = Ry(pan) · (0, cos tilt, −sin tilt): horizontal part along (−sin pan, −cos pan)
  const panA = (Math.atan2(-x, -z) * 180) / Math.PI;
  const tiltA = (Math.atan2(horiz, y) * 180) / Math.PI;
  const cands: Array<{ pan: number; tilt: number }> = [];
  for (const k of [-2, -1, 0, 1, 2]) {
    cands.push({ pan: panA + 360 * k, tilt: tiltA });
    cands.push({ pan: panA + 180 + 360 * k, tilt: -tiltA });
  }
  const ok = cands.filter((c) => Math.abs(c.pan) <= limits.pan + 1e-6 && Math.abs(c.tilt) <= limits.tilt + 1e-6);
  const pool = ok.length ? ok : cands;
  pool.sort((p, q) => Math.abs(p.pan - prevPan) - Math.abs(q.pan - prevPan));
  const best = pool[0];
  return { pan: clamp(best.pan, -limits.pan, limits.pan), tilt: clamp(best.tilt, -limits.tilt, limits.tilt) };
}

/** Beam direction in the base's local frame for a pan / tilt (unit vector). */
export function beamDirection(pan: number, tilt: number): { x: number; y: number; z: number } {
  const p = (pan * Math.PI) / 180;
  const t = (tilt * Math.PI) / 180;
  // Ry(pan) applied to (0, cos t, −sin t)
  const lx = 0;
  const ly = Math.cos(t);
  const lz = -Math.sin(t);
  return { x: lx * Math.cos(p) + lz * Math.sin(p), y: ly, z: -lx * Math.sin(p) + lz * Math.cos(p) };
}

/**
 * Spreads a group for the stage console: phase offsets (chase / wave) and fan positions across
 * `n` fixtures in order. `spread` 0 = all in step, 1 = evenly over one cycle.
 */
export function groupOffsets(n: number, spread: number): Array<{ phase: number; fan: number }> {
  return Array.from({ length: n }, (_, i) => ({
    phase: n > 1 ? ((i / n) * spread) % 1 : 0,
    fan: n > 1 ? -1 + (2 * i) / (n - 1) : 0
  }));
}

/**
 * A world point in a head's base frame, relative to the tilt pivot: `basePos` / `baseEuler` are
 * the light object's world position and Euler rotation, `pivot` the tilt-axis height above the base.
 */
export function targetInBase(basePos: Vec3T, baseRot: Quat, pivot: number, target: Vec3T): { x: number; y: number; z: number } {
  const inv = baseRot.clone().invert();
  const d = new Vec3(target[0] - basePos[0], target[1] - basePos[1], target[2] - basePos[2]);
  inv.transformVector(d, d);
  return { x: d.x, y: d.y - pivot, z: d.z };
}

/** Home pan / tilt pointing a head (base at `pos` with Euler `rot`) at `target`. */
export function homeAim(pos: Vec3T, rot: Vec3T, pivot: number, target: Vec3T, limits: HeadLimits = DEFAULT_LIMITS): { pan: number; tilt: number } {
  const q = new Quat().setFromEulerAngles(rot[0], rot[1], rot[2]);
  const a = aimAngles(targetInBase(pos, q, pivot, target), limits, 0);
  return a ? { pan: Math.round(a.pan * 10) / 10, tilt: Math.round(a.tilt * 10) / 10 } : { pan: 0, tilt: 45 };
}
