import type { Draft } from 'immer';
import { useEditor } from './store';
import { engine } from './engineRef';
import type { Prefab, ProjectDoc, SceneDoc, SceneObject, Vec3T } from '@/project/types';
import { createId, makeObject, transform, uniqueName } from '@/project/defaults';

/** Fields that point at other objects; remapped inside a prefab, cleared when they leave it. */
const REF_FIELDS = ['lookAtId', 'targetId', 'followId', 'attachToId', 'aimTargetId'] as const;

function remapRefs(o: SceneObject, map: Map<string, string>) {
  const d = o.data as unknown as Record<string, unknown>;
  for (const f of REF_FIELDS) {
    const v = d[f];
    if (typeof v === 'string') d[f] = map.get(v) ?? null;
  }
}

function descendants(scene: SceneDoc, ids: string[]): string[] {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const o of Object.values(scene.objects)) {
      if (o.parentId && out.has(o.parentId) && !out.has(o.id)) {
        out.add(o.id);
        grew = true;
      }
    }
  }
  return scene.order.filter((id) => out.has(id));
}

/**
 * Builds a prefab from objects of a scene: the given objects (minus any whose ancestor is also
 * given) become roots, positioned relative to their centre at the lowest root's height; their
 * descendants come along with local transforms. Pure (no store access) so it can be tested.
 */
export function buildPrefab(scene: SceneDoc, ids: string[], name: string): Prefab | null {
  const given = new Set(ids.filter((id) => scene.objects[id]));
  const hasGivenAncestor = (id: string) => {
    let p = scene.objects[id]?.parentId;
    while (p) {
      if (given.has(p)) return true;
      p = scene.objects[p]?.parentId ?? null;
    }
    return false;
  };
  const roots = [...given].filter((id) => !hasGivenAncestor(id));
  if (!roots.length) return null;
  const all = descendants(scene, roots);
  const map = new Map(all.map((id) => [id, createId(scene.objects[id].kind)]));
  const rp = roots.map((id) => scene.objects[id].transform.position);
  const pivot: Vec3T = [rp.reduce((a, p) => a + p[0], 0) / rp.length, Math.min(...rp.map((p) => p[1])), rp.reduce((a, p) => a + p[2], 0) / rp.length];
  const objects = all.map((id) => {
    const o = structuredClone(scene.objects[id]) as SceneObject;
    o.id = map.get(id)!;
    o.locked = false;
    if (roots.includes(id)) {
      o.parentId = null;
      const p = o.transform.position;
      o.transform.position = [round(p[0] - pivot[0]), round(p[1] - pivot[1]), round(p[2] - pivot[2])];
    } else o.parentId = map.get(o.parentId!) ?? null;
    remapRefs(o, map);
    return o;
  });
  return { id: createId('prefab'), name, createdAt: Date.now(), rootIds: roots.map((id) => map.get(id)!), objects, thumbnail: null };
}

/**
 * Objects for one instance of a prefab placed at `point`: a group named after the prefab at the
 * point, holding fresh copies of the prefab's objects (new ids, references remapped).
 */
export function instantiatePrefab(prefab: Prefab, point: Vec3T, scene: SceneDoc): SceneObject[] {
  const map = new Map(prefab.objects.map((o) => [o.id, createId(o.kind)]));
  const group = makeObject('group', {}, { name: uniqueName(scene, prefab.name), transform: transform(point) });
  const taken = { ...scene, objects: { ...scene.objects } } as SceneDoc;
  taken.objects[group.id] = group;
  const out: SceneObject[] = [group];
  for (const src of prefab.objects) {
    const o = structuredClone(src) as SceneObject;
    o.id = map.get(src.id)!;
    o.parentId = prefab.rootIds.includes(src.id) ? group.id : (map.get(src.parentId ?? '') ?? group.id);
    o.name = uniqueName(taken, src.name);
    taken.objects[o.id] = o;
    remapRefs(o, map);
    out.push(o);
  }
  return out;
}

const round = (v: number) => Math.round(v * 10000) / 10000;

function setPrefabs(recipe: (list: Draft<Prefab>[]) => void) {
  useEditor.setState((st) => {
    const p = st.project as Draft<ProjectDoc>;
    p.prefabs ??= [];
    recipe(p.prefabs);
    st.dirty = true;
  });
}

/** Save the current selection (with children) as a project prefab. */
export function saveSelectionAsPrefab(name?: string) {
  const s = useEditor.getState();
  const scene = s.scene();
  if (!s.selection.length) {
    s.toast('Select the objects to save as a prefab', 'warning');
    return null;
  }
  const first = scene.objects[s.selection[0]];
  const prefab = buildPrefab(scene, s.selection, name?.trim() || (s.selection.length === 1 ? first.name : `${first.name} set`));
  if (!prefab) return null;
  setPrefabs((list) => void list.unshift(prefab as Draft<Prefab>));
  s.toast(`Saved prefab “${prefab.name}” (${prefab.objects.length} object${prefab.objects.length > 1 ? 's' : ''})`, 'success');
  return prefab.id;
}

export function placePrefab(id: string, point?: Vec3T | null) {
  const s = useEditor.getState();
  const prefab = s.project.prefabs?.find((p) => p.id === id);
  if (!prefab) return;
  const objs = instantiatePrefab(prefab, point ?? engine()?.placementPoint() ?? [0, 0, 0], s.scene());
  s.addObjects(objs);
  s.select([objs[0].id]);
  s.toast(`Placed prefab “${prefab.name}”`, 'success');
}

export function renamePrefab(id: string, name: string) {
  setPrefabs((list) => {
    const p = list.find((x) => x.id === id);
    if (p) p.name = name;
  });
}

export function deletePrefab(id: string) {
  setPrefabs((list) => {
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) list.splice(i, 1);
  });
}
