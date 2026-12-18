import { RUN_SPEED, WALK_SPEED } from '@/characters/CharacterAnimator';

/**
 * Kinematic character controller used by "Drive character": an upright capsule that walks on
 * the terrain, slides along walls and objects, steps up onto low obstacles, falls with gravity
 * and turns towards where it moves. Pure and renderer-independent, so it is unit-tested.
 */

export interface CharacterState {
  x: number;
  y: number;
  z: number;
  /** degrees around Y; 0 = facing +Z */
  yaw: number;
  vx: number;
  vz: number;
  vy: number;
  /** horizontal speed actually achieved last step (m/s), after collisions */
  speed: number;
  /** distance walked (m), phases the walk / run cycles */
  dist: number;
}

export interface CtrlBox {
  min: ArrayLike<number>;
  max: ArrayLike<number>;
}

export interface CtrlIntent {
  /** desired direction in world XZ, length 0–1 (stick deflection) */
  dx: number;
  dz: number;
  run: boolean;
  slow: boolean;
}

export const CTRL = { radius: 0.3, stepHeight: 0.35, gravity: 9.81, accel: 8, turnRate: 540, slowSpeed: 0.7 };

export function newCharacterState(x: number, y: number, z: number, yaw: number): CharacterState {
  return { x, y, z, yaw, vx: 0, vz: 0, vy: 0, speed: 0, dist: 0 };
}

export function stepCharacter(s: CharacterState, intent: CtrlIntent, dt: number, ground: (x: number, z: number) => number, boxes: readonly CtrlBox[], height = 1.75): CharacterState {
  const r = CTRL.radius;
  const len = Math.min(1, Math.hypot(intent.dx, intent.dz));
  const top = intent.run ? RUN_SPEED : intent.slow ? CTRL.slowSpeed : WALK_SPEED;
  const tx = len > 0.001 ? (intent.dx / Math.hypot(intent.dx, intent.dz)) * len * top : 0;
  const tz = len > 0.001 ? (intent.dz / Math.hypot(intent.dx, intent.dz)) * len * top : 0;
  const k = Math.min(1, dt * CTRL.accel);
  const vx = s.vx + (tx - s.vx) * k;
  const vz = s.vz + (tz - s.vz) * k;
  let x = s.x + vx * dt;
  let z = s.z + vz * dt;
  let y = s.y;

  // walls and objects: push the capsule's circle out of every box it overlaps between ankle and head
  for (let pass = 0; pass < 2; pass++) {
    for (const b of boxes) {
      if (b.max[1] <= y + CTRL.stepHeight || b.min[1] >= y + height) continue;
      const cx = Math.max(b.min[0], Math.min(x, b.max[0]));
      const cz = Math.max(b.min[2], Math.min(z, b.max[2]));
      const ddx = x - cx;
      const ddz = z - cz;
      const d2 = ddx * ddx + ddz * ddz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-10) {
        const d = Math.sqrt(d2);
        x += (ddx / d) * (r - d);
        z += (ddz / d) * (r - d);
      } else {
        // centre inside the box: leave by the nearest side
        const pens = [x - b.min[0], b.max[0] - x, z - b.min[2], b.max[2] - z];
        const i = pens.indexOf(Math.min(...pens));
        if (i === 0) x = b.min[0] - r;
        else if (i === 1) x = b.max[0] + r;
        else if (i === 2) z = b.min[2] - r;
        else z = b.max[2] + r;
      }
    }
  }

  // ground: terrain, or the top of a low box underfoot (steps, kerbs, platforms)
  let g = ground(x, z);
  for (const b of boxes) {
    if (b.max[1] > y + CTRL.stepHeight || b.max[1] <= g) continue;
    if (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2]) g = b.max[1];
  }
  let vy = s.vy;
  if (y > g + 0.02) {
    vy -= CTRL.gravity * dt;
    y += vy * dt;
    if (y <= g) {
      y = g;
      vy = 0;
    }
  } else {
    y = g;
    vy = 0;
  }

  // collision push-outs can jump a few centimetres; the gait only counts walking pace
  const moved = Math.min(Math.hypot(x - s.x, z - s.z), Math.max(top, CTRL.slowSpeed) * 1.1 * dt);
  // face the direction of travel
  let yaw = s.yaw;
  if (len > 0.05) {
    const want = (Math.atan2(tx, tz) * 180) / Math.PI;
    let d = (((want - yaw) % 360) + 540) % 360 - 180;
    const maxTurn = CTRL.turnRate * dt;
    d = Math.max(-maxTurn, Math.min(maxTurn, d));
    yaw = (((yaw + d) % 360) + 360) % 360;
    if (yaw > 180) yaw -= 360;
  }
  // velocity follows what collisions allowed, so the character doesn't "push" into walls
  let ax = dt > 0 ? (x - s.x) / dt : 0;
  let az = dt > 0 ? (z - s.z) / dt : 0;
  const al = Math.hypot(ax, az);
  const cap = Math.max(top, Math.hypot(vx, vz));
  if (al > cap && al > 0) {
    ax *= cap / al;
    az *= cap / al;
  }
  return { x, y, z, yaw, vx: ax, vz: az, vy, speed: dt > 0 ? moved / dt : 0, dist: s.dist + moved };
}
