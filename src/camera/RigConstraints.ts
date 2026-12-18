import type { RigType } from '@/project/types';

/**
 * Camera support constraints. A cine camera's transform is its head (sensor) pose; the rig's
 * base is derived from that pose plus a small persisted state (track travel, crane arm angles),
 * so moving the camera with the gizmo moves the whole rig, while piloting it moves only what
 * that support can move:
 *
 *  tripod   – position locked; head pans / tilts; up/down = centre column; roll locked by default
 *  slider   – travels along its rail only (clamped to the rail length); head pans / tilts
 *  dolly    – travels along its track + crabs sideways (truck); column up/down; pan / tilt
 *  jib/crane– arm swings and booms about its pivot (camera stays on the arm's end); pan / tilt
 *  gimbal / steadicam – walks freely at operator height, stabilised, roll locked by default
 *  handheld / shoulder – walks freely at operator height with shake, small roll allowed
 *  drone    – free 3D flight with yaw / pitch / roll, kept above the ground
 *  vehicle  – drives on the ground at a fixed mount height
 */

export interface RigState {
  /** Slider / dolly carriage position along the track, m (0 = track centre). */
  travel: number;
  /** Dolly sideways (crab) offset from the track line, m. */
  truck: number;
  /** Track heading in degrees (same convention as camera yaw); null = set on first use. */
  axis: number | null;
  /** Slider / track length, m. */
  length: number;
  /** Crane / jib arm heading (deg, pivot → camera) and elevation (deg). */
  swing: number | null;
  boom: number;
  /** Arm length pivot → camera, m. */
  arm: number;
  /** Roll locked at 0 (tripod, gimbal and dolly heads by default). */
  rollLock: boolean;
}

export interface RigPose {
  position: [number, number, number];
  /** Degrees, applied as setEulerAngles(pitch, yaw, roll). Yaw 0 looks toward −Z. */
  yaw: number;
  pitch: number;
  roll: number;
}

/** Per-frame pilot input: move −1..1 (forward / right / up), look deltas in degrees. */
export interface RigInput {
  f: number;
  r: number;
  up: number;
  yaw: number;
  pitch: number;
  roll: number;
  dt: number;
  /** Base speed, m/s (the navigation speed setting). */
  speed: number;
}

export type RigMove = 'locked' | 'rail' | 'track' | 'arm' | 'walk' | 'fly' | 'drive';

export interface RigSpec {
  move: RigMove;
  /** Head height above the ground, m (column / operator / altitude limits). */
  height: [number, number];
  pitch: [number, number];
  /** Maximum |roll| in degrees when roll is unlocked (0 = never rolls). */
  roll: number;
  rollLockDefault: boolean;
  /** Rotation smoothing time constant, s (stabilisation). */
  smooth: number;
  help: string;
}

