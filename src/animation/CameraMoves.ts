import type { CameraData, Keyframe, Transform, Vec3T } from '@/project/types';
import { aimEuler } from '@/project/Builders';

/**
 * Camera movement generator: turns a named move into keyframes starting from the camera's
 * current pose. Everything is ordinary keyframes afterwards, so moves can be refined in the
 * timeline, chained, or combined.
 */
export type MoveId =
  | 'pan-left' | 'pan-right' | 'tilt-up' | 'tilt-down' | 'dolly-in' | 'dolly-out' | 'truck-left' | 'truck-right'
  | 'pedestal-up' | 'pedestal-down' | 'crane-up' | 'crane-down' | 'arc-left' | 'arc-right' | 'orbit' | 'zoom-in'
  | 'zoom-out' | 'dolly-zoom' | 'push-in' | 'pull-out' | 'tracking' | 'whip-pan' | 'rack-focus' | 'crash-zoom'
  | 'drone-flyover' | 'drone-rise' | 'reveal' | 'dutch-roll' | 'handheld' | 'steadicam';

export interface MoveDef {
  id: MoveId;
  name: string;
  group: 'Rotation' | 'Translation' | 'Lens' | 'Combined' | 'Rig feel';
  description: string;
  /** Meaning of the amount parameter. */
  amountLabel: string;
  defaultAmount: number;
}

