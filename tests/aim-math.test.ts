import { describe, expect, it } from 'vitest';
import { Quat, Vec3 } from 'playcanvas';
import { aimWorldRotation, tidyEuler } from '../src/lighting/aimMath';

const fwd = (q: Quat) => q.transformVector(new Vec3(0, 0, -1), new Vec3());
const qOf = (e: [number, number, number]) => new Quat().setFromEulerAngles(e[0], e[1], e[2]);

describe('light aim', () => {
  const from = new Vec3(3, 2.5, -1);
  const targets = [new Vec3(-4, 1.2, 2), new Vec3(3, 0, -1.2), new Vec3(0, 6, 0), new Vec3(8, 2.5, -9)];
  // stored rotations as the gizmo / older saves leave them, including the 180° roll forms
  const stored: Array<[number, number, number]> = [[0, 0, 0], [150, 40, 180], [-160, -60, 180], [20, 200, 90], [10, 10, -180], [-45, 30, 25]];
  for (const e of stored)
    it(`points −Z at the target from a stored rotation ${JSON.stringify(e)}`, () => {
      for (const t of targets) {
        const q = aimWorldRotation(from, t, qOf(e))!;
        const want = t.clone().sub(from).normalize();
        expect(fwd(q).dot(want)).toBeGreaterThan(0.9999);
        // the readable form is the same rotation
        const ang = q.getEulerAngles();
        const tidy = tidyEuler([ang.x, ang.y, ang.z]);
        expect(Math.abs(tidy[0])).toBeLessThanOrEqual(90.0001);
        expect(fwd(new Quat().setFromEulerAngles(tidy[0], tidy[1], tidy[2])).dot(want)).toBeGreaterThan(0.9999);
      }
    });
  it('keeps the twist about the beam (a rolled panel stays rolled)', () => {
    const t = new Vec3(-4, 1.2, 2);
    const base = aimWorldRotation(from, t, null)!;
    const rolled = base.clone().mul(new Quat().setFromEulerAngles(0, 0, 30));
    // the rolled light currently points somewhere else; re-aiming keeps its 30° roll
    const cur = aimWorldRotation(from, new Vec3(9, 4, 9), null)!.mul(new Quat().setFromEulerAngles(0, 0, 30));
    const q = aimWorldRotation(from, t, cur)!;
    expect(fwd(q).dot(t.clone().sub(from).normalize())).toBeGreaterThan(0.9999);
    expect(q.dot(rolled)).toBeGreaterThan(0.9999);
  });
  for (const e of [[0, 0, 0], [-30, 120, 0], [150, 40, 180], [-160, -60, 180]] as Array<[number, number, number]>)
    it(`a light without roll (${JSON.stringify(e)}) is stored with roll 0 after aiming`, () => {
      const q = aimWorldRotation(from, new Vec3(-4, 1.2, 2), qOf(e))!;
      const a = q.getEulerAngles();
      expect(Math.abs(tidyEuler([a.x, a.y, a.z])[2])).toBeLessThan(0.01);
    });
});