export const RIG_SPECS: Record<RigType, RigSpec> = {
  tripod: { move: 'locked', height: [0.35, 2.1], pitch: [-80, 80], roll: 15, rollLockDefault: true, smooth: 0.05, help: 'Position is locked to the legs: the head pans and tilts, up / down raises the centre column. Move the whole tripod with the move tool.' },
  slider: { move: 'rail', height: [0, 99], pitch: [-80, 80], roll: 15, rollLockDefault: true, smooth: 0.05, help: 'The carriage travels along the rail only (move stick / A-D / W-S along the rail); the head pans and tilts.' },
  dolly: { move: 'track', height: [0.6, 1.9], pitch: [-80, 80], roll: 15, rollLockDefault: true, smooth: 0.08, help: 'Moves along the track (dolly), crabs sideways (truck) and raises the column (pedestal); the head pans and tilts.' },
  jib: { move: 'arm', height: [-99, 99], pitch: [-85, 85], roll: 15, rollLockDefault: true, smooth: 0.1, help: 'Left stick / W-S-A-D swings and booms the arm about its pivot, up / down booms too; the remote head pans and tilts.' },
  crane: { move: 'arm', height: [-99, 99], pitch: [-85, 85], roll: 20, rollLockDefault: true, smooth: 0.12, help: 'Left stick / W-S-A-D swings and booms the arm about its pivot, up / down booms too; the remote head pans and tilts.' },
  gimbal: { move: 'walk', height: [0.25, 2.2], pitch: [-90, 40], roll: 30, rollLockDefault: true, smooth: 0.18, help: 'Free movement at operator height with stabilised pan / tilt; roll is held level unless unlocked.' },
  steadicam: { move: 'walk', height: [0.4, 2.0], pitch: [-60, 45], roll: 10, rollLockDefault: true, smooth: 0.25, help: 'Free movement at operator height, heavily stabilised; roll held level unless unlocked.' },
  handheld: { move: 'walk', height: [0.2, 2.1], pitch: [-85, 85], roll: 25, rollLockDefault: false, smooth: 0.06, help: 'Free movement at operator height with handheld shake (Shake in the inspector); roll allowed.' },
  shoulder: { move: 'walk', height: [1.0, 1.85], pitch: [-60, 60], roll: 15, rollLockDefault: false, smooth: 0.08, help: 'Free movement at shoulder height with shake; roll allowed.' },
  drone: { move: 'fly', height: [0.3, 500], pitch: [-90, 30], roll: 45, rollLockDefault: false, smooth: 0.2, help: 'Free 3D flight: move stick flies, up / down climbs, look stick yaws and pitches the gimbal, roll with Z / X or the roll buttons.' },
  vehicle: { move: 'drive', height: [0.3, 4], pitch: [-60, 45], roll: 10, rollLockDefault: true, smooth: 0.1, help: 'Drives on the ground at the mount height: move stick drives and steers the mount, the head pans and tilts.' }
};

export const RIG_DEFAULT_LENGTH: Partial<Record<RigType, number>> = { slider: 1.2, dolly: 3.6 };
export const RIG_DEFAULT_ARM: Partial<Record<RigType, number>> = { jib: 2.2, crane: 5 };
const TRUCK_LIMIT = 1.5;
const BOOM_LIMITS: [number, number] = [-35, 65];

export function defaultRigState(rig: RigType): RigState {
  return {
    travel: 0,
    truck: 0,
    axis: null,
    length: RIG_DEFAULT_LENGTH[rig] ?? 1.2,
    swing: null,
    boom: rig === 'crane' ? 20 : 10,
    arm: RIG_DEFAULT_ARM[rig] ?? 2.2,
    rollLock: RIG_SPECS[rig].rollLockDefault
  };
}

/** Fills missing fields (older projects, a rig type just changed). */
export function rigState(rig: RigType, s: Partial<RigState> | undefined | null): RigState {
  const d = defaultRigState(rig);
  return { ...d, ...(s ?? {}) };
}

const D2R = Math.PI / 180;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
/** Keeps y from moving further outside [lo, hi]; a pose already outside (placed by hand) doesn't jump. */
function limitY(oldY: number, newY: number, lo: number, hi: number): number {
  if (newY > hi && newY > oldY) return Math.max(oldY, hi);
  if (newY < lo && newY < oldY) return Math.min(oldY, lo);
  return newY;
}

/** Horizontal unit vector for a heading (yaw convention: 0 → −Z, 90 → −X). */
export function headingDir(deg: number): [number, number] {
  return [-Math.sin(deg * D2R), -Math.cos(deg * D2R)];
}

/** Direction from crane pivot to camera for an arm heading and elevation. */
export function armDir(swing: number, boom: number): [number, number, number] {
  const [hx, hz] = headingDir(swing);
  const c = Math.cos(boom * D2R);
  return [hx * c, Math.sin(boom * D2R), hz * c];
}

