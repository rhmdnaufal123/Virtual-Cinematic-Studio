import { BoundingBox, Quat, Vec3, WasmModule } from 'playcanvas';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import { entityBounds } from './ObjectViews';
import type { Keyframe, PhysicsBody, SceneObject } from '@/project/types';

/**
 * Previs rigid-body physics on Ammo.js (the Bullet physics engine compiled to WebAssembly — the
 * build PlayCanvas ships, served from public/wasm/ammo and loaded only when you simulate).
 *
 * "Simulate physics" builds a Bullet world from the scene, steps it at a fixed 240 Hz and bakes
 * the result into transform keyframes (one per timeline frame) from the playhead on, so the
 * motion plays back deterministically, scrubs, exports and stays editable.
 *
 * - Dynamic props / models: box colliders from their bounds, with mass, friction, bounciness,
 *   initial velocity / spin, and an optional joint (hang = ball joint at the top centre,
 *   hinge = vertical hinge on the left edge). They tip, roll, slide and collide with each other.
 * - Static colliders: props / models set to Static, characters (their current pose's bounds),
 *   the location's collision boxes, and the ground / terrain as a triangle mesh sampled from
 *   the terrain height.
 */

const MAX_SECONDS = 8;
const HZ = 240;
const DENSITY = 400; // kg/m³ for automatic mass (mixed props: wood ≈ 500, hollow objects less)

type AmmoApi = any; // eslint-disable-line @typescript-eslint/no-explicit-any

let ammoPromise: Promise<AmmoApi> | null = null;

/** Loads the Ammo.js WebAssembly module once (lazy). */
export function loadAmmo(base: string = import.meta.env.BASE_URL ?? '/'): Promise<AmmoApi> {
  if (!ammoPromise) {
    ammoPromise = new Promise((resolve, reject) => {
      const root = new URL(`${base.replace(/\/?$/, '/')}wasm/ammo/`, window.location.href).toString();
      WasmModule.setConfig('Ammo', {
        glueUrl: `${root}ammo.wasm.js`,
        wasmUrl: `${root}ammo.wasm.wasm`,
        errorHandler: (err: string) => {
          ammoPromise = null;
          reject(new Error(`Physics engine failed to load: ${err}`));
        }
      });
      WasmModule.getInstance('Ammo', (inst: AmmoApi) => resolve(inst));
    });
  }
  return ammoPromise;
}

export const DEFAULT_BODY: Required<PhysicsBody> = { mass: null, friction: 0.6, bounciness: 0.25, velocity: [0, 0, 0], spin: [0, 0, 0], joint: 'none' };

interface DynItem {
  o: SceneObject;
  body: AmmoApi;
  /** Object pivot relative to the body origin, in the body's local frame (body rotation = object rotation). */
  offset: Vec3;
  scale: number[];
  keys: Keyframe[];
  /** Unwrapped Euler angles of the previous key (keeps rotation keys continuous). */
  prevEuler: Vec3 | null;
}

