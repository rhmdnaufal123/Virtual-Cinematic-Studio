import { describe, expect, it } from 'vitest';
import { Quat, Vec3 } from 'playcanvas';
import { closestEuler, thinKeys } from '@/engine/Physics';
import type { Keyframe } from '@/project/types';

const sameRotation = (a: Vec3, b: Vec3) => {
  const qa = new Quat().setFromEulerAngles(a.x, a.y, a.z);
  const qb = new Quat().setFromEulerAngles(b.x, b.y, b.z);
  return Math.abs(qa.x * qb.x + qa.y * qb.y + qa.z * qb.z + qa.w * qb.w) > 0.99999;
};

describe('physics bake helpers', () => {
  it('closestEuler keeps the rotation and picks the form nearest the previous key', () => {
    const prev = new Vec3(0, 89, 0);
    const flipped = new Vec3(180, 89.5, 180); // what getEulerAngles can return just past 90° yaw
    const out = closestEuler(flipped.clone(), prev);
    expect(sameRotation(out, flipped)).toBe(true);
    expect(Math.abs(out.x) + Math.abs(out.z)).toBeLessThan(1e-6);
    expect(out.y).toBeCloseTo(90.5, 6);
    // whole turns unwrap
    const spun = closestEuler(new Vec3(0, 0, -170), new Vec3(0, 0, 175));
    expect(spun.z).toBeCloseTo(190, 6);
  });

  it('thinKeys drops keys a linear interpolation reproduces and keeps the rest', () => {
    const keys: Keyframe[] = [];
    for (let f = 0; f <= 20; f++) keys.push({ frame: f, value: [f * 0.1, f < 10 ? 1 : 1 + (f - 10) * 0.5, 0, 0, 0, 0, 1, 1, 1], interp: 'linear' });
    const out = thinKeys(keys);
    expect(out[0].frame).toBe(0);
    expect(out.at(-1)!.frame).toBe(20);
    expect(out.length).toBeLessThan(6);
    expect(out.some((k) => k.frame === 10)).toBe(true); // the corner is kept
  });
});