/** Column height (pivot above the ground) a crane / jib is set up with. */
export const ARM_PIVOT_HEIGHT: Partial<Record<RigType, number>> = { jib: 1.5, crane: 2.2 };

/**
 * First use of a crane / jib (no swing yet): picks the boom angle that puts the pivot at the
 * rig's column height under the camera, and the swing along the camera heading.
 */
export function settleArm(rig: RigType, st: RigState, camY: number, groundY: number, yaw: number): RigState {
  if (st.swing != null || !(rig in ARM_PIVOT_HEIGHT)) return st;
  const pivotY = groundY + (ARM_PIVOT_HEIGHT[rig] ?? 1.5);
  const boom = Math.asin(clamp((camY - pivotY) / st.arm, -1, 1)) / D2R;
  return { ...st, swing: wrapDeg(yaw), boom: clamp(boom, BOOM_LIMITS[0], BOOM_LIMITS[1]) };
}

/** The crane / jib pivot (top of the column) for a camera position and rig state. */
export function cranePivot(pos: [number, number, number], st: RigState, yaw: number): [number, number, number] {
  const d = armDir(st.swing ?? yaw, st.boom);
  return [pos[0] - d[0] * st.arm, pos[1] - d[1] * st.arm, pos[2] - d[2] * st.arm];
}

/** Track heading: the persisted axis, or (first use) the camera's heading for a dolly, across it for a slider. */
export function trackAxis(rig: RigType, st: RigState, yaw: number): number {
  if (st.axis != null) return st.axis;
  return rig === 'slider' ? yaw - 90 : yaw;
}

/** Wraps an angle to (−180, 180]. */
export function wrapDeg(a: number): number {
  let x = ((a + 180) % 360 + 360) % 360 - 180;
  if (x === -180) x = 180;
  return x;
}

/**
 * Applies one frame of pilot input to a camera on a rig. Pure: returns the new head pose and rig
 * state; `ground(x, z)` gives the floor height for height limits.
 */