export async function simulatePhysics() {
  const e = engine();
  const s = useEditor.getState();
  if (!e) return;
  const scene = s.scene();
  const fps = scene.timeline.fps;
  const f0 = Math.round(s.playback.frame);
  const physOf = (o: SceneObject) => (o.kind === 'prop' || o.kind === 'model' ? o.data.physics : 'none');
  const dyn = Object.values(scene.objects).filter((o) => physOf(o) === 'dynamic' && !o.parentId && o.visible !== false);
  if (!dyn.length) {
    s.toast('No dynamic objects. Set Physics → Dynamic on a prop or model in the inspector.', 'warning');
    return;
  }
  let A: AmmoApi;
  try {
    A = await loadAmmo();
  } catch (err) {
    s.toast((err as Error).message, 'error');
    return;
  }

  const trash: AmmoApi[] = [];
  const keep = <T,>(x: T) => (trash.push(x), x);
  const cfg = keep(new A.btDefaultCollisionConfiguration());
  const dispatcher = keep(new A.btCollisionDispatcher(cfg));
  const broadphase = keep(new A.btDbvtBroadphase());
  const solver = keep(new A.btSequentialImpulseConstraintSolver());
  const world = keep(new A.btDiscreteDynamicsWorld(dispatcher, broadphase, solver, cfg));
  world.setGravity(keep(new A.btVector3(0, -9.81, 0)));
  const v3 = (x: number, y: number, z: number) => keep(new A.btVector3(x, y, z));

  const addBody = (shape: AmmoApi, mass: number, pos: Vec3, rot: Quat | null, friction: number, restitution: number) => {
    const tr = keep(new A.btTransform());
    tr.setIdentity();
    tr.setOrigin(v3(pos.x, pos.y, pos.z));
    if (rot) tr.setRotation(keep(new A.btQuaternion(rot.x, rot.y, rot.z, rot.w)));
    const inertia = v3(0, 0, 0);
    if (mass > 0) shape.calculateLocalInertia(mass, inertia);
    const ms = keep(new A.btDefaultMotionState(tr));
    const info = keep(new A.btRigidBodyConstructionInfo(mass, ms, shape, inertia));
    const body = keep(new A.btRigidBody(info));
    body.setFriction(friction);
    body.setRestitution(restitution);
    body.setRollingFriction(0.02);
    world.addRigidBody(body);
    return body;
  };
  const addStaticBox = (min: ArrayLike<number>, max: ArrayLike<number>) => {
    const h = [Math.max(0.005, (max[0] - min[0]) / 2), Math.max(0.005, (max[1] - min[1]) / 2), Math.max(0.005, (max[2] - min[2]) / 2)];
    addBody(keep(new A.btBoxShape(v3(h[0], h[1], h[2]))), 0, new Vec3((min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2), null, 0.7, 0.2);
  };

  // ── static world ──
  for (const c of e.nav.colliders) addStaticBox(c.min, c.max);
  const box = new BoundingBox();
  for (const o of Object.values(scene.objects)) {
    if (!(physOf(o) === 'static' || o.kind === 'character') || o.visible === false) continue;
    const v = e.views.get(o.id);
    const b = v && entityBounds(v.root, box);
    if (b) addStaticBox([b.getMin().x, b.getMin().y, b.getMin().z], [b.getMax().x, b.getMax().y, b.getMax().z]);
  }

  // ── dynamic bodies ──
  const items: DynItem[] = [];
  const lo = new Vec3(Infinity, 0, Infinity);
  const hi = new Vec3(-Infinity, 0, -Infinity);
  for (const o of dyn) {
    const v = e.views.get(o.id);
    if (!v) continue;
    const t = o.transform;
    const rot0 = new Quat().setFromEulerAngles(t.rotation[0], t.rotation[1], t.rotation[2]);
    // oriented collider: measure the bounds with the object unrotated, then rotate the box
    const keepRot = v.root.getLocalRotation().clone();
    v.root.setLocalRotation(Quat.IDENTITY);
    const b = entityBounds(v.root, new BoundingBox());
    v.root.setLocalRotation(keepRot);
    if (!b) continue;
    const local = new Vec3(b.center.x - t.position[0], b.center.y - t.position[1], b.center.z - t.position[2]);
    const c = rot0.transformVector(local).add(new Vec3(...t.position));
    const h = b.halfExtents.clone();
    h.set(Math.max(h.x, 0.01), Math.max(h.y, 0.01), Math.max(h.z, 0.01));
    const cfgB = { ...DEFAULT_BODY, ...((o.data as { body?: PhysicsBody }).body ?? {}) };
    const mass = cfgB.mass && cfgB.mass > 0 ? cfgB.mass : Math.min(2000, Math.max(0.2, 8 * h.x * h.y * h.z * DENSITY));
    const body = addBody(keep(new A.btBoxShape(v3(h.x, h.y, h.z))), mass, c, rot0, cfgB.friction, Math.min(0.95, Math.max(0, cfgB.bounciness)));
    body.setDamping(0.02, 0.06);
    body.setLinearVelocity(v3(...cfgB.velocity));
    body.setAngularVelocity(v3(...cfgB.spin));
    if (cfgB.joint === 'hang') {
      world.addConstraint(keep(new A.btPoint2PointConstraint(body, v3(0, h.y, 0))), true);
    } else if (cfgB.joint === 'hinge') {
      // left edge of the object (its local −X), hinge axis = local Y; the frame's Z is the hinge axis
      const frame = keep(new A.btTransform());
      frame.setIdentity();
      frame.setOrigin(v3(-h.x, 0, 0));
      frame.setRotation(keep(new A.btQuaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2)));
      world.addConstraint(keep(new A.btHingeConstraint(body, frame, false)), true);
    }
    if (cfgB.joint !== 'none') body.setActivationState(4); // DISABLE_DEACTIVATION: keeps swinging
    const wb = entityBounds(v.root, new BoundingBox())!;
    items.push({ o, body, offset: new Vec3(-local.x, -local.y, -local.z), scale: [...t.scale], keys: [], prevEuler: null });
    lo.set(Math.min(lo.x, wb.getMin().x), 0, Math.min(lo.z, wb.getMin().z));
    hi.set(Math.max(hi.x, wb.getMax().x), 0, Math.max(hi.z, wb.getMax().z));
  }

  // ── ground / terrain: triangle mesh sampled from the location's height function ──
  const margin = 20;
  const step = 0.5;
  const nx = Math.min(160, Math.ceil((hi.x - lo.x + 2 * margin) / step));
  const nz = Math.min(160, Math.ceil((hi.z - lo.z + 2 * margin) / step));
  const sx = (hi.x - lo.x + 2 * margin) / nx;
  const sz = (hi.z - lo.z + 2 * margin) / nz;
  const x0 = lo.x - margin;
  const z0 = lo.z - margin;
  const mesh = keep(new A.btTriangleMesh(true, true));
  const hgt: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) hgt.push(e.env.heightAt(x0 + i * sx, z0 + j * sz));
  const vtx = (i: number, j: number) => v3(x0 + i * sx, hgt[j * (nx + 1) + i], z0 + j * sz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      mesh.addTriangle(vtx(i, j), vtx(i, j + 1), vtx(i + 1, j), false);
      mesh.addTriangle(vtx(i + 1, j), vtx(i, j + 1), vtx(i + 1, j + 1), false);
    }
  }
  addBody(keep(new A.btBvhTriangleMeshShape(mesh, true, true)), 0, new Vec3(), null, 0.8, 0.2);

  // ── step and bake ──
  const tr = keep(new A.btTransform());
  const q = new Quat();
  const p = new Vec3();
  const eul = new Vec3();
  const record = (frame: number) => {
    for (const it of items) {
      it.body.getMotionState().getWorldTransform(tr);
      const o = tr.getOrigin();
      const r = tr.getRotation();
      q.set(r.x(), r.y(), r.z(), r.w());
      q.transformVector(it.offset, p);
      p.set(p.x + o.x(), p.y + o.y(), p.z + o.z());
      q.getEulerAngles(eul);
      if (it.prevEuler) closestEuler(eul, it.prevEuler);
      it.prevEuler = eul.clone();
      const r3 = (x: number) => Math.round(x * 10000) / 10000;
      it.keys.push({ frame, value: [r3(p.x), r3(p.y), r3(p.z), r3(eul.x), r3(eul.y), r3(eul.z), ...it.scale], interp: 'linear' });
    }
  };
  record(f0);
  const sub = Math.max(1, Math.round(HZ / fps));
  let lastFrame = f0;
  let restFrames = 0;
  for (let i = 1; i <= MAX_SECONDS * fps; i++) {
    for (let k = 0; k < sub; k++) world.stepSimulation(1 / (fps * sub), 0);
    record(f0 + i);
    lastFrame = f0 + i;
    const resting = items.every((it) => !it.body.isActive() || (it.body.getLinearVelocity().length() < 0.01 && it.body.getAngularVelocity().length() < 0.02));
    restFrames = resting ? restFrames + 1 : 0;
    if (restFrames >= Math.ceil(fps / 4)) break;
  }

  // free the Bullet objects (wasm heap)
  for (let i = trash.length - 1; i >= 0; i--) {
    const x = trash[i];
    if (x && typeof x === 'object' && 'ptr' in x) {
      try {
        A.destroy(x);
      } catch {
        /* constraint / body already owned by the world */
      }
    }
  }

  s.mutateScene((sc) => {
    for (const it of items) {
      const keys = thinKeys(it.keys);
      let track = sc.timeline.tracks.find((tr2) => tr2.targetId === it.o.id && tr2.property === 'transform');
      if (!track) {
        track = { id: `trk_${Math.random().toString(36).slice(2, 10)}`, targetId: it.o.id, property: 'transform', keys: [], muted: false };
        sc.timeline.tracks.push(track);
      }
      const a = keys[0].frame;
      const b = keys[keys.length - 1].frame;
      track.keys = [...track.keys.filter((k) => k.frame < a || k.frame > b), ...keys].sort((x, y) => x.frame - y.frame);
      if (b > sc.timeline.durationFrames) sc.timeline.durationFrames = b;
    }
  });
  s.toast(`Simulated ${items.length} object(s) with Bullet physics: ${((lastFrame - f0) / fps).toFixed(1)} s baked from frame ${f0}`, 'success');
}

