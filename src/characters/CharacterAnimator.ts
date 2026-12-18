import { JOINTS, type JointName } from './CharacterLibrary';

/**
 * Procedural animation clips for the articulated mannequin, plus a small state machine that
 * cross-fades between clips. Pure maths — no engine dependency — so it is unit-testable.
 *
 * Conventions (character faces +Z, left side is +X):
 *  - hip/shoulder X rotation < 0 swings the limb forward
 *  - knee X rotation > 0 bends the shin backward, elbow X < 0 bends the forearm forward
 *  - left arm abduction is +Z, right arm abduction is −Z
 */

export type V3 = [number, number, number];

export interface Pose {
  joints: Record<JointName, V3>;
  /** Hip offset from rest (metres, unscaled for a 1.78 m figure). */
  hipsOffset: V3;
  /** Extra yaw of the whole figure (degrees). */
  rootYaw: number;
  /** Forward root-motion speed (m/s) of the clip, for locomotion. */
  speed: number;
  /** Mouth openness 0..1 (talking). */
  mouth: number;
}

export function restPose(): Pose {
  const joints = {} as Record<JointName, V3>;
  for (const j of JOINTS) joints[j] = [0, 0, 0];
  joints.shoulderL = [0, 0, 6];
  joints.shoulderR = [0, 0, -6];
  joints.elbowL = [-6, 0, 0];
  joints.elbowR = [-6, 0, 0];
  return { joints, hipsOffset: [0, 0, 0], rootYaw: 0, speed: 0, mouth: 0 };
}

const S = Math.sin;
const C = Math.cos;
const TAU = Math.PI * 2;

function locomotion(t: number, freq: number, amp: number, knee: number, arm: number, elbow: number, lean: number, bounce: number, speed: number): Pose {
  const p = restPose();
  const ph = t * freq * TAU;
  const j = p.joints;
  j.hipL = [-amp * S(ph), 0, 0];
  j.hipR = [amp * S(ph), 0, 0];
  // knee bends during swing (when the leg moves forward)
  j.kneeL = [knee * Math.max(0, S(ph - 1.2)) + 5, 0, 0];
  j.kneeR = [knee * Math.max(0, S(ph + Math.PI - 1.2)) + 5, 0, 0];
  j.ankleL = [-amp * 0.35 * S(ph + 0.6), 0, 0];
  j.ankleR = [amp * 0.35 * S(ph + 0.6), 0, 0];
  j.shoulderL = [arm * S(ph), 0, 7];
  j.shoulderR = [-arm * S(ph), 0, -7];
  j.elbowL = [-elbow - (elbow * 0.3) * S(ph), 0, 0];
  j.elbowR = [-elbow + (elbow * 0.3) * S(ph), 0, 0];
  j.spine = [lean, 4 * S(ph), 0];
  j.chest = [lean * 0.4, -8 * S(ph) * (amp / 30), 0];
  j.hips = [0, 6 * S(ph) * (amp / 30), 2 * C(ph * 2)];
  j.head = [-lean * 0.8, 0, 0];
  p.hipsOffset = [0, -Math.abs(C(ph)) * bounce + bounce * 0.5 - bounce * 0.6, 0];
  p.speed = speed;
  return p;
}

export type ClipFn = (t: number) => Pose;

