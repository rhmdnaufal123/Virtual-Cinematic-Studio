import { BoundingBox } from 'playcanvas';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import { entityBounds } from './ObjectViews';
import type { Keyframe } from '@/project/types';

/**
 * Lightweight previs physics: objects marked "dynamic" fall under gravity and bounce/settle onto
 * the ground, the environment colliders and static / already-settled objects below them. The
 * result is baked into transform keyframes so it plays back deterministically and can be edited.
 *
 * Scope (documented honestly): vertical drop with restitution only — no tipping, rotation,
 * friction-driven sliding or object-object lateral collisions. For full rigid-body dynamics a
 * physics engine (e.g. Ammo.js) would be needed.
 */
const G = 9.81;
const RESTITUTION = 0.28;
const MAX_SECONDS = 6;

export async function simulatePhysics() {
  const e = engine();
  const s = useEditor.getState();
  if (!e) return;
  const scene = s.scene();
  const fps = scene.timeline.fps;
  const f0 = Math.round(s.playback.frame);
  const dyn = Object.values(scene.objects).filter((o) => (o.kind === 'prop' || o.kind === 'model') && o.data.physics === 'dynamic' && !o.parentId);
  if (!dyn.length) {
    s.toast('No dynamic objects. Set Physics → Dynamic on a prop or model in the inspector.', 'warning');
    return;
  }
  // supports: environment colliders + every non-dynamic prop/model with physics != none (or any large prop)
  const supports: Array<{ min: number[]; max: number[] }> = [...e.nav.colliders.map((c) => ({ min: [...c.min], max: [...c.max] }))];
  const box = new BoundingBox();
  for (const o of Object.values(scene.objects)) {
    if ((o.kind !== 'prop' && o.kind !== 'model') || o.data.physics !== 'static') continue;
    const v = e.views.get(o.id);
    const b = v && entityBounds(v.root, box);
    if (b) supports.push({ min: [b.getMin().x, b.getMin().y, b.getMin().z], max: [b.getMax().x, b.getMax().y, b.getMax().z] });
  }
  const items = dyn
    .map((o) => {
      const v = e.views.get(o.id);
      const b = v && entityBounds(v.root, new BoundingBox());
      return b ? { o, min: [b.getMin().x, b.getMin().y, b.getMin().z], max: [b.getMax().x, b.getMax().y, b.getMax().z] } : null;
    })
    .filter((x): x is NonNullable<typeof x> => !!x)
    .sort((a, b) => a.min[1] - b.min[1]);

  const results: Array<{ id: string; keys: Keyframe[] }> = [];
  for (const it of items) {
    const offsetToPivot = it.o.transform.position[1] - it.min[1];
    const cx = (it.min[0] + it.max[0]) / 2;
    const cz = (it.min[2] + it.max[2]) / 2;
    // highest support surface under the footprint and below the object
    let floor = e.env.heightAt(cx, cz);
    for (const sp of supports) {
      const overlap = it.max[0] > sp.min[0] && it.min[0] < sp.max[0] && it.max[2] > sp.min[2] && it.min[2] < sp.max[2];
      if (overlap && sp.max[1] <= it.min[1] + 0.02) floor = Math.max(floor, sp.max[1]);
    }
    let y = it.min[1];
    let vy = 0;
    const keys: Keyframe[] = [];
    const t = it.o.transform;
    const push = (frame: number) => keys.push({ frame, value: [t.position[0], y + offsetToPivot, t.position[2], ...t.rotation, ...t.scale], interp: 'linear' });
    push(f0);
    const dt = 1 / fps;
    let settled = false;
    for (let i = 1; i <= MAX_SECONDS * fps && !settled; i++) {
      vy -= G * dt;
      y += vy * dt;
      if (y <= floor) {
        y = floor;
        vy = -vy * RESTITUTION;
        if (Math.abs(vy) < 0.4) {
          vy = 0;
          settled = true;
        }
      }
      if (i % 2 === 0 || settled || (y === floor && vy > 0)) push(f0 + i);
    }
    results.push({ id: it.o.id, keys });
    // settled object becomes a support for objects above it
    const h = it.max[1] - it.min[1];
    supports.push({ min: [it.min[0], y, it.min[2]], max: [it.max[0], y + h, it.max[2]] });
  }
  s.mutateScene((sc) => {
    for (const r of results) {
      let track = sc.timeline.tracks.find((tr) => tr.targetId === r.id && tr.property === 'transform');
      if (!track) {
        track = { id: `trk_${Math.random().toString(36).slice(2, 10)}`, targetId: r.id, property: 'transform', keys: [], muted: false };
        sc.timeline.tracks.push(track);
      }
      const lo = r.keys[0].frame;
      const hi = r.keys[r.keys.length - 1].frame;
      track.keys = [...track.keys.filter((k) => k.frame < lo || k.frame > hi), ...r.keys].sort((a, b) => a.frame - b.frame);
      if (hi > sc.timeline.durationFrames) sc.timeline.durationFrames = hi;
    }
  });
  s.toast(`Simulated ${results.length} object(s) and baked keyframes from frame ${f0}`, 'success');
}