export const CAMERA_MOVES: MoveDef[] = [
  { id: 'pan-left', name: 'Pan Left', group: 'Rotation', description: 'Rotate horizontally on the head.', amountLabel: 'Degrees', defaultAmount: 30 },
  { id: 'pan-right', name: 'Pan Right', group: 'Rotation', description: 'Rotate horizontally on the head.', amountLabel: 'Degrees', defaultAmount: 30 },
  { id: 'tilt-up', name: 'Tilt Up', group: 'Rotation', description: 'Rotate vertically on the head.', amountLabel: 'Degrees', defaultAmount: 15 },
  { id: 'tilt-down', name: 'Tilt Down', group: 'Rotation', description: 'Rotate vertically on the head.', amountLabel: 'Degrees', defaultAmount: 15 },
  { id: 'whip-pan', name: 'Whip Pan', group: 'Rotation', description: 'Very fast pan with ease-in/out (pair with a cut).', amountLabel: 'Degrees', defaultAmount: 90 },
  { id: 'dutch-roll', name: 'Dutch Roll', group: 'Rotation', description: 'Roll the horizon into a Dutch angle.', amountLabel: 'Degrees', defaultAmount: 12 },
  { id: 'dolly-in', name: 'Dolly In', group: 'Translation', description: 'Move the camera toward the subject.', amountLabel: 'Metres', defaultAmount: 1.5 },
  { id: 'dolly-out', name: 'Dolly Out', group: 'Translation', description: 'Move the camera away from the subject.', amountLabel: 'Metres', defaultAmount: 1.5 },
  { id: 'truck-left', name: 'Truck Left', group: 'Translation', description: 'Move sideways, keeping orientation.', amountLabel: 'Metres', defaultAmount: 1.5 },
  { id: 'truck-right', name: 'Truck Right', group: 'Translation', description: 'Move sideways, keeping orientation.', amountLabel: 'Metres', defaultAmount: 1.5 },
  { id: 'pedestal-up', name: 'Pedestal Up', group: 'Translation', description: 'Raise the camera vertically.', amountLabel: 'Metres', defaultAmount: 0.6 },
  { id: 'pedestal-down', name: 'Pedestal Down', group: 'Translation', description: 'Lower the camera vertically.', amountLabel: 'Metres', defaultAmount: 0.6 },
  { id: 'crane-up', name: 'Crane / Jib Up', group: 'Combined', description: 'Rise while tilting down to keep the subject.', amountLabel: 'Metres', defaultAmount: 2.5 },
  { id: 'crane-down', name: 'Crane / Jib Down', group: 'Combined', description: 'Descend while tilting up to keep the subject.', amountLabel: 'Metres', defaultAmount: 2.5 },
  { id: 'arc-left', name: 'Arc Left', group: 'Combined', description: 'Travel on an arc around the focus point.', amountLabel: 'Degrees', defaultAmount: 45 },
  { id: 'arc-right', name: 'Arc Right', group: 'Combined', description: 'Travel on an arc around the focus point.', amountLabel: 'Degrees', defaultAmount: 45 },
  { id: 'orbit', name: 'Orbit 360°', group: 'Combined', description: 'Full circle around the focus point.', amountLabel: 'Degrees', defaultAmount: 360 },
  { id: 'tracking', name: 'Tracking Shot', group: 'Combined', description: 'Long lateral track that keeps the focus point framed.', amountLabel: 'Metres', defaultAmount: 6 },
  { id: 'reveal', name: 'Reveal', group: 'Combined', description: 'Truck from behind foreground while panning onto the subject.', amountLabel: 'Metres', defaultAmount: 2 },
  { id: 'push-in', name: 'Slow Push-In', group: 'Combined', description: 'Subtle, slow dolly-in for emphasis.', amountLabel: 'Metres', defaultAmount: 0.8 },
  { id: 'pull-out', name: 'Pull-Out Reveal', group: 'Combined', description: 'Pull back and up to reveal the location.', amountLabel: 'Metres', defaultAmount: 4 },
  { id: 'drone-flyover', name: 'Drone Fly-over', group: 'Combined', description: 'Fly forward and over the subject at altitude.', amountLabel: 'Metres', defaultAmount: 30 },
  { id: 'drone-rise', name: 'Drone Rise & Tilt', group: 'Combined', description: 'Vertical rise while tilting down.', amountLabel: 'Metres', defaultAmount: 20 },
  { id: 'zoom-in', name: 'Zoom In', group: 'Lens', description: 'Change focal length (zoom lenses / virtual lens).', amountLabel: 'Factor ×', defaultAmount: 2 },
  { id: 'zoom-out', name: 'Zoom Out', group: 'Lens', description: 'Change focal length (zoom lenses / virtual lens).', amountLabel: 'Factor ×', defaultAmount: 2 },
  { id: 'crash-zoom', name: 'Crash Zoom', group: 'Lens', description: 'Very fast zoom in.', amountLabel: 'Factor ×', defaultAmount: 3 },
  { id: 'dolly-zoom', name: 'Dolly Zoom (Vertigo)', group: 'Lens', description: 'Dolly in while zooming out so the subject stays the same size.', amountLabel: 'Metres', defaultAmount: 2 },
  { id: 'rack-focus', name: 'Rack Focus', group: 'Lens', description: 'Pull focus from the current distance to a new one.', amountLabel: 'Target metres', defaultAmount: 8 },
  { id: 'handheld', name: 'Handheld Feel', group: 'Rig feel', description: 'Adds procedural handheld shake (no keyframes).', amountLabel: 'Shake 0–1', defaultAmount: 0.5 },
  { id: 'steadicam', name: 'Steadicam Float', group: 'Rig feel', description: 'Gentle float with a slow forward walk.', amountLabel: 'Metres', defaultAmount: 3 }
];

export interface MoveResult {
  transform: Keyframe[] | null;
  focalLength: Keyframe[] | null;
  focusDistance: Keyframe[] | null;
  shake: number | null;
}

const RAD = Math.PI / 180;

function fwd(pitch: number, yaw: number): Vec3T {
  return [-Math.sin(yaw * RAD) * Math.cos(pitch * RAD), Math.sin(pitch * RAD), -Math.cos(yaw * RAD) * Math.cos(pitch * RAD)];
}
function right(yaw: number): Vec3T {
  return [Math.cos(yaw * RAD), 0, -Math.sin(yaw * RAD)];
}
function add(a: Vec3T, b: Vec3T, k = 1): Vec3T {
  return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
}
function r3(v: number) {
  return Math.round(v * 1000) / 1000;
}
function T(pos: Vec3T, rot: Vec3T, scale: Vec3T): number[] {
  return [...pos.map(r3), ...rot.map((v) => Math.round(v * 100) / 100), ...scale];
}

