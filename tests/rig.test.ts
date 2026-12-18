import { describe, expect, it } from 'vitest';
import { armDir, cranePivot, defaultRigState, resetRig, stepRig, type RigInput, type RigPose } from '@/camera/RigConstraints';

const flat = () => 0;
const pose = (x = 0, y = 1.5, z = 0, yaw = 0, pitch = 0, roll = 0): RigPose => ({ position: [x, y, z], yaw, pitch, roll });
const inp = (p: Partial<RigInput>): RigInput => ({ f: 0, r: 0, up: 0, yaw: 0, pitch: 0, roll: 0, dt: 1 / 60, speed: 4, ...p });
const run = (rig: Parameters<typeof stepRig>[0], p: RigPose, i: Partial<RigInput>, frames = 60) => {
  let st = defaultRigState(rig);
  let q = p;
  for (let n = 0; n < frames; n++) ({ pose: q, state: st } = stepRig(rig, q, st, inp(i), flat));
  return { pose: q, state: st };
};

describe('camera rig constraints', () => {
  it('tripod: position locked, pans / tilts, column changes height only, roll locked', () => {
    const r = run('tripod', pose(2, 1.5, 3), { f: 1, r: 1, yaw: 0.5, pitch: 0.2, roll: 1 });
    expect(r.pose.position[0]).toBe(2);
    expect(r.pose.position[2]).toBe(3);
    expect(r.pose.position[1]).toBe(1.5);
    expect(r.pose.yaw).toBeCloseTo(30, 5);
    expect(r.pose.pitch).toBeCloseTo(12, 5);
    expect(r.pose.roll).toBe(0);
    const up = run('tripod', pose(2, 1.5, 3), { up: 1 }, 600);
    expect(up.pose.position[0]).toBe(2);
    expect(up.pose.position[1]).toBeCloseTo(2.1, 5); // column limit
  });

  it('slider: moves only along its rail, clamped to the rail length', () => {
    // camera looks −Z; a slider's rail runs across the view (X); forward input does nothing
    const fwd = run('slider', pose(), { f: 1 });
    fwd.pose.position.forEach((v, i) => expect(v).toBeCloseTo([0, 1.5, 0][i], 9));
    const side = run('slider', pose(), { r: 1 }, 600);
    expect(side.pose.position[0]).toBeCloseTo(0.6, 5); // half of 1.2 m
    expect(side.pose.position[2]).toBeCloseTo(0, 5);
    expect(side.state.travel).toBeCloseTo(0.6, 5);
  });

  it('dolly: travels along the track, trucks sideways within limits, pedestal up', () => {
    const r = run('dolly', pose(), { f: 1, r: 1, up: 1 }, 600);
    expect(r.state.travel).toBeCloseTo(1.8, 5);
    expect(r.state.truck).toBeCloseTo(1.5, 5);
    expect(r.pose.position[2]).toBeCloseTo(-1.8, 5);
    expect(r.pose.position[0]).toBeCloseTo(1.5, 5);
    expect(r.pose.position[1]).toBeCloseTo(1.9, 5);
  });

  it('crane: camera stays on the arm end around a fixed pivot', () => {
    const p0 = pose(0, 3, 0);
    const st0 = defaultRigState('crane');
    const pivot = cranePivot(p0.position, st0, p0.yaw);
    const r = run('crane', p0, { f: 1, r: 0.5 }, 120);
    const d = Math.hypot(r.pose.position[0] - pivot[0], r.pose.position[1] - pivot[1], r.pose.position[2] - pivot[2]);
    expect(d).toBeCloseTo(st0.arm, 4);
    expect(r.state.boom).toBeGreaterThan(st0.boom);
    const pivotAfter = cranePivot(r.pose.position, r.state, r.pose.yaw);
    pivotAfter.forEach((v, i) => expect(v).toBeCloseTo(pivot[i], 4));
    expect(armDir(0, 0)[2]).toBeCloseTo(-1, 6);
  });

  it('crane: boom never puts the head through the floor', () => {
    const r = run('crane', pose(0, 1.2, 0), { f: -1 }, 600);
    expect(r.pose.position[1]).toBeGreaterThanOrEqual(0.15 - 1e-6);
  });

  it('drone flies in 3D with roll; gimbal holds roll level', () => {
    const d = run('drone', pose(0, 5, 0, 0, 0), { f: 1, up: 1, roll: 0.5 });
    expect(d.pose.position[2]).toBeLessThan(-1);
    expect(d.pose.position[1]).toBeGreaterThan(5);
    expect(d.pose.roll).toBeCloseTo(30, 4);
    const g = run('gimbal', pose(), { f: 1, roll: 1, pitch: 5 });
    expect(g.pose.roll).toBe(0);
    expect(g.pose.pitch).toBe(40); // tilt-up limit
    expect(g.pose.position[1]).toBe(1.5); // walking keeps height
  });

  it('a pose placed outside the limits does not jump', () => {
    const r = run('tripod', pose(0, 3, 0), { yaw: 1 });
    expect(r.pose.position[1]).toBe(3);
  });

  it('reset levels the head and centres the carriage', () => {
    const moved = run('dolly', pose(0, 1.5, 0, 0, -10, 0), { f: 1, r: 1 }, 60);
    const r = resetRig('dolly', moved.pose, moved.state, flat);
    expect(r.state.travel).toBe(0);
    expect(r.state.truck).toBe(0);
    expect(r.pose.position[0]).toBeCloseTo(0, 5);
    expect(r.pose.position[2]).toBeCloseTo(0, 5);
    expect(r.pose.pitch).toBe(0);
  });
});

describe('crane setup', () => {
  it('first use puts the pivot at the column height, never under the floor', async () => {
    const { settleArm, cranePivot: piv, defaultRigState: def } = await import('@/camera/RigConstraints');
    const st = settleArm('crane', def('crane'), 1.5, 0, 30);
    const p = piv([0, 1.5, 0], st, 30);
    expect(p[1]).toBeCloseTo(2.2, 5);
    expect(st.swing).toBe(30);
  });
});
