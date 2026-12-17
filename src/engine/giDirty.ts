import type { SceneDoc } from '@/project/types';

/**
 * Whether an edit to the scene's objects can change the indirect light. Camera settings (focus,
 * aperture, lens, AF mode) light nothing, so a focus pull or a tap-to-focus must not start a GI
 * re-bake: that bake used to load the frame right after every focus change. A camera's transform
 * still counts (the probe grid is centred on the user's objects, cameras included).
 */
export function giObjectsChanged(prev: SceneDoc['objects'] | null, next: SceneDoc['objects']): boolean {
  if (prev === next) return false;
  if (!prev) return true;
  const ids = Object.keys(next);
  if (ids.length !== Object.keys(prev).length) return true;
  for (const id of ids) {
    const a = prev[id];
    const b = next[id];
    if (a === b) continue;
    if (!a || a.kind !== 'camera' || b.kind !== 'camera') return true;
    if (a.parentId !== b.parentId || a.visible !== b.visible || JSON.stringify(a.transform) !== JSON.stringify(b.transform)) return true;
  }
  return false;
}