export function generateMove(id: MoveId, cam: { transform: Transform; data: CameraData }, start: number, duration: number, amount: number): MoveResult {
  const p0 = cam.transform.position;
  const [pitch, yaw, roll] = cam.transform.rotation;
  const sc = cam.transform.scale;
  const f = fwd(pitch, yaw);
  const r = right(yaw);
  const focus = Math.max(0.5, cam.data.settings.focusDistanceM);
  const target = add(p0, f, focus);
  const end = start + duration;
  const res: MoveResult = { transform: null, focalLength: null, focusDistance: null, shake: null };
  const k = (frame: number, pos: Vec3T, rot: Vec3T, interp: Keyframe['interp'] = 'bezier', ease?: Keyframe['ease']): Keyframe => ({ frame, value: T(pos, rot, sc), interp, ...(ease ? { ease } : {}) });
  const two = (pos: Vec3T, rot: Vec3T, ease?: Keyframe['ease']) => [k(start, p0, [pitch, yaw, roll], 'bezier', ease), k(end, pos, rot)];
  const aimed = (pos: Vec3T): Vec3T => {
    const a = aimEuler(pos, target);
    return [a[0], a[1], roll];
  };
  const focal = cam.data.settings.focalLengthMm;

  switch (id) {
    case 'pan-left':
      res.transform = two(p0, [pitch, yaw + amount, roll]);
      break;
    case 'pan-right':
      res.transform = two(p0, [pitch, yaw - amount, roll]);
      break;
    case 'tilt-up':
      res.transform = two(p0, [pitch + amount, yaw, roll]);
      break;
    case 'tilt-down':
      res.transform = two(p0, [pitch - amount, yaw, roll]);
      break;
    case 'whip-pan':
      res.transform = two(p0, [pitch, yaw - amount, roll], [0.7, 0, 0.3, 1]);
      break;
    case 'dutch-roll':
      res.transform = two(p0, [pitch, yaw, roll + amount]);
      break;
    case 'dolly-in':
    case 'push-in':
      res.transform = two(add(p0, f, amount), [pitch, yaw, roll], id === 'push-in' ? [0.3, 0, 0.7, 1] : undefined);
      res.focusDistance = [{ frame: start, value: [focus], interp: 'bezier' }, { frame: end, value: [Math.max(0.3, focus - amount)], interp: 'bezier' }];
      break;
    case 'dolly-out':
      res.transform = two(add(p0, f, -amount), [pitch, yaw, roll]);
      res.focusDistance = [{ frame: start, value: [focus], interp: 'bezier' }, { frame: end, value: [focus + amount], interp: 'bezier' }];
      break;
    case 'truck-left':
      res.transform = two(add(p0, r, -amount), [pitch, yaw, roll]);
      break;
    case 'truck-right':
      res.transform = two(add(p0, r, amount), [pitch, yaw, roll]);
      break;
    case 'pedestal-up':
      res.transform = two(add(p0, [0, 1, 0], amount), [pitch, yaw, roll]);
      break;
    case 'pedestal-down':
      res.transform = two(add(p0, [0, 1, 0], -amount), [pitch, yaw, roll]);
      break;
    case 'crane-up':
    case 'crane-down': {
      const p1 = add(p0, [0, 1, 0], id === 'crane-up' ? amount : -amount);
      res.transform = two(p1, aimed(p1));
      break;
    }
    case 'arc-left':
    case 'arc-right':
    case 'orbit': {
      const sign = id === 'arc-left' ? 1 : -1;
      const steps = Math.max(2, Math.ceil(Math.abs(amount) / 45));
      const keys: Keyframe[] = [];
      const off: Vec3T = [p0[0] - target[0], p0[1] - target[1], p0[2] - target[2]];
      for (let i = 0; i <= steps; i++) {
        const a = sign * amount * RAD * (i / steps);
        const pos: Vec3T = [target[0] + off[0] * Math.cos(a) + off[2] * Math.sin(a), p0[1], target[2] - off[0] * Math.sin(a) + off[2] * Math.cos(a)];
        keys.push(k(Math.round(start + (duration * i) / steps), pos, i === 0 ? [pitch, yaw, roll] : aimed(pos), 'smooth'));
      }
      res.transform = keys;
      break;
    }
    case 'tracking': {
      const p1 = add(p0, r, amount);
      const t1 = add(target, r, amount);
      const a = aimEuler(p1, t1);
      res.transform = [k(start, p0, [pitch, yaw, roll], 'linear'), k(end, p1, [a[0], a[1], roll], 'linear')];
      break;
    }
    case 'reveal': {
      const p1 = add(p0, r, amount);
      res.transform = two(p1, aimed(p1));
      res.transform[0].value = T(add(p0, r, 0), [pitch, yaw + 25, roll], sc);
      break;
    }
    case 'pull-out': {
      const p1 = add(add(p0, f, -amount), [0, 1, 0], amount * 0.35);
      res.transform = two(p1, aimed(p1));
      res.focusDistance = [{ frame: start, value: [focus], interp: 'bezier' }, { frame: end, value: [focus + amount], interp: 'bezier' }];
      break;
    }
    case 'drone-flyover': {
      const hf: Vec3T = [f[0], 0, f[2]];
      const len = Math.hypot(hf[0], hf[2]) || 1;
      const dir: Vec3T = [hf[0] / len, 0, hf[2] / len];
      const pA: Vec3T = [p0[0], Math.max(p0[1], 12), p0[2]];
      const pB = add(pA, dir, amount);
      res.transform = [k(start, pA, [-30, yaw, 0], 'linear'), k(end, pB, [-55, yaw, 0], 'linear')];
      break;
    }
    case 'drone-rise': {
      const p1 = add(p0, [0, 1, 0], amount);
      res.transform = two(p1, aimed(p1));
      break;
    }
    case 'zoom-in':
    case 'zoom-out':
    case 'crash-zoom': {
      const to = id === 'zoom-out' ? focal / amount : focal * amount;
      res.focalLength = [
        { frame: start, value: [focal], interp: 'bezier', ...(id === 'crash-zoom' ? { ease: [0.8, 0, 0.2, 1] as [number, number, number, number] } : {}) },
        { frame: id === 'crash-zoom' ? Math.round(start + Math.min(duration, 8)) : end, value: [Math.round(to * 10) / 10], interp: 'bezier' }
      ];
      break;
    }
    case 'dolly-zoom': {
      // keep subject size: focal ∝ distance
      const d0 = focus;
      const d1 = Math.max(0.5, d0 - amount);
      res.transform = two(add(p0, f, d0 - d1), [pitch, yaw, roll]);
      res.focalLength = [{ frame: start, value: [focal], interp: 'bezier' }, { frame: end, value: [Math.round(((focal * d1) / d0) * 10) / 10], interp: 'bezier' }];
      res.focusDistance = [{ frame: start, value: [d0], interp: 'bezier' }, { frame: end, value: [d1], interp: 'bezier' }];
      break;
    }
    case 'rack-focus':
      res.focusDistance = [{ frame: start, value: [focus], interp: 'bezier' }, { frame: Math.round(start + Math.min(duration, 36)), value: [amount], interp: 'bezier' }];
      break;
    case 'handheld':
      res.shake = Math.max(0, Math.min(1, amount));
      break;
    case 'steadicam': {
      const p1 = add(p0, [f[0], 0, f[2]], amount);
      res.transform = [k(start, p0, [pitch, yaw, roll], 'smooth'), k(Math.round(start + duration / 2), add(add(p0, [f[0], 0, f[2]], amount / 2), [0, 1, 0], 0.05), [pitch, yaw + 2, roll + 0.8], 'smooth'), k(end, p1, [pitch, yaw - 1, roll], 'smooth')];
      res.shake = 0.12;
      break;
    }
  }
  return res;
}
