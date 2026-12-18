import { describe, expect, it } from 'vitest';
import { newScene } from '@/project/defaults';
import { newLight, newProp } from '@/project/Builders';
import { buildPrefab, instantiatePrefab } from '@/app/prefabs';
import type { SceneDoc, SceneObject } from '@/project/types';

function sceneWith(objs: SceneObject[]): SceneDoc {
  const s = newScene('Test');
  s.objects = {};
  s.order = [];
  for (const o of objs) {
    s.objects[o.id] = o;
    s.order.push(o.id);
  }
  return s;
}

describe('prefabs', () => {
  it('stores roots relative to their centre, keeps children local and remaps references', () => {
    const desk = newProp('desk', [4, 0, 2]);
    const lamp = newProp('table-lamp', [0.3, 0.76, 0]);
    lamp.parentId = desk.id;
    const chair = newProp('chair', [4, 0, 3]);
    const key = newLight('aputure-ls600d', [6, 2, 2.5], [4, 1, 2.5]);
    (key.data as { lookAtId?: string | null }).lookAtId = desk.id;
    const other = newProp('sofa', [20, 0, 20]);
    const scene = sceneWith([desk, lamp, chair, key, other]);

    const p = buildPrefab(scene, [desk.id, chair.id, key.id, lamp.id], 'Desk set')!;
    expect(p.rootIds).toHaveLength(3); // lamp is a child of desk, not a root
    expect(p.objects).toHaveLength(4);
    const ids = new Set(p.objects.map((o) => o.id));
    expect([desk.id, chair.id, key.id, lamp.id].some((id) => ids.has(id))).toBe(false);
    const pDesk = p.objects.find((o) => o.name === desk.name)!;
    const pLamp = p.objects.find((o) => o.name === lamp.name)!;
    const pKey = p.objects.find((o) => o.name === key.name)!;
    // centre of roots: x = (4+4+6)/3, z = (2+3+2.5)/3, floor = min y = 0
    expect(pDesk.transform.position[0]).toBeCloseTo(4 - 14 / 3, 3);
    expect(pDesk.transform.position[2]).toBeCloseTo(2 - 2.5, 3);
    expect(pKey.transform.position[1]).toBeCloseTo(2, 6);
    expect(pLamp.parentId).toBe(pDesk.id);
    expect(pLamp.transform.position).toEqual([0.3, 0.76, 0]);
    if ('lookAtId' in pKey.data) expect(pKey.data.lookAtId).toBe(pDesk.id);

    // instance: group at the point, fresh ids, roots parented to the group, refs remapped again
    const inst = instantiatePrefab(p, [10, 0, -5], scene);
    const group = inst[0];
    expect(group.kind).toBe('group');
    expect(group.name).toBe('Desk set');
    expect(group.transform.position).toEqual([10, 0, -5]);
    const iDesk = inst.find((o) => o.name === desk.name + ' 2' || o.name.startsWith(desk.name))!;
    expect(iDesk.parentId).toBe(group.id);
    expect(inst.find((o) => o.parentId === iDesk.id)).toBeTruthy();
    const iKey = inst.find((o) => o.kind === 'light')!;
    if ('lookAtId' in iKey.data) expect(iKey.data.lookAtId).toBe(iDesk.id);
    expect(new Set(inst.map((o) => o.id)).size).toBe(inst.length);
    expect(inst.some((o) => scene.objects[o.id])).toBe(false);
  });
});