export function stepRig(rig: RigType, pose: RigPose, state: RigState, inp: RigInput, ground: (x: number, z: number) => number): { pose: RigPose; state: RigState } {
  const spec = RIG_SPECS[rig];
  const st: RigState = { ...state };
  const p: [number, number, number] = [...pose.position];
  let yaw = pose.yaw + inp.yaw;
  let pitch = limitY(pose.pitch, pose.pitch + inp.pitch, spec.pitch[0], spec.pitch[1]);
  let roll = st.rollLock ? 0 : limitY(pose.roll, pose.roll + inp.roll, -spec.roll, spec.roll);
  const dt = inp.dt;
  // camera-relative input directions on the ground plane
  const [fx, fz] = headingDir(pose.yaw);
  const [rx, rz] = [-fz, fx]; // right = forward rotated −90° about +Y
  const mx = fx * inp.f + rx * inp.r;
  const mz = fz * inp.f + rz * inp.r;
  const g = ground(p[0], p[2]);
  const y0 = p[1];
  const clampHeight = () => {
    const gg = ground(p[0], p[2]);
    p[1] = limitY(y0, p[1], gg + spec.height[0], gg + spec.height[1]);
  };

  switch (spec.move) {
    case 'locked': {
      // legs stay put: only the centre column changes the height
      p[1] = limitY(y0, p[1] + inp.up * 0.5 * dt, g + spec.height[0], g + spec.height[1]);
      break;
    }
    case 'rail':
    case 'track': {
      const axis = trackAxis(rig, st, pose.yaw);
      st.axis = axis;
      const [ax, az] = headingDir(axis);
      const along = mx * ax + mz * az;
      const v = Math.min(1.5, inp.speed * 0.3);
      const half = st.length / 2;
      const travel = clamp(st.travel + along * v * dt, -half, half);
      const dTravel = travel - st.travel;
      st.travel = travel;
      p[0] += ax * dTravel;
      p[2] += az * dTravel;
      if (spec.move === 'track') {
        const across = mx * -az + mz * ax; // perpendicular (right of the track heading)
        const truck = clamp(st.truck + across * v * dt, -TRUCK_LIMIT, TRUCK_LIMIT);
        const dTruck = truck - st.truck;
        st.truck = truck;
        p[0] += -az * dTruck;
        p[2] += ax * dTruck;
        p[1] += inp.up * 0.4 * dt;
        clampHeight();
      }
      break;
    }
    case 'arm': {
      const swing0 = st.swing ?? pose.yaw;
      const pivot = cranePivot(p, { ...st, swing: swing0 }, pose.yaw);
      const rate = 25 * Math.max(0.25, inp.speed / 4); // deg/s at full stick
      let boom = clamp(st.boom + (inp.f + inp.up) * rate * dt, BOOM_LIMITS[0], BOOM_LIMITS[1]);
      const swing = swing0 - inp.r * rate * dt;
      // keep the head above the floor
      const d = armDir(swing, boom);
      let cy = pivot[1] + d[1] * st.arm;
      const gy = ground(pivot[0] + d[0] * st.arm, pivot[2] + d[2] * st.arm) + 0.15;
      if (cy < gy) {
        boom = Math.max(boom, Math.asin(clamp((gy - pivot[1]) / st.arm, -1, 1)) / D2R);
        cy = pivot[1] + Math.sin(boom * D2R) * st.arm;
      }
      const d2 = armDir(swing, boom);
      st.swing = wrapDeg(swing);
      st.boom = boom;
      p[0] = pivot[0] + d2[0] * st.arm;
      p[1] = cy;
      p[2] = pivot[2] + d2[2] * st.arm;
      // the remote head keeps its pan relative to the arm, like a real swing
      yaw += swing - swing0;
      break;
    }
    case 'walk': {
      const v = inp.speed * 0.6;
      p[0] += mx * v * dt;
      p[2] += mz * v * dt;
      // raise / lower follows the speed setting too (at least 0.6 m/s), so it never looks dead next to a fast walk
      p[1] += inp.up * walkLift(inp.speed) * dt;
      clampHeight();
      break;
    }
    case 'fly': {
      const v = inp.speed * 1.5;
      const cp = Math.cos(pose.pitch * D2R);
      const sp = Math.sin(pose.pitch * D2R);
      p[0] += (fx * cp * inp.f + rx * inp.r) * v * dt;
      p[2] += (fz * cp * inp.f + rz * inp.r) * v * dt;
      p[1] += (sp * inp.f + inp.up) * v * dt;
      clampHeight();
      break;
    }
    case 'drive': {
      // forward / back drives along the heading, right steers the heading
      const v = inp.speed * 1.5;
      const heading = trackAxis(rig, st, pose.yaw) - inp.r * 45 * dt * Math.sign(inp.f || 1);
      st.axis = wrapDeg(heading);
      const [hx, hz] = headingDir(heading);
      p[0] += hx * inp.f * v * dt;
      p[2] += hz * inp.f * v * dt;
      yaw += heading - trackAxis(rig, state, pose.yaw);
      p[1] = ground(p[0], p[2]) + (p[1] - g); // follows the ground at its mount height
      break;
    }
  }
  if (spec.move !== 'arm' && spec.move !== 'drive') yaw = pose.yaw + inp.yaw;
  if (st.rollLock) roll = 0;
  return { pose: { position: p, yaw: wrapDeg(yaw), pitch, roll }, state: st };
}

/** Vertical speed of the walking supports (m/s) for a movement speed. */
export function walkLift(speed: number): number {
  return Math.min(3, Math.max(0.6, speed * 0.15));
}

/**
 * How far up / down (▲ ▼) can still move the head on this support, at height `y` over ground `g`.
 * null: up / down is not a height control here (slider: none; jib / crane: booms the arm;
 * vehicle: fixed mount height).
 */