/**
 * Rewrites `e` (XYZ Euler degrees) as the equivalent rotation closest to `prev`: both the
 * (x, y, z) and (x + 180, 180 − y, z + 180) forms, each angle unwrapped by whole turns, so
 * keyframes interpolate along the short way and never flip.
 */
export function closestEuler(e: Vec3, prev: Vec3): Vec3 {
  const unwrap = (a: number, p: number) => a + 360 * Math.round((p - a) / 360);
  const a = [unwrap(e.x, prev.x), unwrap(e.y, prev.y), unwrap(e.z, prev.z)];
  const b = [unwrap(e.x + 180, prev.x), unwrap(180 - e.y, prev.y), unwrap(e.z + 180, prev.z)];
  const d = (v: number[]) => Math.abs(v[0] - prev.x) + Math.abs(v[1] - prev.y) + Math.abs(v[2] - prev.z);
  const best = d(a) <= d(b) ? a : b;
  return e.set(best[0], best[1], best[2]);
}

/** Drops keys that linear interpolation between their neighbours reproduces (within 1 mm / 0.2°). */
export function thinKeys(keys: Keyframe[]): Keyframe[] {
  if (keys.length <= 2) return keys;
  const out: Keyframe[] = [keys[0]];
  for (let i = 1; i < keys.length - 1; i++) {
    const a = out[out.length - 1];
    const b = keys[i + 1];
    const k = keys[i];
    const t = (k.frame - a.frame) / (b.frame - a.frame);
    let redundant = true;
    for (let c = 0; c < k.value.length && redundant; c++) {
      const lerp = a.value[c] + (b.value[c] - a.value[c]) * t;
      const tol = c >= 3 && c < 6 ? 0.2 : 0.001;
      if (Math.abs(lerp - k.value[c]) > tol) redundant = false;
    }
    if (!redundant) out.push(k);
  }
  out.push(keys[keys.length - 1]);
  return out;
}