export const CLIPS: Record<string, ClipFn> = {
  stand: () => restPose(),
  custom: () => restPose(),
  idle: (t) => {
    const p = restPose();
    const b = S(t * 1.6);
    p.joints.chest = [b * 1.2, 0, 0];
    p.joints.spine = [0, S(t * 0.3) * 2, S(t * 0.4) * 1];
    p.joints.head = [S(t * 0.5) * 2, S(t * 0.27) * 6, 0];
    p.joints.shoulderL = [S(t * 0.9) * 2, 0, 6 + b];
    p.joints.shoulderR = [-S(t * 0.9) * 2, 0, -6 - b];
    p.joints.hips = [0, 0, S(t * 0.4) * 1.5];
    p.joints.hipL = [0, 0, -S(t * 0.4) * 1.5];
    p.joints.hipR = [0, 0, -S(t * 0.4) * 1.5];
    return p;
  },
  walk: (t) => locomotion(t, 0.9, 26, 45, 22, 14, 3, 0.03, 1.4),
  run: (t) => locomotion(t, 1.35, 42, 90, 45, 80, 9, 0.06, 3.6),
  sprint: (t) => locomotion(t, 1.7, 55, 110, 65, 90, 16, 0.08, 6.5),
  sit: (t) => {
    const p = restPose();
    const j = p.joints;
    j.hipL = [-88, 0, -4];
    j.hipR = [-88, 0, 4];
    j.kneeL = [88, 0, 0];
    j.kneeR = [88, 0, 0];
    j.spine = [-4, 0, 0];
    j.shoulderL = [-28, 0, 10];
    j.shoulderR = [-28, 0, -10];
    j.elbowL = [-38, 0, 0];
    j.elbowR = [-38, 0, 0];
    j.chest = [S(t * 1.6) * 1, 0, 0];
    j.head = [3, S(t * 0.3) * 6, 0];
    p.hipsOffset = [0, -0.5, -0.02];
    return p;
  },
  kneel: (t) => {
    const p = restPose();
    const j = p.joints;
    j.hipL = [-85, 0, 0];
    j.kneeL = [88, 0, 0];
    j.hipR = [8, 0, 0];
    j.kneeR = [95, 0, 0];
    j.ankleR = [-40, 0, 0];
    j.spine = [6, 0, 0];
    j.shoulderL = [-30, 0, 8];
    j.elbowL = [-30, 0, 0];
    j.shoulderR = [-5, 0, -8];
    j.chest = [S(t * 1.6), 0, 0];
    p.hipsOffset = [0, -0.47, -0.08];
    return p;
  },
  lie: (t) => {
    const p = restPose();
    p.joints.hips = [-90, 0, 0];
    p.joints.chest = [S(t * 1.2) * 1.5, 0, 0];
    p.joints.shoulderL = [0, 0, 12];
    p.joints.shoulderR = [0, 0, -12];
    p.joints.head = [-6, S(t * 0.2) * 10, 0];
    p.hipsOffset = [0, -0.86, 0.1];
    return p;
  },
  jump: (t) => {
    const p = restPose();
    const cycle = (t % 1.6) / 1.6;
    const j = p.joints;
    if (cycle < 0.25) {
      // crouch
      const k = Math.sin((cycle / 0.25) * Math.PI * 0.5);
      j.hipL = j.hipR = [-50 * k, 0, 0];
      j.kneeL = j.kneeR = [90 * k, 0, 0];
      j.ankleL = j.ankleR = [-40 * k, 0, 0];
      j.spine = [20 * k, 0, 0];
      j.shoulderL = [40 * k, 0, 10];
      j.shoulderR = [40 * k, 0, -10];
      p.hipsOffset = [0, -0.25 * k, 0];
    } else if (cycle < 0.75) {
      const a = (cycle - 0.25) / 0.5;
      const h = 4 * a * (1 - a) * 0.55;
      j.shoulderL = [-150 + a * 40, 0, 15];
      j.shoulderR = [-150 + a * 40, 0, -15];
      j.kneeL = j.kneeR = [25 + 30 * a, 0, 0];
      j.hipL = j.hipR = [-20 * a, 0, 0];
      p.hipsOffset = [0, h, 0];
    } else {
      const k = Math.sin(((1 - cycle) / 0.25) * Math.PI);
      j.hipL = j.hipR = [-40 * k, 0, 0];
      j.kneeL = j.kneeR = [70 * k, 0, 0];
      j.ankleL = j.ankleR = [-30 * k, 0, 0];
      j.spine = [15 * k, 0, 0];
      p.hipsOffset = [0, -0.18 * k, 0];
    }
    return p;
  },
  turn: (t) => {
    const p = locomotion(t, 1.1, 10, 25, 6, 10, 0, 0.01, 0);
    p.rootYaw = 90 * S(t * 0.8);
    p.joints.head = [0, 20 * C(t * 0.8), 0];
    return p;
  },
  look: (t) => {
    const p = CLIPS.idle(t);
    p.joints.head = [S(t * 0.7) * 8 - 3, S(t * 0.55) * 65, 0];
    p.joints.neck = [0, S(t * 0.55) * 12, 0];
    p.joints.chest = [0, S(t * 0.55 - 0.3) * 18, 0];
    return p;
  },
  talk: (t) => {
    const p = CLIPS.idle(t);
    const g = S(t * 2.3);
    p.joints.shoulderR = [-25 + g * 10, 0, -14];
    p.joints.elbowR = [-70 - g * 20, 25, 0];
    p.joints.wristR = [0, 0, -20 + g * 15];
    p.joints.shoulderL = [-15 + S(t * 1.7) * 8, 0, 12];
    p.joints.elbowL = [-50 + S(t * 1.7) * 15, -20, 0];
    p.joints.head = [S(t * 3.1) * 5, S(t * 0.9) * 12, S(t * 1.3) * 3];
    p.mouth = Math.max(0, S(t * 11) * 0.6 + S(t * 7.3) * 0.4);
    return p;
  },
  point: (t) => {
    const p = CLIPS.idle(t);
    p.joints.shoulderR = [-85, 8, -6];
    p.joints.elbowR = [-6, 0, 0];
    p.joints.head = [0, -10, 0];
    p.joints.chest = [0, -10, 0];
    return p;
  },
  wave: (t) => {
    const p = CLIPS.idle(t);
    p.joints.shoulderR = [-15, 0, -150];
    p.joints.elbowR = [0, 0, -15 + S(t * 9) * 28];
    p.joints.wristR = [0, 0, S(t * 9 + 0.6) * 12];
    p.joints.head = [0, -8, -6];
    return p;
  },
  fight: (t) => {
    const p = restPose();
    const j = p.joints;
    const bob = S(t * 4);
    j.hipL = [-18, 0, 6];
    j.hipR = [14, 0, -6];
    j.kneeL = [22, 0, 0];
    j.kneeR = [20, 0, 0];
    j.spine = [10, -20, 0];
    j.head = [-8, 18, 0];
    const cyc = t % 1.4;
    const punchL = cyc < 0.25 ? Math.sin((cyc / 0.25) * Math.PI) : 0;
    const punchR = cyc > 0.7 && cyc < 0.95 ? Math.sin(((cyc - 0.7) / 0.25) * Math.PI) : 0;
    j.shoulderL = [-70 - punchL * 20, 0, 12];
    j.elbowL = [-110 + punchL * 105, 0, 0];
    j.shoulderR = [-60 - punchR * 30, 0, -12];
    j.elbowR = [-120 + punchR * 115, 0, 0];
    j.chest = [0, -15 + punchR * 30 - punchL * 15, 0];
    p.hipsOffset = [0, -0.08 + bob * 0.015, 0];
    return p;
  },
  dance: (t) => {
    const p = restPose();
    const j = p.joints;
    const b = S(t * 2 * Math.PI * 1.0);
    const h = S(t * Math.PI * 1.0);
    j.hips = [0, h * 20, b * 6];
    j.spine = [0, -h * 10, -b * 6];
    j.chest = [0, -h * 10, -b * 4];
    j.shoulderL = [-20 + h * 40, 0, 40 + b * 60];
    j.shoulderR = [-20 - h * 40, 0, -40 + b * 60];
    j.elbowL = [-60 - b * 30, 0, 0];
    j.elbowR = [-60 + b * 30, 0, 0];
    j.kneeL = [15 + Math.max(0, b) * 35, 0, 0];
    j.kneeR = [15 + Math.max(0, -b) * 35, 0, 0];
    j.hipL = [-Math.max(0, b) * 25, 0, 0];
    j.hipR = [-Math.max(0, -b) * 25, 0, 0];
    j.head = [b * 8, h * 15, 0];
    p.hipsOffset = [0, -0.05 - Math.abs(b) * 0.04, 0];
    return p;
  },
  phone: (t) => {
    const p = CLIPS.idle(t);
    p.joints.shoulderR = [-30, 0, -55];
    p.joints.elbowR = [-140, 0, 0];
    p.joints.wristR = [0, 0, -20];
    p.joints.head = [4, 15 + S(t * 0.4) * 10, 10];
    p.mouth = Math.max(0, S(t * 9) * 0.5) * (S(t * 0.7) > 0 ? 1 : 0);
    return p;
  }
};

