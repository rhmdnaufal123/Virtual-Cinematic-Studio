import { Quat, Vec3 } from 'playcanvas';

/** Untwisted frame whose −Z points along `dir` (yaw about world Y, then pitch). */
function untwisted(dir: Vec3): Quat {
  const len = dir.length();
  const yaw = (Math.atan2(-dir.x, -dir.z) * 180) / Math.PI;
  const pitch = (Math.asin(Math.max(-1, Math.min(1, dir.y / len))) * 180) / Math.PI;
  return new Quat().setFromEulerAngles(pitch, yaw, 0);
}

/** Twist (degrees, about the beam) of rotation `q` relative to the untwisted frame of its own beam. */
export function beamTwist(q: Quat): number {
  const f = q.transformVector(new Vec3(0, 0, -1), new Vec3());
  if (Math.hypot(f.x, f.z) < 1e-4) return 0; // straight up / down: no reference
  const base = untwisted(f);
  const u = q.transformVector(Vec3.UP, new Vec3());
  const r0 = base.transformVector(Vec3.RIGHT, new Vec3());
  const u0 = base.transformVector(Vec3.UP, new Vec3());
  const t = (Math.atan2(-u.dot(r0), u.dot(u0)) * 180) / Math.PI;
  return Math.abs(t) < 0.01 ? 0 : t;
}

/**
 * World rotation that points an object's −Z (a light's beam, a camera's view) from `from` at `to`.
 *
 * The roll about the beam is carried over from `current` (the object's present world rotation),
 * measured about its own beam. Keeping the stored Euler Z instead was wrong: PlayCanvas Euler
 * angles apply Z last, about the world axis, so a rotation stored in an equivalent form such as
 * [x, y, 180] turned the freshly aimed beam half way round — the light pointed away from its target.
 */
export function aimWorldRotation(from: Vec3, to: Vec3, current?: Quat | null): Quat | null {
  const dir = to.clone().sub(from);
  if (dir.length() < 0.05) return null;
  const base = untwisted(dir);
  const twist = current ? beamTwist(current) : 0;
  return twist ? base.mul(new Quat().setFromEulerAngles(0, 0, twist)) : base;
}

const wrap180 = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;

/**
 * The same rotation in the readable Euler form (pitch within ±90°): PlayCanvas Euler angles
 * (x, y, z) and (x + 180, 180 − y, z + 180) are one rotation, and getEulerAngles often returns the
 * second, which shows in the Inspector as a light rolled 180°.
 */
export function tidyEuler(e: [number, number, number]): [number, number, number] {
  let [x, y, z] = e.map(wrap180) as [number, number, number];
  if (Math.abs(x) > 90) [x, y, z] = [wrap180(x + 180), wrap180(180 - y), wrap180(z + 180)];
  return [x, y, Math.abs(z) < 0.005 ? 0 : z];
}
