import { describe, expect, it } from 'vitest';
import { CTRL, newCharacterState, stepCharacter, type CharacterState, type CtrlBox } from '@/engine/CharacterController';
import { WALK_SPEED } from '@/characters/CharacterAnimator';

const flat = (_x: number, _z: number) => 0;
const run = (s: CharacterState, intent: { dx: number; dz: number; run?: boolean; slow?: boolean }, seconds: number, boxes: CtrlBox[] = [], ground = flat) => {
  for (let t = 0; t < seconds; t += 1 / 60) s = stepCharacter(s, { run: false, slow: false, ...intent }, 1 / 60, ground, boxes);
  return s;
};

describe('character controller', () => {
  it('walks at walking speed, faces the travel direction and counts distance', () => {
    const s = run(newCharacterState(0, 0, 0, 0), { dx: 1, dz: 0 }, 3);
    expect(s.speed).toBeCloseTo(WALK_SPEED, 1);
    expect(s.yaw).toBeCloseTo(90, 0);
    expect(s.x).toBeGreaterThan(3.5);
    expect(s.dist).toBeCloseTo(s.x, 3);
  });

  it('stops at a wall and slides along it', () => {
    const wall: CtrlBox = { min: [2, 0, -10], max: [2.2, 3, 10] };
    const s = run(newCharacterState(0, 0, 0, 0), { dx: 1, dz: 1 }, 4, [wall]);
    expect(s.x).toBeLessThanOrEqual(2 - CTRL.radius + 1e-6);
    expect(s.z).toBeGreaterThan(2.5); // kept moving along the wall
  });

  it('steps onto a low box but not a tall one', () => {
    const kerb: CtrlBox = { min: [1, 0, -1], max: [3, 0.2, 1] };
    const s = run(newCharacterState(0, 0, 0, 0), { dx: 1, dz: 0 }, 1.2, [kerb]);
    expect(s.y).toBeCloseTo(0.2, 3);
    const tall: CtrlBox = { min: [1, 0, -1], max: [3, 0.6, 1] };
    const t = run(newCharacterState(0, 0, 0, 0), { dx: 1, dz: 0 }, 2, [tall]);
    expect(t.y).toBe(0);
    expect(t.x).toBeLessThanOrEqual(1 - CTRL.radius + 1e-6);
  });

  it('follows terrain and falls off an edge with gravity', () => {
    const slope = (x: number) => x * 0.1;
    const s = run(newCharacterState(0, 0, 0, 0), { dx: 1, dz: 0 }, 2, [], slope);
    expect(s.y).toBeCloseTo(s.x * 0.1, 3);
    const ledge: CtrlBox = { min: [-1, 0, -1], max: [1, 0.3, 1] };
    let f = newCharacterState(0, 0.3, 0, 0);
    f = run(f, { dx: 1, dz: 0 }, 1.0, [ledge]);
    expect(f.x).toBeGreaterThan(1);
    expect(f.y).toBeLessThan(0.3);
    f = run(f, { dx: 0, dz: 0 }, 1, [ledge]);
    expect(f.y).toBe(0);
  });
});