function lerp(a: number, b: number, k: number) {
  return a + (b - a) * k;
}

export function blendPoses(a: Pose, b: Pose, k: number): Pose {
  const out = restPose();
  for (const j of JOINTS) {
    const pa = a.joints[j];
    const pb = b.joints[j];
    out.joints[j] = [lerp(pa[0], pb[0], k), lerp(pa[1], pb[1], k), lerp(pa[2], pb[2], k)];
  }
  out.hipsOffset = [lerp(a.hipsOffset[0], b.hipsOffset[0], k), lerp(a.hipsOffset[1], b.hipsOffset[1], k), lerp(a.hipsOffset[2], b.hipsOffset[2], k)];
  out.rootYaw = lerp(a.rootYaw, b.rootYaw, k);
  out.speed = lerp(a.speed, b.speed, k);
  out.mouth = lerp(a.mouth, b.mouth, k);
  return out;
}

export function evaluateClip(clip: string, t: number): Pose {
  return (CLIPS[clip] ?? CLIPS.idle)(t);
}

/** Locomotion speeds (m/s) of the walk and run cycles; a cycle advances with distance travelled. */
export const WALK_SPEED = 1.4;
export const RUN_SPEED = 3.6;

/**
 * Speed-driven locomotion (character drive / gait track): idle → walk → run blended by speed,
 * with the walk and run cycles phased by the distance travelled so feet keep pace with the
 * ground at any speed, and stand still when the character stops.
 */