export function heightRoom(rig: RigType, y: number, g: number): { lo: number; hi: number; above: number; up: boolean; down: boolean } | null {
  const spec = RIG_SPECS[rig];
  if (spec.move === 'rail' || spec.move === 'arm' || spec.move === 'drive') return null;
  const lo = spec.height[0];
  const hi = spec.height[1];
  const above = y - g;
  return { lo, hi, above, up: above < hi - 0.005, down: above > lo + 0.005 };
}

/** Head pose back to the rig's rest: level, roll 0, carriage centred, arm at its default angle. */
export function resetRig(rig: RigType, pose: RigPose, state: RigState, ground: (x: number, z: number) => number): { pose: RigPose; state: RigState } {
  const st = { ...state };
  const p: [number, number, number] = [...pose.position];
  const spec = RIG_SPECS[rig];
  if (spec.move === 'rail' || spec.move === 'track') {
    const [ax, az] = headingDir(trackAxis(rig, st, pose.yaw));
    p[0] -= ax * st.travel - az * st.truck;
    p[2] -= az * st.travel + ax * st.truck;
    st.travel = 0;
    st.truck = 0;
  } else if (spec.move === 'arm') {
    const pivot = cranePivot(p, st, pose.yaw);
    st.boom = 0; // level arm, pivot unchanged
    st.swing = st.swing ?? pose.yaw;
    const d = armDir(st.swing, st.boom);
    p[0] = pivot[0] + d[0] * st.arm;
    p[1] = Math.max(pivot[1] + d[1] * st.arm, ground(p[0], p[2]) + 0.15);
    p[2] = pivot[2] + d[2] * st.arm;
  }
  return { pose: { position: p, yaw: pose.yaw, pitch: 0, roll: 0 }, state: st };
}

/**
 * Pose for "Reset Camera Position": the camera's home (saved or initial) pose, reached only in
 * the ways its support allows, so the camera never leaves its mount:
 *  - tripod: legs stay; the column returns to the home height (within its range), the head to
 *    the home pan / tilt
 *  - slider / dolly: the carriage returns to the track centre (truck 0); head to home pan / tilt
 *  - jib / crane: the arm returns level about the same pivot; head to home pan / tilt
 *  - walking / flying / driving supports: the home position and orientation (kept within the
 *    support's height range above the ground)
 * Roll returns to the home roll, or 0 when the head's roll is locked.
 */
export function homeRig(rig: RigType, pose: RigPose, state: RigState, home: { position: [number, number, number]; rotation: [number, number, number] }, ground: (x: number, z: number) => number): { pose: RigPose; state: RigState } {
  const spec = RIG_SPECS[rig];
  const [hp, hy, hr] = home.rotation;
  const pitch = Math.max(spec.pitch[0], Math.min(spec.pitch[1], hp));
  const roll = state.rollLock || spec.roll === 0 ? 0 : Math.max(-spec.roll, Math.min(spec.roll, hr));
  if (spec.move === 'locked') {
    const g = ground(pose.position[0], pose.position[2]);
    const y = Math.max(g + spec.height[0], Math.min(g + spec.height[1], home.position[1]));
    return { pose: { position: [pose.position[0], y, pose.position[2]], yaw: hy, pitch, roll }, state: { ...state } };
  }
  if (spec.move === 'rail' || spec.move === 'track' || spec.move === 'arm') {
    const r = resetRig(rig, pose, state, ground);
    return { pose: { ...r.pose, yaw: hy, pitch, roll }, state: r.state };
  }
  const p: [number, number, number] = [...home.position];
  const g = ground(p[0], p[2]);
  if (spec.move === 'walk' || spec.move === 'drive') p[1] = Math.max(g + spec.height[0], Math.min(g + spec.height[1], p[1]));
  else p[1] = Math.max(g + spec.height[0], p[1]);
  return { pose: { position: p, yaw: hy, pitch, roll }, state: { ...state } };
}