export function gaitPose(speed: number, distance: number, idleT: number): Pose {
  const sm = (x: number) => {
    const k = Math.max(0, Math.min(1, x));
    return k * k * (3 - 2 * k);
  };
  const walk = evaluateClip('walk', distance / WALK_SPEED);
  if (speed <= WALK_SPEED) {
    const k = sm(speed / 0.9);
    return k >= 1 ? walk : blendPoses(evaluateClip('idle', idleT), walk, k);
  }
  return blendPoses(walk, evaluateClip('run', distance / RUN_SPEED), sm((speed - WALK_SPEED) / (RUN_SPEED - WALK_SPEED)));
}

/**
 * Animation state machine: tracks the current clip and cross-fades from the previous one
 * when the clip changes (smoothstep blend over `blendTime` seconds of wall time).
 */
export class AnimationStateMachine {
  current: string;
  previous: string | null = null;
  private blendStart = 0;
  blendTime = 0.35;

  constructor(clip: string) {
    this.current = clip;
  }

  setClip(clip: string, now: number) {
    if (clip === this.current) return;
    this.previous = this.current;
    this.current = clip;
    this.blendStart = now;
  }

  evaluate(t: number, now: number): Pose {
    const target = evaluateClip(this.current, t);
    if (!this.previous) return target;
    const k = Math.min(1, (now - this.blendStart) / this.blendTime);
    if (k >= 1) {
      this.previous = null;
      return target;
    }
    const s = k * k * (3 - 2 * k);
    return blendPoses(evaluateClip(this.previous, t), target, s);
  }
}
