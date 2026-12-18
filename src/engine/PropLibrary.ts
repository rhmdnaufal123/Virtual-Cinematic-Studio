import type { Entity, StandardMaterial } from 'playcanvas';
import { CurveSet, Quat, Vec3 } from 'playcanvas';
import type { Kit } from './Kit';
import { addFireLight, addFx } from './FxLibrary';
import { MeshMerger } from './MeshMerger';

/**
 * Procedural prop library. Every prop is assembled from several PBR primitives at real-world
 * scale (metres), grounded at y = 0 and facing +Z. They are blocking-quality models intended
 * for previs; high-detail assets can be imported (GLB/glTF) or pulled from online providers.
 */

export type PropCategory = 'furniture' | 'vehicles' | 'production' | 'everyday' | 'special' | 'set';

export interface PropDef {
  id: string;
  name: string;
  category: PropCategory;
  /** Default tint colour (main body). */
  color: string;
  /** Approximate footprint for placement [w, h, d] in metres. */
  size: [number, number, number];
  build: (kit: Kit, root: Entity, color: string) => void;
  /**
   * Solid parts for camera collision and light-meter occlusion, as local boxes [cx, cy, cz, w, h, d]
   * (default: the whole bounding box). Open frames like a truss goalpost list their legs and beam
   * so cameras and light pass under the arch.
   */
  colliders?: Array<[number, number, number, number, number, number]>;
}

export const PROP_CATEGORY_LABELS: Record<PropCategory, string> = {
  furniture: 'Furniture',
  vehicles: 'Vehicles',
  production: 'Film Production',
  everyday: 'Everyday',
  special: 'Special',
  set: 'Set Construction'
};

const metal = (k: Kit, c = '#8a8d91', r = 0.35) => k.mat({ color: c, metalness: 1, roughness: r });
const black = (k: Kit) => k.mat({ color: '#18191b', roughness: 0.55 });
const rubber = (k: Kit) => k.mat({ color: '#121212', roughness: 0.9 });
const glass = (k: Kit) => k.mat({ color: '#9fb8c8', roughness: 0.05, metalness: 0.1, opacity: 0.35 });
const chrome = (k: Kit) => k.mat({ color: '#dfe3e8', metalness: 1, roughness: 0.12 });
const emissive = (k: Kit, c: string, i = 2) => k.mat({ color: c, emissive: c, emissiveIntensity: i, roughness: 0.4 });


type P3 = [number, number, number];
const tq = new Quat();
const tv = new Vec3();
/** A round tube from `a` to `b` into a merger (one draw call for a whole truss). */
function tube(m: MeshMerger, mat: StandardMaterial, a: P3, b: P3, d: number) {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const dz = b[2] - a[2];
  const len = Math.hypot(dx, dy, dz);
  if (len < 1e-4) return;
  // rotation taking the cylinder's +Y onto the tube
  tq.setFromAxisAngle(tv.set(dz, 0, -dx).length() < 1e-6 ? tv.set(1, 0, 0) : tv.set(dz, 0, -dx).normalize(), (Math.acos(Math.max(-1, Math.min(1, dy / len))) * 180) / Math.PI);
  const e = tq.getEulerAngles();
  m.add('cylinder', mat, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [d, len, d], e.y, 0, e.x, e.z);
}

/**
 * Square box truss (30 cm class, 4 chords, zig-zag lacing on every face) from `a` to `b`, merged
 * into one mesh. `up` picks the orientation of the square section.
 */
export function boxTruss(m: MeshMerger, mat: StandardMaterial, a: P3, b: P3, size = 0.29, pitch = 0.5) {
  const u = new Vec3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = u.length();
  u.normalize();
  const ref = Math.abs(u.y) > 0.9 ? new Vec3(1, 0, 0) : new Vec3(0, 1, 0);
  const v = new Vec3().cross(u, ref).normalize();
  const w = new Vec3().cross(v, u).normalize();
  const h = size / 2;
  const corner = (k: number, t: number): P3 => {
    const sv = k === 0 || k === 3 ? -h : h;
    const sw = k < 2 ? -h : h;
    return [a[0] + u.x * t + v.x * sv + w.x * sw, a[1] + u.y * t + v.y * sv + w.y * sw, a[2] + u.z * t + v.z * sv + w.z * sw];
  };
  for (let k = 0; k < 4; k++) tube(m, mat, corner(k, 0), corner(k, len), 0.048);
  const n = Math.max(1, Math.round(len / pitch));
  const step = len / n;
  for (let k = 0; k < 4; k++) {
    const k2 = (k + 1) % 4;
    for (let i = 0; i < n; i++) {
      const t0 = i * step;
      const t1 = t0 + step;
      if (i % 2 === 0) tube(m, mat, corner(k, t0), corner(k2, t1), 0.022);
      else tube(m, mat, corner(k2, t0), corner(k, t1), 0.022);
    }
    // end frames
    tube(m, mat, corner(k, 0), corner(k2, 0), 0.022);
    tube(m, mat, corner(k, len), corner(k2, len), 0.022);
  }
}

/** Truss tower on a base plate, `h` metres tall, standing at x. */
function trussTower(m: MeshMerger, k: Kit, mat: StandardMaterial, x: number, h: number) {
  m.add('box', black(k), [x, 0.012, 0], [0.8, 0.024, 0.8]);
  boxTruss(m, mat, [x, 0.024, 0], [x, h, 0]);
}

const trussMat = (k: Kit, c: string) => k.mat({ color: c, metalness: 1, roughness: 0.32 });

function wheel(k: Kit, root: Entity, x: number, y: number, z: number, r: number, w: number) {
  k.part(root, 'cylinder', { pos: [x, y, z], rot: [0, 0, 90], size: [r * 2, w, r * 2], mat: rubber(k) });
  k.part(root, 'cylinder', { pos: [x + Math.sign(x) * (w / 2 + 0.002), y, z], rot: [0, 0, 90], size: [r * 1.2, 0.01, r * 1.2], mat: metal(k, '#b9bcc0', 0.3) });
}

function carBody(k: Kit, root: Entity, color: string, o: { len: number; wid: number; h: number; cabinLen: number; cabinH: number; cabinZ: number; wheelR: number }) {
  const paint = k.mat({ color, metalness: 0.6, roughness: 0.3, clearcoat: 1 });
  const lowerH = o.h - o.cabinH;
  k.part(root, 'rbox', { pos: [0, o.wheelR + lowerH / 2 - 0.05, 0], size: [o.wid, lowerH, o.len], mat: paint });
  k.part(root, 'rbox', { pos: [0, o.wheelR + lowerH + o.cabinH / 2 - 0.08, o.cabinZ], size: [o.wid * 0.9, o.cabinH, o.cabinLen], mat: paint });
  // windows
  k.part(root, 'box', { pos: [0, o.wheelR + lowerH + o.cabinH / 2 - 0.08, o.cabinZ + o.cabinLen / 2 + 0.005], rot: [-12, 0, 0], size: [o.wid * 0.82, o.cabinH * 0.75, 0.02], mat: glass(k) });
  k.part(root, 'box', { pos: [0, o.wheelR + lowerH + o.cabinH / 2 - 0.08, o.cabinZ - o.cabinLen / 2 - 0.005], size: [o.wid * 0.82, o.cabinH * 0.7, 0.02], mat: glass(k) });
  for (const s of [-1, 1]) k.part(root, 'box', { pos: [s * (o.wid * 0.45 + 0.005), o.wheelR + lowerH + o.cabinH / 2 - 0.08, o.cabinZ], size: [0.02, o.cabinH * 0.7, o.cabinLen * 0.85], mat: glass(k) });
  const wz = o.len / 2 - o.wheelR * 1.6;
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) wheel(k, root, sx * (o.wid / 2 - 0.08), o.wheelR, sz * wz, o.wheelR, 0.22);
  // lights
  for (const s of [-1, 1]) {
    k.part(root, 'box', { pos: [s * o.wid * 0.33, o.wheelR + lowerH * 0.6, o.len / 2 + 0.01], size: [0.28, 0.1, 0.03], mat: emissive(k, '#fff6e0', 3) });
    k.part(root, 'box', { pos: [s * o.wid * 0.35, o.wheelR + lowerH * 0.6, -o.len / 2 - 0.01], size: [0.25, 0.08, 0.03], mat: emissive(k, '#ff2a1a', 2) });
  }
  k.part(root, 'box', { pos: [0, o.wheelR + 0.12, o.len / 2 + 0.03], size: [o.wid * 0.95, 0.14, 0.08], mat: black(k) });
  k.part(root, 'box', { pos: [0, o.wheelR + 0.12, -o.len / 2 - 0.03], size: [o.wid * 0.95, 0.14, 0.08], mat: black(k) });
}

function legs4(k: Kit, root: Entity, w: number, d: number, h: number, t: number, mat = metal(k)) {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.part(root, 'box', { pos: [sx * (w / 2 - t), h / 2, sz * (d / 2 - t)], size: [t, h, t], mat });
}

function tripodLegs(k: Kit, root: Entity, h: number, spread: number, mat = black(k)) {
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    k.strut(root, [0, h, 0], [Math.sin(a) * spread, 0, Math.cos(a) * spread], 0.025, mat);
  }
}

export const PROPS: PropDef[] = [
  // ─────────── Furniture ───────────
  {
    id: 'sofa', name: 'Sofa', category: 'furniture', color: '#6b7a8f', size: [2.1, 0.85, 0.9],
    build: (k, r, c) => {
      const fab = k.mat({ color: c, roughness: 0.95, map: 'fabric', tiling: 4 });
      k.part(r, 'rbox', { pos: [0, 0.27, 0], size: [2.1, 0.3, 0.9], mat: fab });
      k.part(r, 'rbox', { pos: [0, 0.6, -0.36], size: [2.1, 0.55, 0.2], mat: fab });
      for (const s of [-1, 1]) k.part(r, 'rbox', { pos: [s * 0.97, 0.5, 0], size: [0.18, 0.35, 0.9], mat: fab });
      for (const s of [-1, 0, 1]) if (s) k.part(r, 'rbox', { pos: [s * 0.44, 0.47, 0.06], size: [0.86, 0.12, 0.72], mat: fab });
      legs4(k, r, 2, 0.8, 0.12, 0.05, k.mat({ color: '#2c1d12', roughness: 0.5 }));
    }
  },
  {
    id: 'armchair', name: 'Armchair', category: 'furniture', color: '#8f5f4a', size: [0.9, 0.9, 0.85],
    build: (k, r, c) => {
      const fab = k.mat({ color: c, roughness: 0.9, map: 'fabric', tiling: 2 });
      k.part(r, 'rbox', { pos: [0, 0.3, 0], size: [0.9, 0.3, 0.85], mat: fab });
      k.part(r, 'rbox', { pos: [0, 0.65, -0.33], size: [0.9, 0.6, 0.2], mat: fab });
      for (const s of [-1, 1]) k.part(r, 'rbox', { pos: [s * 0.38, 0.55, 0.02], size: [0.15, 0.3, 0.8], mat: fab });
      legs4(k, r, 0.8, 0.75, 0.15, 0.04, k.mat({ color: '#2c1d12', roughness: 0.5 }));
    }
  },
  {
    id: 'table', name: 'Dining Table', category: 'furniture', color: '#8b5e3c', size: [1.6, 0.75, 0.9],
    build: (k, r, c) => {
      const wood = k.mat({ color: c, roughness: 0.45, map: 'wood', tiling: 1 });
      k.part(r, 'box', { pos: [0, 0.73, 0], size: [1.6, 0.04, 0.9], mat: wood });
      legs4(k, r, 1.5, 0.8, 0.71, 0.06, wood);
    }
  },
  {
    id: 'coffee-table', name: 'Coffee Table', category: 'furniture', color: '#3b2a20', size: [1.1, 0.42, 0.6],
    build: (k, r, c) => {
      const wood = k.mat({ color: c, roughness: 0.4, map: 'wood' });
      k.part(r, 'box', { pos: [0, 0.4, 0], size: [1.1, 0.04, 0.6], mat: wood });
      k.part(r, 'box', { pos: [0, 0.12, 0], size: [1.0, 0.02, 0.5], mat: wood });
      legs4(k, r, 1.02, 0.52, 0.38, 0.04, wood);
    }
  },
  {
    id: 'chair', name: 'Chair', category: 'furniture', color: '#7a5233', size: [0.45, 0.9, 0.5],
    build: (k, r, c) => {
      const wood = k.mat({ color: c, roughness: 0.5, map: 'wood' });
      k.part(r, 'box', { pos: [0, 0.45, 0], size: [0.45, 0.04, 0.45], mat: wood });
      legs4(k, r, 0.42, 0.42, 0.45, 0.035, wood);
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 0.19, 0.68, -0.2], size: [0.035, 0.46, 0.035], mat: wood });
      k.part(r, 'box', { pos: [0, 0.82, -0.2], size: [0.42, 0.12, 0.025], mat: wood });
      k.part(r, 'box', { pos: [0, 0.62, -0.2], size: [0.42, 0.05, 0.02], mat: wood });
    }
  },
  {
    id: 'office-chair', name: 'Office Chair', category: 'furniture', color: '#222326', size: [0.65, 1.1, 0.65],
    build: (k, r, c) => {
      const m = k.mat({ color: c, roughness: 0.7 });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        k.strut(r, [0, 0.08, 0], [Math.sin(a) * 0.32, 0.05, Math.cos(a) * 0.32], 0.04, metal(k, '#333'), 'box');
        k.part(r, 'sphere', { pos: [Math.sin(a) * 0.32, 0.03, Math.cos(a) * 0.32], size: [0.06, 0.06, 0.06], mat: rubber(k) });
      }
      k.part(r, 'cylinder', { pos: [0, 0.27, 0], size: [0.05, 0.38, 0.05], mat: chrome(k) });
      k.part(r, 'rbox', { pos: [0, 0.5, 0], size: [0.52, 0.09, 0.5], mat: m });
      k.part(r, 'rbox', { pos: [0, 0.85, -0.24], rot: [-8, 0, 0], size: [0.48, 0.6, 0.07], mat: m });
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 0.27, 0.66, 0], size: [0.05, 0.04, 0.32], mat: m });
    }
  },
  {
    id: 'bed', name: 'Double Bed', category: 'furniture', color: '#e8e4dc', size: [1.6, 1.0, 2.1],
    build: (k, r, c) => {
      const wood = k.mat({ color: '#5a3d28', roughness: 0.5, map: 'wood' });
      const sheet = k.mat({ color: c, roughness: 0.95, map: 'fabric', tiling: 3 });
      k.part(r, 'box', { pos: [0, 0.2, 0], size: [1.6, 0.25, 2.05], mat: wood });
      k.part(r, 'rbox', { pos: [0, 0.43, 0.02], size: [1.52, 0.22, 1.98], mat: sheet });
      k.part(r, 'box', { pos: [0, 0.55, -1.03], size: [1.64, 1.1, 0.06], mat: wood });
      for (const s of [-1, 1]) k.part(r, 'rbox', { pos: [s * 0.38, 0.6, -0.78], size: [0.65, 0.14, 0.38], mat: k.mat({ color: '#ffffff', roughness: 0.9 }) });
      k.part(r, 'rbox', { pos: [0, 0.56, 0.35], size: [1.56, 0.06, 1.3], mat: k.mat({ color: '#5d6d7e', roughness: 0.95, map: 'fabric', tiling: 4 }) });
    }
  },
  {
    id: 'cabinet', name: 'Cabinet', category: 'furniture', color: '#c9c2b5', size: [0.9, 1.8, 0.5],
    build: (k, r, c) => {
      const m = k.mat({ color: c, roughness: 0.55 });
      k.part(r, 'box', { pos: [0, 0.9, 0], size: [0.9, 1.8, 0.5], mat: m });
      k.part(r, 'box', { pos: [0, 0.9, 0.251], size: [0.005, 1.7, 0.005], mat: black(k) });
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 0.06, 1.0, 0.26], size: [0.015, 0.18, 0.02], mat: chrome(k) });
    }
  },
  {
    id: 'shelf', name: 'Bookshelf', category: 'furniture', color: '#6e4b2f', size: [1.0, 2.0, 0.35],
    build: (k, r, c) => {
      const wood = k.mat({ color: c, roughness: 0.5, map: 'wood' });
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 0.49, 1, 0], size: [0.03, 2, 0.35], mat: wood });
      k.part(r, 'box', { pos: [0, 1, -0.165], size: [1, 2, 0.02], mat: wood });
      const books = ['#8e2c2c', '#2c4f8e', '#d8b24a', '#2e6b3f', '#6b2e6b', '#c9c9c9'];
      for (let i = 0; i < 5; i++) {
        const y = 0.02 + i * 0.47;
        k.part(r, 'box', { pos: [0, y, 0], size: [0.96, 0.03, 0.33], mat: wood });
        if (i < 4) {
          let x = -0.44;
          let j = i * 3;
          while (x < 0.4) {
            const w = 0.03 + ((j * 37) % 5) * 0.008;
            const h = 0.22 + ((j * 13) % 7) * 0.02;
            k.part(r, 'box', { pos: [x + w / 2, y + 0.015 + h / 2, 0.02], size: [w, h, 0.22], mat: k.mat({ color: books[j % books.length], roughness: 0.7 }) });
            x += w + 0.004;
            j++;
          }
        }
      }
    }
  },
  {
    id: 'desk', name: 'Office Desk', category: 'furniture', color: '#d8d2c6', size: [1.4, 0.75, 0.7],
    build: (k, r, c) => {
      const top = k.mat({ color: c, roughness: 0.45, map: 'wood' });
      k.part(r, 'box', { pos: [0, 0.73, 0], size: [1.4, 0.035, 0.7], mat: top });
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 0.66, 0.36, 0], size: [0.04, 0.72, 0.66], mat: metal(k, '#2a2a2a', 0.5) });
      k.part(r, 'box', { pos: [0.45, 0.45, 0], size: [0.4, 0.5, 0.6], mat: k.mat({ color: '#2a2a2a', roughness: 0.5 }) });
    }
  },
  {
    id: 'floor-lamp', name: 'Floor Lamp', category: 'furniture', color: '#efe6d2', size: [0.4, 1.65, 0.4],
    build: (k, r, c) => {
      k.part(r, 'cylinder', { pos: [0, 0.015, 0], size: [0.3, 0.03, 0.3], mat: metal(k, '#222', 0.4) });
      k.part(r, 'cylinder', { pos: [0, 0.75, 0], size: [0.025, 1.45, 0.025], mat: metal(k, '#222', 0.4) });
      k.part(r, 'cone', { pos: [0, 1.5, 0], size: [0.4, 0.3, 0.4], mat: k.mat({ color: c, roughness: 0.9, emissive: '#ffd9a0', emissiveIntensity: 0.6, twoSided: true }) });
      k.part(r, 'sphere', { pos: [0, 1.45, 0], size: [0.08, 0.08, 0.08], mat: emissive(k, '#ffd9a0', 4), shadows: false });
    }
  },
  {
    id: 'table-lamp', name: 'Table Lamp', category: 'furniture', color: '#f0e2c0', size: [0.3, 0.55, 0.3],
    build: (k, r, c) => {
      k.part(r, 'sphere', { pos: [0, 0.12, 0], size: [0.22, 0.24, 0.22], mat: k.mat({ color: '#3d5a6c', roughness: 0.25 }) });
      k.part(r, 'cylinder', { pos: [0, 0.3, 0], size: [0.02, 0.2, 0.02], mat: chrome(k) });
      k.part(r, 'cylinder', { pos: [0, 0.45, 0], size: [0.3, 0.2, 0.3], mat: k.mat({ color: c, roughness: 0.9, emissive: '#ffd9a0', emissiveIntensity: 0.5, twoSided: true }) });
    }
  },
  {
    id: 'kitchen-counter', name: 'Kitchen Counter', category: 'furniture', color: '#f2f2f0', size: [2.4, 0.92, 0.62],
    build: (k, r, c) => {
      const cab = k.mat({ color: c, roughness: 0.4 });
      k.part(r, 'box', { pos: [0, 0.44, 0], size: [2.4, 0.86, 0.6], mat: cab });
      k.part(r, 'box', { pos: [0, 0.9, 0.01], size: [2.44, 0.04, 0.64], mat: k.mat({ color: '#2b2b2b', roughness: 0.15, metalness: 0.1 }) });
      for (let i = 0; i < 4; i++) k.part(r, 'box', { pos: [-0.9 + i * 0.6, 0.75, 0.305], size: [0.2, 0.015, 0.02], mat: chrome(k) });
      k.part(r, 'box', { pos: [0.6, 0.915, 0.02], size: [0.5, 0.02, 0.4], mat: chrome(k) });
      k.part(r, 'cylinder', { pos: [0.6, 1.05, -0.2], size: [0.03, 0.28, 0.03], mat: chrome(k) });
    }
  },
  {
    id: 'fridge', name: 'Refrigerator', category: 'furniture', color: '#d9dcdf', size: [0.7, 1.85, 0.7],
    build: (k, r, c) => {
      const m = k.mat({ color: c, metalness: 0.8, roughness: 0.25 });
      k.part(r, 'rbox', { pos: [0, 0.925, 0], size: [0.7, 1.85, 0.7], mat: m });
      k.part(r, 'box', { pos: [0, 1.2, 0.352], size: [0.68, 0.01, 0.01], mat: black(k) });
      k.part(r, 'box', { pos: [-0.28, 1.5, 0.37], size: [0.025, 0.4, 0.03], mat: chrome(k) });
      k.part(r, 'box', { pos: [-0.28, 0.85, 0.37], size: [0.025, 0.5, 0.03], mat: chrome(k) });
    }
  },
  // ─────────── Vehicles ───────────
  { id: 'car', name: 'Sedan Car', category: 'vehicles', color: '#7a1f1f', size: [1.85, 1.45, 4.7], build: (k, r, c) => carBody(k, r, c, { len: 4.7, wid: 1.85, h: 1.1, cabinLen: 2.3, cabinH: 0.5, cabinZ: -0.2, wheelR: 0.33 }) },
  { id: 'suv', name: 'SUV', category: 'vehicles', color: '#2e3a46', size: [1.95, 1.75, 4.8], build: (k, r, c) => carBody(k, r, c, { len: 4.8, wid: 1.95, h: 1.35, cabinLen: 3.0, cabinH: 0.62, cabinZ: -0.35, wheelR: 0.38 }) },
  {
    id: 'police-car', name: 'Police Car', category: 'vehicles', color: '#f4f4f4', size: [1.85, 1.6, 4.8],
    build: (k, r, c) => {
      carBody(k, r, c, { len: 4.8, wid: 1.85, h: 1.1, cabinLen: 2.3, cabinH: 0.5, cabinZ: -0.2, wheelR: 0.33 });
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 0.935, 0.72, 0], size: [0.01, 0.35, 2.4], mat: k.mat({ color: '#0d2c6b', roughness: 0.3 }) });
      k.part(r, 'box', { pos: [0, 1.48, -0.2], size: [1.1, 0.1, 0.25], mat: black(k) });
      k.part(r, 'box', { pos: [-0.3, 1.52, -0.2], size: [0.45, 0.08, 0.2], mat: emissive(k, '#1e4cff', 4) });
      k.part(r, 'box', { pos: [0.3, 1.52, -0.2], size: [0.45, 0.08, 0.2], mat: emissive(k, '#ff1e1e', 4) });
    }
  },
  {
    id: 'ambulance', name: 'Ambulance', category: 'vehicles', color: '#f6f6f2', size: [2.1, 2.7, 6.0],
    build: (k, r, c) => {
      const paint = k.mat({ color: c, roughness: 0.35, clearcoat: 0.6 });
      k.part(r, 'rbox', { pos: [0, 1.45, -0.6], size: [2.1, 2.2, 4.0], mat: paint });
      k.part(r, 'rbox', { pos: [0, 1.0, 2.0], size: [2.0, 1.3, 1.5], mat: paint });
      k.part(r, 'box', { pos: [0, 1.4, 2.6], rot: [-20, 0, 0], size: [1.8, 0.6, 0.03], mat: glass(k) });
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 1.052, 1.4, -0.6], size: [0.01, 0.25, 3.9], mat: k.mat({ color: '#d41f1f', roughness: 0.4 }) });
      k.part(r, 'box', { pos: [0, 2.6, 1.3], size: [1.4, 0.1, 0.25], mat: emissive(k, '#ff2020', 4) });
      for (const sx of [-1, 1]) for (const z of [-1.9, 2.0]) wheel(k, r, sx * 0.92, 0.4, z, 0.4, 0.26);
    }
  },
  {
    id: 'truck', name: 'Box Truck', category: 'vehicles', color: '#d6d6d6', size: [2.4, 3.4, 7.5],
    build: (k, r, c) => {
      k.part(r, 'box', { pos: [0, 2.0, -1.0], size: [2.4, 2.6, 5.4], mat: k.mat({ color: c, roughness: 0.5 }) });
      k.part(r, 'rbox', { pos: [0, 1.4, 2.6], size: [2.3, 2.1, 1.8], mat: k.mat({ color: '#1f4e8c', roughness: 0.3, clearcoat: 0.5 }) });
      k.part(r, 'box', { pos: [0, 1.9, 3.51], size: [2.0, 0.8, 0.02], mat: glass(k) });
      k.part(r, 'box', { pos: [0, 0.6, 0.3], size: [1.2, 0.3, 7.2], mat: black(k) });
      for (const sx of [-1, 1]) for (const z of [-2.8, -1.6, 2.6]) wheel(k, r, sx * 1.0, 0.5, z, 0.5, 0.3);
    }
  },
  {
    id: 'bus', name: 'City Bus', category: 'vehicles', color: '#e8b42a', size: [2.55, 3.1, 12],
    build: (k, r, c) => {
      k.part(r, 'rbox', { pos: [0, 1.75, 0], size: [2.55, 2.7, 12], mat: k.mat({ color: c, roughness: 0.35, clearcoat: 0.5 }) });
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 1.28, 2.2, 0], size: [0.02, 1.0, 11], mat: glass(k) });
      k.part(r, 'box', { pos: [0, 2.0, 6.01], size: [2.3, 1.6, 0.02], mat: glass(k) });
      k.part(r, 'box', { pos: [0, 2.85, 6.02], size: [1.6, 0.25, 0.02], mat: emissive(k, '#ffb020', 2) });
      for (const sx of [-1, 1]) for (const z of [-3.8, 4.0]) wheel(k, r, sx * 1.1, 0.5, z, 0.5, 0.3);
    }
  },
  {
    id: 'motorcycle', name: 'Motorcycle', category: 'vehicles', color: '#202020', size: [0.8, 1.15, 2.1],
    build: (k, r, c) => {
      const paint = k.mat({ color: c, metalness: 0.6, roughness: 0.25, clearcoat: 1 });
      for (const z of [-0.72, 0.72]) k.part(r, 'torus', { pos: [0, 0.32, z], rot: [0, 0, 90], size: [0.62, 0.62, 0.62], mat: rubber(k) });
      k.part(r, 'rbox', { pos: [0, 0.7, 0.1], rot: [8, 0, 0], size: [0.32, 0.28, 0.6], mat: paint });
      k.part(r, 'rbox', { pos: [0, 0.78, -0.35], size: [0.3, 0.1, 0.55], mat: black(k) });
      k.part(r, 'box', { pos: [0, 0.48, 0], size: [0.28, 0.32, 0.5], mat: metal(k) });
      k.strut(r, [0, 0.32, 0.72], [0, 1.0, 0.5], 0.05, chrome(k));
      k.part(r, 'box', { pos: [0, 1.02, 0.5], size: [0.75, 0.03, 0.03], mat: black(k) });
      k.part(r, 'sphere', { pos: [0, 0.9, 0.62], size: [0.18, 0.18, 0.12], mat: emissive(k, '#fff4dc', 3) });
    }
  },
  {
    id: 'military-vehicle', name: 'Military Utility Vehicle', category: 'vehicles', color: '#4f5634', size: [2.2, 1.9, 4.6],
    build: (k, r, c) => {
      const paint = k.mat({ color: c, roughness: 0.85 });
      k.part(r, 'box', { pos: [0, 1.0, 0], size: [2.2, 0.9, 4.6], mat: paint });
      k.part(r, 'box', { pos: [0, 1.65, -0.4], size: [2.0, 0.6, 2.2], mat: paint });
      k.part(r, 'box', { pos: [0, 1.65, 0.72], rot: [-25, 0, 0], size: [1.8, 0.5, 0.02], mat: glass(k) });
      for (const sx of [-1, 1]) for (const z of [-1.5, 1.5]) wheel(k, r, sx * 1.0, 0.45, z, 0.45, 0.35);
    }
  },
  {
    id: 'helicopter', name: 'Helicopter', category: 'vehicles', color: '#26323b', size: [3, 3.2, 12],
    build: (k, r, c) => {
      const paint = k.mat({ color: c, roughness: 0.4, clearcoat: 0.5 });
      k.part(r, 'sphere', { pos: [0, 1.6, 0.8], size: [2.2, 2.0, 4.2], mat: paint });
      k.part(r, 'sphere', { pos: [0, 1.75, 2.2], size: [1.6, 1.3, 1.6], mat: glass(k) });
      k.strut(r, [0, 1.8, -1.0], [0, 2.1, -6.0], 0.35, paint, 'capsule');
      k.part(r, 'box', { pos: [0.2, 2.5, -5.9], size: [0.05, 1.0, 0.6], mat: paint });
      k.part(r, 'cylinder', { pos: [0, 2.75, 0.6], size: [0.25, 0.4, 0.25], mat: metal(k) });
      for (let i = 0; i < 4; i++) k.part(r, 'box', { pos: [0, 2.95, 0.6], rot: [0, i * 45, 0], size: [0.25, 0.04, 11], mat: black(k) });
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 0.9, 0.1, 0.6], size: [0.08, 0.08, 3.2], mat: metal(k) });
      for (const s of [-1, 1]) for (const z of [-0.4, 1.6]) k.strut(r, [s * 0.9, 0.1, z], [s * 0.6, 0.8, z], 0.06, metal(k));
    }
  },
  {
    id: 'aircraft', name: 'Light Aircraft', category: 'vehicles', color: '#f1f1f1', size: [11, 2.7, 8.3],
    build: (k, r, c) => {
      const paint = k.mat({ color: c, roughness: 0.3, clearcoat: 0.6 });
      k.strut(r, [0, 1.4, 2.8], [0, 1.6, -4.0], 1.1, paint, 'capsule');
      k.part(r, 'box', { pos: [0, 2.2, 0.5], size: [11, 0.12, 1.5], mat: paint });
      k.part(r, 'box', { pos: [0, 1.7, -3.7], size: [3.4, 0.08, 0.9], mat: paint });
      k.part(r, 'box', { pos: [0, 2.3, -3.8], size: [0.08, 1.2, 1.0], mat: paint });
      k.part(r, 'box', { pos: [0, 1.95, 1.4], rot: [-30, 0, 0], size: [0.95, 0.5, 0.02], mat: glass(k) });
      k.part(r, 'box', { pos: [0, 1.4, 3.42], size: [1.9, 0.1, 0.06], mat: black(k) });
      for (const s of [-1, 1]) wheel(k, r, s * 1.1, 0.3, 1.0, 0.3, 0.15);
      wheel(k, r, 0.01, 0.22, -3.3, 0.18, 0.1);
    }
  },
  // ─────────── Film production ───────────
  {
    id: 'cinema-camera-prop', name: 'Cinema Camera on Tripod', category: 'production', color: '#2a2b2e', size: [0.8, 1.6, 0.8],
    build: (k, r, c) => {
      tripodLegs(k, r, 1.25, 0.55);
      k.part(r, 'cylinder', { pos: [0, 1.3, 0], size: [0.16, 0.12, 0.16], mat: black(k) });
      const body = k.mat({ color: c, roughness: 0.5, metalness: 0.3 });
      k.part(r, 'rbox', { pos: [0, 1.48, -0.05], size: [0.16, 0.18, 0.28], mat: body });
      k.part(r, 'cylinder', { pos: [0, 1.48, 0.17], rot: [90, 0, 0], size: [0.11, 0.18, 0.11], mat: black(k) });
      k.part(r, 'box', { pos: [0, 1.48, 0.3], size: [0.24, 0.17, 0.1], mat: black(k) });
    }
  },
  { id: 'tripod', name: 'Tripod', category: 'production', color: '#1d1e20', size: [0.7, 1.4, 0.7], build: (k, r) => { tripodLegs(k, r, 1.35, 0.5); k.part(r, 'cylinder', { pos: [0, 1.38, 0], size: [0.15, 0.08, 0.15], mat: black(k) }); k.strut(r, [0, 1.4, 0], [0, 1.3, -0.5], 0.025, black(k)); } },
  {
    id: 'dolly', name: 'Camera Dolly + Track', category: 'production', color: '#3a3d42', size: [1.0, 1.2, 4.0],
    build: (k, r, c) => {
      for (const s of [-1, 1]) k.part(r, 'cylinder', { pos: [s * 0.31, 0.04, 0], rot: [90, 0, 0], size: [0.04, 4, 0.04], mat: chrome(k) });
      for (let i = 0; i < 6; i++) k.part(r, 'box', { pos: [0, 0.01, -1.8 + i * 0.72], size: [0.8, 0.03, 0.08], mat: k.mat({ color: '#5a3d28', map: 'wood' }) });
      k.part(r, 'box', { pos: [0, 0.18, 0], size: [0.7, 0.12, 0.9], mat: k.mat({ color: c, metalness: 0.5, roughness: 0.4 }) });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.part(r, 'cylinder', { pos: [sx * 0.31, 0.1, sz * 0.38], rot: [0, 0, 90], size: [0.1, 0.06, 0.1], mat: black(k) });
      k.part(r, 'cylinder', { pos: [0, 0.6, 0], size: [0.12, 0.75, 0.12], mat: metal(k) });
      k.part(r, 'box', { pos: [0, 0.3, -0.4], size: [0.4, 0.06, 0.3], mat: black(k) });
    }
  },
  {
    id: 'slider', name: 'Camera Slider', category: 'production', color: '#2b2c2f', size: [0.3, 0.9, 1.2],
    build: (k, r, c) => {
      tripodLegs(k, r, 0.75, 0.35);
      for (const s of [-1, 1]) k.part(r, 'cylinder', { pos: [s * 0.04, 0.8, 0], rot: [90, 0, 0], size: [0.025, 1.2, 0.025], mat: chrome(k) });
      k.part(r, 'box', { pos: [0, 0.83, 0.2], size: [0.14, 0.04, 0.14], mat: k.mat({ color: c, metalness: 0.5 }) });
    }
  },
  {
    id: 'jib', name: 'Jib Arm', category: 'production', color: '#3c3f44', size: [0.8, 2.2, 3.5],
    build: (k, r, c) => {
      tripodLegs(k, r, 1.3, 0.6);
      const m = k.mat({ color: c, metalness: 0.6, roughness: 0.35 });
      k.strut(r, [0, 1.4, -1.0], [0, 2.0, 2.2], 0.08, m, 'box');
      k.part(r, 'box', { pos: [0, 1.2, -1.05], size: [0.2, 0.35, 0.2], mat: metal(k, '#555') });
      k.part(r, 'rbox', { pos: [0, 1.9, 2.25], size: [0.15, 0.16, 0.26], mat: black(k) });
    }
  },
  {
    id: 'crane', name: 'Camera Crane', category: 'production', color: '#e0e2e5', size: [2.0, 3.5, 7.0],
    build: (k, r, c) => {
      const m = k.mat({ color: c, metalness: 0.7, roughness: 0.3 });
      k.part(r, 'box', { pos: [0, 0.25, 0], size: [1.4, 0.3, 1.8], mat: metal(k, '#333') });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) wheel(k, r, sx * 0.75, 0.18, sz * 0.7, 0.18, 0.12);
      k.part(r, 'cylinder', { pos: [0, 1.2, 0], size: [0.25, 1.7, 0.25], mat: m });
      k.strut(r, [0, 2.1, -2.0], [0, 3.3, 4.5], 0.15, m, 'box');
      k.part(r, 'box', { pos: [0, 1.9, -2.2], size: [0.5, 0.6, 0.5], mat: metal(k, '#444') });
      k.part(r, 'rbox', { pos: [0, 3.0, 4.6], size: [0.25, 0.3, 0.4], mat: black(k) });
    }
  },
  {
    id: 'steadicam', name: 'Steadicam Rig', category: 'production', color: '#1e1f22', size: [0.6, 1.6, 0.6],
    build: (k, r) => {
      k.part(r, 'cylinder', { pos: [0, 0.95, 0], size: [0.035, 1.1, 0.035], mat: chrome(k) });
      k.part(r, 'rbox', { pos: [0, 1.55, 0], size: [0.15, 0.16, 0.28], mat: black(k) });
      k.part(r, 'box', { pos: [0, 0.38, 0], size: [0.18, 0.1, 0.2], mat: black(k) });
      k.part(r, 'box', { pos: [0, 0.45, 0.12], size: [0.17, 0.12, 0.02], mat: emissive(k, '#6aa5ff', 0.6) });
      k.strut(r, [0, 1.1, 0], [0.3, 1.0, -0.15], 0.04, metal(k), 'box');
    }
  },
  {
    id: 'monitor-cart', name: 'Video Village Monitor', category: 'production', color: '#1b1b1c', size: [0.7, 1.6, 0.6],
    build: (k, r, c) => {
      tripodLegs(k, r, 1.2, 0.4, metal(k, '#555'));
      k.part(r, 'cylinder', { pos: [0, 1.3, 0], size: [0.03, 0.3, 0.03], mat: metal(k) });
      k.part(r, 'rbox', { pos: [0, 1.6, 0], size: [0.62, 0.38, 0.06], mat: k.mat({ color: c, roughness: 0.6 }) });
      k.part(r, 'box', { pos: [0, 1.6, 0.032], size: [0.56, 0.32, 0.005], mat: emissive(k, '#5d86c9', 0.9), shadows: false });
    }
  },
  {
    id: 'c-stand', name: 'C-Stand', category: 'production', color: '#a7a9ac', size: [0.9, 2.4, 0.9],
    build: (k, r, c) => {
      const m = metal(k, c, 0.35);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        k.strut(r, [0, 0.35 - i * 0.08, 0], [Math.sin(a) * 0.45, 0.02, Math.cos(a) * 0.45], 0.022, m);
      }
      k.part(r, 'cylinder', { pos: [0, 1.15, 0], size: [0.035, 2.2, 0.035], mat: m });
      k.part(r, 'cylinder', { pos: [0, 2.2, 0], size: [0.08, 0.08, 0.08], mat: black(k) });
      k.strut(r, [-0.2, 2.2, 0], [1.0, 2.25, 0], 0.025, m);
    }
  },
  {
    id: 'light-stand', name: 'Light Stand', category: 'production', color: '#2a2a2a', size: [0.8, 2.6, 0.8],
    build: (k, r, c) => {
      tripodLegs(k, r, 0.6, 0.45, metal(k, c, 0.5));
      k.part(r, 'cylinder', { pos: [0, 1.5, 0], size: [0.035, 2.0, 0.035], mat: metal(k, c, 0.4) });
    }
  },
  {
    id: 'softbox-stand', name: 'Softbox on Stand', category: 'production', color: '#ffffff', size: [0.9, 2.3, 0.9],
    build: (k, r) => {
      tripodLegs(k, r, 0.6, 0.45);
      k.part(r, 'cylinder', { pos: [0, 1.2, 0], size: [0.035, 1.4, 0.035], mat: metal(k, '#333') });
      k.part(r, 'cone', { pos: [0, 1.95, -0.05], rot: [-90, 0, 0], size: [0.9, 0.5, 0.9], mat: black(k) });
      k.part(r, 'cylinder', { pos: [0, 1.95, 0.21], rot: [90, 0, 0], size: [0.88, 0.01, 0.88], mat: emissive(k, '#ffffff', 1.5), shadows: false });
    }
  },
  {
    id: 'reflector', name: 'Reflector 5-in-1', category: 'production', color: '#e8e8e8', size: [1.1, 2.0, 0.5],
    build: (k, r, c) => {
      tripodLegs(k, r, 0.6, 0.4);
      k.part(r, 'cylinder', { pos: [0, 1.0, 0], size: [0.03, 0.9, 0.03], mat: metal(k) });
      k.part(r, 'cylinder', { pos: [0, 1.55, 0], rot: [80, 0, 0], size: [1.05, 0.01, 1.05], mat: k.mat({ color: c, metalness: 0.8, roughness: 0.4, twoSided: true }) });
    }
  },
  {
    id: 'flag', name: 'Floppy Flag', category: 'production', color: '#111111', size: [1.2, 2.2, 0.8],
    build: (k, r, c) => {
      tripodLegs(k, r, 0.4, 0.45, metal(k));
      k.part(r, 'cylinder', { pos: [0, 1.0, 0], size: [0.03, 1.8, 0.03], mat: metal(k) });
      k.part(r, 'box', { pos: [0.45, 1.75, 0], size: [1.2, 0.9, 0.01], mat: k.mat({ color: c, roughness: 1, twoSided: true }) });
    }
  },
  {
    id: 'sandbag', name: 'Sandbag', category: 'production', color: '#5e5a3a', size: [0.5, 0.15, 0.25],
    build: (k, r, c) => {
      const m = k.mat({ color: c, roughness: 1, map: 'fabric' });
      for (const s of [-1, 1]) k.part(r, 'capsule', { pos: [s * 0.13, 0.07, 0], rot: [0, 0, 90], size: [0.15, 0.3, 0.2], mat: m });
      k.part(r, 'torus', { pos: [0, 0.16, 0], rot: [90, 0, 0], size: [0.12, 0.05, 0.12], mat: black(k) });
    }
  },
  {
    id: 'green-screen', name: 'Green Screen Cyclorama', category: 'production', color: '#2fa84f', size: [6, 4, 4],
    build: (k, r, c) => {
      const m = k.mat({ color: c, roughness: 0.95, twoSided: true });
      k.part(r, 'box', { pos: [0, 0.005, 0.5], size: [6, 0.01, 3], mat: m });
      k.part(r, 'box', { pos: [0, 2.0, -2.0], size: [6, 4, 0.02], mat: m });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * 90;
        const rr = 1;
        const y = rr - Math.cos((a * Math.PI) / 180) * rr;
        const z = -1.0 - Math.sin((a * Math.PI) / 180) * rr;
        k.part(r, 'box', { pos: [0, y + 0.01, z], rot: [a, 0, 0], size: [6, 0.02, 0.28], mat: m });
      }
    }
  },
  // ─────────── Everyday ───────────
  { id: 'smartphone', name: 'Smartphone', category: 'everyday', color: '#111', size: [0.075, 0.008, 0.155], build: (k, r, c) => { k.part(r, 'rbox', { pos: [0, 0.004, 0], size: [0.075, 0.008, 0.155], mat: k.mat({ color: c, roughness: 0.2, metalness: 0.5 }) }); k.part(r, 'box', { pos: [0, 0.0085, 0], size: [0.068, 0.001, 0.145], mat: emissive(k, '#30425e', 0.8) }); } },
  {
    id: 'laptop', name: 'Laptop', category: 'everyday', color: '#b5b8bc', size: [0.32, 0.22, 0.22],
    build: (k, r, c) => {
      const m = k.mat({ color: c, metalness: 0.9, roughness: 0.3 });
      k.part(r, 'box', { pos: [0, 0.008, 0], size: [0.32, 0.016, 0.22], mat: m });
      k.part(r, 'box', { pos: [0, 0.017, 0.02], size: [0.28, 0.002, 0.1], mat: black(k) });
      const lid = k.part(r, 'box', { pos: [0, 0.11, -0.13], rot: [-15, 0, 0], size: [0.32, 0.21, 0.008], mat: m });
      k.part(lid, 'box', { pos: [0, 0, 0.6], size: [0.9, 0.88, 0.2], mat: emissive(k, '#7aa7e0', 1) });
    }
  },
  {
    id: 'television', name: 'Television 65"', category: 'everyday', color: '#0d0d0e', size: [1.45, 0.95, 0.3],
    build: (k, r, c) => {
      k.part(r, 'box', { pos: [0, 0.6, 0], size: [1.45, 0.84, 0.04], mat: k.mat({ color: c, roughness: 0.3 }) });
      k.part(r, 'box', { pos: [0, 0.6, 0.021], size: [1.42, 0.8, 0.002], mat: emissive(k, '#25344f', 0.6), shadows: false });
      k.part(r, 'box', { pos: [0, 0.09, 0], size: [0.04, 0.18, 0.04], mat: black(k) });
      k.part(r, 'box', { pos: [0, 0.01, 0], size: [0.4, 0.02, 0.25], mat: black(k) });
    }
  },
  { id: 'bottle', name: 'Bottle', category: 'everyday', color: '#2f6b3f', size: [0.08, 0.3, 0.08], build: (k, r, c) => { const g = k.mat({ color: c, roughness: 0.05, opacity: 0.7 }); k.part(r, 'cylinder', { pos: [0, 0.1, 0], size: [0.075, 0.2, 0.075], mat: g }); k.part(r, 'cone', { pos: [0, 0.24, 0], size: [0.075, 0.08, 0.075], mat: g }); k.part(r, 'cylinder', { pos: [0, 0.29, 0], size: [0.025, 0.04, 0.025], mat: g }); } },
  { id: 'cup', name: 'Coffee Cup', category: 'everyday', color: '#f4f2ee', size: [0.12, 0.1, 0.09], build: (k, r, c) => { const m = k.mat({ color: c, roughness: 0.2 }); k.part(r, 'cylinder', { pos: [0, 0.045, 0], size: [0.085, 0.09, 0.085], mat: m }); k.part(r, 'torus', { pos: [0.05, 0.05, 0], rot: [90, 0, 0], size: [0.05, 0.05, 0.05], mat: m }); k.part(r, 'cylinder', { pos: [0, 0.086, 0], size: [0.075, 0.002, 0.075], mat: k.mat({ color: '#3b2314', roughness: 0.1 }) }); } },
  { id: 'book', name: 'Book', category: 'everyday', color: '#7d2b2b', size: [0.16, 0.04, 0.24], build: (k, r, c) => { k.part(r, 'box', { pos: [0, 0.02, 0], size: [0.16, 0.04, 0.24], mat: k.mat({ color: c, roughness: 0.7 }) }); k.part(r, 'box', { pos: [0.004, 0.02, 0], size: [0.155, 0.034, 0.232], mat: k.mat({ color: '#f1ead8', roughness: 0.9 }) }); } },
  { id: 'bag', name: 'Duffel Bag', category: 'everyday', color: '#2d3a2a', size: [0.6, 0.32, 0.3], build: (k, r, c) => { const m = k.mat({ color: c, roughness: 0.9, map: 'fabric' }); k.part(r, 'capsule', { pos: [0, 0.15, 0], rot: [0, 0, 90], size: [0.3, 0.6, 0.3], mat: m }); k.part(r, 'torus', { pos: [0, 0.3, 0], rot: [0, 0, 0], size: [0.25, 0.25, 0.06], mat: black(k) }); } },
  { id: 'toolbox', name: 'Toolbox', category: 'everyday', color: '#c62f24', size: [0.5, 0.3, 0.22], build: (k, r, c) => { const m = k.mat({ color: c, roughness: 0.35, metalness: 0.4 }); k.part(r, 'box', { pos: [0, 0.12, 0], size: [0.5, 0.24, 0.22], mat: m }); k.part(r, 'box', { pos: [0, 0.27, 0], size: [0.3, 0.03, 0.03], mat: black(k) }); } },
  {
    id: 'clothes-rack', name: 'Clothing Rack', category: 'everyday', color: '#9fa3a8', size: [1.4, 1.6, 0.5],
    build: (k, r, c) => {
      const m = metal(k, c, 0.3);
      for (const s of [-1, 1]) { k.part(r, 'cylinder', { pos: [s * 0.68, 0.8, 0], size: [0.03, 1.6, 0.03], mat: m }); k.part(r, 'box', { pos: [s * 0.68, 0.02, 0], size: [0.04, 0.04, 0.5], mat: m }); }
      k.part(r, 'cylinder', { pos: [0, 1.58, 0], rot: [0, 0, 90], size: [0.03, 1.36, 0.03], mat: m });
      const cols = ['#203a5a', '#8a3b2b', '#e1d8c4', '#2c2c2c', '#5b6b3a'];
      for (let i = 0; i < 9; i++) k.part(r, 'box', { pos: [-0.55 + i * 0.14, 1.15, 0], size: [0.04, 0.8, 0.45], mat: k.mat({ color: cols[i % 5], roughness: 0.95, map: 'fabric' }) });
    }
  },
  { id: 'stove', name: 'Kitchen Stove', category: 'everyday', color: '#e4e4e4', size: [0.76, 0.92, 0.65], build: (k, r, c) => { k.part(r, 'box', { pos: [0, 0.45, 0], size: [0.76, 0.9, 0.65], mat: k.mat({ color: c, metalness: 0.6, roughness: 0.3 }) }); k.part(r, 'box', { pos: [0, 0.91, 0], size: [0.74, 0.02, 0.6], mat: black(k) }); for (const x of [-0.18, 0.18]) for (const z of [-0.14, 0.14]) k.part(r, 'torus', { pos: [x, 0.925, z], size: [0.18, 0.04, 0.18], mat: metal(k, '#333') }); k.part(r, 'box', { pos: [0, 0.45, 0.33], size: [0.6, 0.35, 0.01], mat: glass(k) }); } },
  // ─────────── Special ───────────
  { id: 'prop-rifle', name: 'Prop Rifle (replica)', category: 'special', color: '#232323', size: [0.08, 0.25, 0.95], build: (k, r, c) => { const m = k.mat({ color: c, roughness: 0.6, metalness: 0.4 }); k.part(r, 'box', { pos: [0, 0.12, 0], size: [0.05, 0.08, 0.5], mat: m }); k.part(r, 'cylinder', { pos: [0, 0.14, 0.42], rot: [90, 0, 0], size: [0.025, 0.4, 0.025], mat: m }); k.part(r, 'box', { pos: [0, 0.1, -0.35], size: [0.045, 0.12, 0.25], mat: k.mat({ color: '#4a3424', map: 'wood' }) }); k.part(r, 'box', { pos: [0, 0.04, 0.05], rot: [15, 0, 0], size: [0.035, 0.12, 0.05], mat: m }); } },
  { id: 'prop-pistol', name: 'Prop Pistol (replica)', category: 'special', color: '#1c1c1c', size: [0.04, 0.14, 0.2], build: (k, r, c) => { const m = k.mat({ color: c, roughness: 0.5, metalness: 0.6 }); k.part(r, 'box', { pos: [0, 0.1, 0.02], size: [0.03, 0.035, 0.19], mat: m }); k.part(r, 'box', { pos: [0, 0.05, -0.05], rot: [-15, 0, 0], size: [0.028, 0.1, 0.04], mat: m }); } },
  {
    id: 'hospital-bed', name: 'Hospital Bed', category: 'special', color: '#dfe7ec', size: [1.0, 1.0, 2.15],
    build: (k, r, c) => {
      const m = metal(k, '#c8cdd2', 0.3);
      k.part(r, 'box', { pos: [0, 0.55, 0], size: [0.95, 0.08, 2.05], mat: m });
      k.part(r, 'rbox', { pos: [0, 0.65, 0], size: [0.9, 0.14, 1.95], mat: k.mat({ color: c, roughness: 0.9 }) });
      k.part(r, 'rbox', { pos: [0, 0.78, -0.75], rot: [-30, 0, 0], size: [0.9, 0.1, 0.6], mat: k.mat({ color: '#ffffff', roughness: 0.9 }) });
      for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 0.5, 0.85, 0.2], size: [0.03, 0.25, 1.0], mat: m });
      for (const z of [-1, 1]) k.part(r, 'box', { pos: [0, 0.85, z * 1.03], size: [1.0, 0.6, 0.05], mat: m });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { k.part(r, 'cylinder', { pos: [sx * 0.42, 0.3, sz * 0.92], size: [0.04, 0.5, 0.04], mat: m }); k.part(r, 'sphere', { pos: [sx * 0.42, 0.05, sz * 0.92], size: [0.1, 0.1, 0.1], mat: rubber(k) }); }
    }
  },
  { id: 'iv-stand', name: 'IV Stand', category: 'special', color: '#c8cdd2', size: [0.5, 2.0, 0.5], build: (k, r, c) => { const m = metal(k, c, 0.25); for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2; k.strut(r, [0, 0.08, 0], [Math.sin(a) * 0.25, 0.04, Math.cos(a) * 0.25], 0.02, m); } k.part(r, 'cylinder', { pos: [0, 1.0, 0], size: [0.02, 1.9, 0.02], mat: m }); k.part(r, 'box', { pos: [0, 1.95, 0], size: [0.3, 0.015, 0.015], mat: m }); k.part(r, 'rbox', { pos: [0.12, 1.75, 0], size: [0.1, 0.2, 0.04], mat: k.mat({ color: '#e9f3f7', opacity: 0.6, roughness: 0.1 }) }); } },
  { id: 'microscope', name: 'Lab Microscope', category: 'special', color: '#eaeaea', size: [0.25, 0.4, 0.3], build: (k, r, c) => { const m = k.mat({ color: c, roughness: 0.4 }); k.part(r, 'box', { pos: [0, 0.02, 0], size: [0.2, 0.04, 0.26], mat: m }); k.strut(r, [0, 0.04, -0.09], [0, 0.3, -0.04], 0.05, m, 'box'); k.part(r, 'box', { pos: [0, 0.13, 0.02], size: [0.15, 0.015, 0.13], mat: black(k) }); k.strut(r, [0, 0.2, 0.02], [0, 0.38, -0.06], 0.04, black(k)); } },
  { id: 'generator', name: 'Industrial Generator', category: 'special', color: '#d9a41c', size: [1.6, 1.3, 0.9], build: (k, r, c) => { k.part(r, 'box', { pos: [0, 0.65, 0], size: [1.6, 1.1, 0.9], mat: k.mat({ color: c, roughness: 0.5, metalness: 0.3 }) }); k.part(r, 'box', { pos: [0, 0.06, 0], size: [1.7, 0.12, 1.0], mat: metal(k, '#333') }); for (let i = 0; i < 6; i++) k.part(r, 'box', { pos: [0.4, 0.4 + i * 0.1, 0.455], size: [0.6, 0.03, 0.01], mat: black(k) }); k.part(r, 'cylinder', { pos: [-0.6, 1.35, 0], size: [0.1, 0.3, 0.1], mat: metal(k, '#555') }); } },
  { id: 'scifi-pod', name: 'Sci-Fi Cryo Pod', category: 'special', color: '#c9d3dc', size: [1.0, 2.2, 1.0], build: (k, r, c) => { const m = k.mat({ color: c, metalness: 0.8, roughness: 0.3 }); k.part(r, 'cylinder', { pos: [0, 0.1, 0], size: [1.1, 0.2, 1.1], mat: m }); k.part(r, 'capsule', { pos: [0, 1.15, 0], size: [0.9, 2.0, 0.9], mat: k.mat({ color: '#7fdcff', opacity: 0.35, roughness: 0.05 }) }); k.part(r, 'torus', { pos: [0, 0.3, 0], size: [0.95, 0.1, 0.95], mat: emissive(k, '#20d4ff', 3) }); k.part(r, 'cylinder', { pos: [0, 2.2, 0], size: [0.9, 0.12, 0.9], mat: m }); } },
  { id: 'treasure-chest', name: 'Treasure Chest', category: 'special', color: '#6b4524', size: [0.8, 0.6, 0.5], build: (k, r, c) => { const w = k.mat({ color: c, map: 'wood', roughness: 0.6 }); const g = k.mat({ color: '#d4a537', metalness: 1, roughness: 0.3 }); k.part(r, 'box', { pos: [0, 0.2, 0], size: [0.8, 0.4, 0.5], mat: w }); k.part(r, 'cylinder', { pos: [0, 0.4, 0], rot: [0, 0, 90], size: [0.5, 0.8, 0.3], mat: w }); for (const x of [-0.3, 0.3]) k.part(r, 'box', { pos: [x, 0.3, 0], size: [0.05, 0.62, 0.52], mat: g }); k.part(r, 'box', { pos: [0, 0.36, 0.255], size: [0.08, 0.1, 0.02], mat: g }); } },
  { id: 'crystal', name: 'Magic Crystal', category: 'special', color: '#9b6bff', size: [0.6, 1.4, 0.6], build: (k, r, c) => { const m = k.mat({ color: c, emissive: c, emissiveIntensity: 1.5, roughness: 0.1, opacity: 0.85 }); k.part(r, 'cone', { pos: [0, 0.75, 0], size: [0.4, 1.0, 0.4], mat: m }); k.part(r, 'cone', { pos: [0, 0.15, 0], rot: [180, 0, 0], size: [0.4, 0.3, 0.4], mat: m }); k.part(r, 'cone', { pos: [0.22, 0.4, 0.1], rot: [0, 0, -25], size: [0.18, 0.6, 0.18], mat: m }); k.part(r, 'sphere', { pos: [0, 0.02, 0], size: [0.6, 0.1, 0.6], mat: k.mat({ color: '#555', map: 'rock' }) }); } },
  // ─────────── Practical effects (particles) ───────────
  {
    id: 'fx-campfire', name: 'Campfire (fire FX + light)', category: 'special', color: '#5a3b22', size: [1.0, 1.2, 1.0],
    build: (k, r, c) => {
      const wood = k.mat({ color: c, map: 'wood', roughness: 0.8 });
      const stone = k.mat({ color: '#6b6b66', map: 'rock', roughness: 0.9 });
      for (let i = 0; i < 9; i++) { const a = (i / 9) * Math.PI * 2; k.part(r, 'sphere', { pos: [Math.sin(a) * 0.45, 0.06, Math.cos(a) * 0.45], size: [0.2, 0.14, 0.18], mat: stone }); }
      for (let i = 0; i < 4; i++) k.part(r, 'cylinder', { pos: [0, 0.12, 0], rot: [62, i * 45, 0], size: [0.08, 0.6, 0.08], mat: wood });
      k.part(r, 'sphere', { pos: [0, 0.05, 0], size: [0.32, 0.06, 0.32], mat: k.mat({ color: '#ff5a14', emissive: '#ff5a14', emissiveIntensity: 3, roughness: 0.9 }) });
      addFx(k, r, 'fire', [0, 0.12, 0], 1);
      addFx(k, r, 'embers', [0, 0.2, 0], 1);
      addFx(k, r, 'smoke', [0, 1.1, 0], 0.6);
      addFireLight(k, r, [0, 0.45, 0], 1500);
    }
  },
  {
    id: 'fx-fire-barrel', name: 'Fire Barrel (fire FX + light)', category: 'special', color: '#4a4036', size: [0.6, 1.4, 0.6],
    build: (k, r, c) => {
      k.part(r, 'cylinder', { pos: [0, 0.45, 0], size: [0.58, 0.9, 0.58], mat: k.mat({ color: c, metalness: 0.7, roughness: 0.75 }) });
      for (const y of [0.15, 0.75]) k.part(r, 'torus', { pos: [0, y, 0], size: [0.6, 0.04, 0.6], mat: k.mat({ color: '#3a332c', metalness: 0.8, roughness: 0.6 }) });
      k.part(r, 'cylinder', { pos: [0, 0.89, 0], size: [0.52, 0.02, 0.52], mat: k.mat({ color: '#ff5a14', emissive: '#ff5a14', emissiveIntensity: 3, roughness: 0.9 }) });
      addFx(k, r, 'fire', [0, 0.95, 0], 0.9);
      addFx(k, r, 'embers', [0, 1.0, 0], 0.8);
      addFx(k, r, 'smoke', [0, 1.8, 0], 0.5);
      addFireLight(k, r, [0, 1.2, 0], 1200);
    }
  },
  {
    id: 'fx-smoke-machine', name: 'Smoke / Fog Machine (smoke FX)', category: 'production', color: '#1f2022', size: [0.5, 0.35, 0.7],
    build: (k, r, c) => {
      k.part(r, 'rbox', { pos: [0, 0.16, 0], size: [0.45, 0.3, 0.6], mat: k.mat({ color: c, roughness: 0.5, metalness: 0.3 }) });
      k.part(r, 'cylinder', { pos: [0, 0.2, 0.34], rot: [90, 0, 0], size: [0.07, 0.1, 0.07], mat: metal(k, '#777') });
      k.part(r, 'box', { pos: [0.12, 0.315, -0.1], size: [0.1, 0.03, 0.06], mat: emissive(k, '#38ff6a', 2) });
      const fx = addFx(k, r, 'smoke', [0, 0.25, 0.55], 0.7);
      fx.particlesystem!.velocityGraph = new CurveSet([[0, -0.1], [0, 0.05], [0, 0.8]]);
      fx.particlesystem!.velocityGraph2 = new CurveSet([[0, 0.1], [0, 0.25], [0, 1.6]]);
    }
  },
  {
    id: 'fx-steam-vent', name: 'Steam Vent (steam FX)', category: 'special', color: '#3d3f42', size: [0.6, 0.05, 0.6],
    build: (k, r, c) => {
      const m = metal(k, c, 0.5);
      k.part(r, 'box', { pos: [0, 0.01, 0], size: [0.6, 0.02, 0.6], mat: m });
      for (let i = -2; i <= 2; i++) k.part(r, 'box', { pos: [i * 0.11, 0.025, 0], size: [0.03, 0.01, 0.56], mat: black(k) });
      addFx(k, r, 'steam', [0, 0.05, 0], 1.2);
    }
  },
  // ─────────── Set construction ───────────
  { id: 'wall', name: 'Wall Flat 4m', category: 'set', color: '#d8d2c8', size: [4, 3, 0.15], build: (k, r, c) => k.part(r, 'box', { pos: [0, 1.5, 0], size: [4, 3, 0.15], mat: k.mat({ color: c, roughness: 0.9 }) }) },
  { id: 'wall-window', name: 'Wall with Window', category: 'set', color: '#d8d2c8', size: [4, 3, 0.15], build: (k, r, c) => { const m = k.mat({ color: c, roughness: 0.9 }); k.part(r, 'box', { pos: [0, 0.45, 0], size: [4, 0.9, 0.15], mat: m }); k.part(r, 'box', { pos: [0, 2.65, 0], size: [4, 0.7, 0.15], mat: m }); for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 1.4, 1.6, 0], size: [1.2, 1.4, 0.15], mat: m }); k.part(r, 'box', { pos: [0, 1.6, 0], size: [1.6, 1.4, 0.02], mat: glass(k) }); k.part(r, 'box', { pos: [0, 1.6, 0], size: [0.05, 1.4, 0.08], mat: k.mat({ color: '#f2f2f2' }) }); } },
  { id: 'wall-door', name: 'Wall with Door', category: 'set', color: '#d8d2c8', size: [4, 3, 0.15], build: (k, r, c) => { const m = k.mat({ color: c, roughness: 0.9 }); for (const s of [-1, 1]) k.part(r, 'box', { pos: [s * 1.25, 1.5, 0], size: [1.5, 3, 0.15], mat: m }); k.part(r, 'box', { pos: [0, 2.55, 0], size: [1.0, 0.9, 0.15], mat: m }); const d = k.part(r, 'box', { pos: [0.3, 1.05, 0.35], rot: [0, -70, 0], size: [0.9, 2.1, 0.04], mat: k.mat({ color: '#6b4a2f', map: 'wood' }) }); k.part(d, 'sphere', { pos: [0.4, 0, 1.2], size: [0.06, 0.03, 1.2], mat: chrome(k) }); } },
  { id: 'floor-tile', name: 'Floor Panel 4×4', category: 'set', color: '#a8a39a', size: [4, 0.02, 4], build: (k, r, c) => k.part(r, 'box', { pos: [0, 0.01, 0], size: [4, 0.02, 4], mat: k.mat({ color: c, roughness: 0.6, map: 'tiles', tiling: 4 }) }) },
  { id: 'stairs', name: 'Stairs', category: 'set', color: '#9c9890', size: [1.2, 2.4, 3.6], build: (k, r, c) => { const m = k.mat({ color: c, map: 'concrete' }); for (let i = 0; i < 14; i++) k.part(r, 'box', { pos: [0, 0.085 + i * 0.17, -1.7 + i * 0.26 + 0.13], size: [1.2, 0.17 * (i + 1), 0.26], mat: m }); } },
  { id: 'pillar', name: 'Column', category: 'set', color: '#e6e1d6', size: [0.5, 3.5, 0.5], build: (k, r, c) => { const m = k.mat({ color: c, map: 'concrete', roughness: 0.8 }); k.part(r, 'cylinder', { pos: [0, 1.75, 0], size: [0.4, 3.3, 0.4], mat: m }); k.part(r, 'box', { pos: [0, 0.08, 0], size: [0.55, 0.16, 0.55], mat: m }); k.part(r, 'box', { pos: [0, 3.42, 0], size: [0.55, 0.16, 0.55], mat: m }); } },
  { id: 'platform', name: 'Riser Platform', category: 'set', color: '#3c3c3c', size: [2.4, 0.4, 1.2], build: (k, r, c) => k.part(r, 'box', { pos: [0, 0.2, 0], size: [2.4, 0.4, 1.2], mat: k.mat({ color: c, roughness: 0.8, map: 'carpet' }) }) },
  // stage rigging: aluminium box truss (merged meshes, one draw call each)
  { id: 'truss-span', name: 'Box truss 4 m (30 cm)', category: 'set', color: '#c9ccd0', size: [4, 0.3, 0.3], build: (k, r, c) => { const m = new MeshMerger(); boxTruss(m, trussMat(k, c), [-2, 0.15, 0], [2, 0.15, 0]); m.build(k.device, r, 'truss'); } },
  { id: 'truss-tower', name: 'Truss tower 5 m', category: 'set', color: '#c9ccd0', size: [0.8, 5, 0.8], build: (k, r, c) => { const m = new MeshMerger(); trussTower(m, k, trussMat(k, c), 0, 5); m.build(k.device, r, 'truss'); } },
  { id: 'truss-goalpost', name: 'Truss goalpost 8 × 5 m', category: 'set', color: '#c9ccd0', size: [8.8, 5.2, 0.8], build: (k, r, c) => { const m = new MeshMerger(); const mt = trussMat(k, c); for (const x of [-4, 4]) trussTower(m, k, mt, x, 4.85); boxTruss(m, mt, [-4.15, 5.0, 0], [4.15, 5.0, 0]); m.build(k.device, r, 'truss'); }, colliders: [[-4, 2.5, 0, 0.8, 5, 0.8], [4, 2.5, 0, 0.8, 5, 0.8], [0, 5, 0, 8.3, 0.3, 0.3]] },
  { id: 'stage-deck', name: 'Stage deck 8 × 4 m', category: 'set', color: '#1d1d20', size: [8, 0.8, 4], build: (k, r, c) => { k.part(r, 'box', { pos: [0, 0.39, 0], size: [8, 0.78, 4], mat: k.mat({ color: '#111113', roughness: 0.9 }) }); k.part(r, 'box', { pos: [0, 0.79, 0], size: [8.02, 0.02, 4.02], mat: k.mat({ color: c, roughness: 0.55 }) }); } },
  { id: 'apple-box', name: 'Apple Box (Full)', category: 'set', color: '#b88a5a', size: [0.51, 0.2, 0.3], build: (k, r, c) => k.part(r, 'box', { pos: [0, 0.1, 0], size: [0.51, 0.2, 0.3], mat: k.mat({ color: c, map: 'wood' }) }) },
  { id: 'tree', name: 'Tree', category: 'set', color: '#3e6b2a', size: [3, 6, 3], build: (k, r, c) => { k.part(r, 'cylinder', { pos: [0, 1.5, 0], size: [0.3, 3, 0.3], mat: k.mat({ color: '#4b3621', map: 'wood' }) }); const leaf = k.mat({ color: c, roughness: 0.9 }); k.part(r, 'sphere', { pos: [0, 3.8, 0], size: [2.8, 2.6, 2.8], mat: leaf }); k.part(r, 'sphere', { pos: [0.6, 4.8, 0.2], size: [1.8, 1.7, 1.8], mat: leaf }); k.part(r, 'sphere', { pos: [-0.7, 4.3, -0.4], size: [1.6, 1.5, 1.6], mat: leaf }); } },
  { id: 'rock', name: 'Rock', category: 'set', color: '#7b766e', size: [1.2, 0.7, 1.0], build: (k, r, c) => { const m = k.mat({ color: c, map: 'rock', roughness: 0.95 }); k.part(r, 'sphere', { pos: [0, 0.3, 0], rot: [10, 30, 5], size: [1.2, 0.7, 1.0], mat: m }); k.part(r, 'sphere', { pos: [0.4, 0.2, 0.3], rot: [0, 10, 20], size: [0.6, 0.4, 0.5], mat: m }); } },
  { id: 'street-lamp', name: 'Street Lamp', category: 'set', color: '#2d3033', size: [0.6, 5.5, 1.4], build: (k, r, c) => { const m = metal(k, c, 0.5); k.part(r, 'cylinder', { pos: [0, 2.6, 0], size: [0.14, 5.2, 0.14], mat: m }); k.strut(r, [0, 5.1, 0], [0, 5.3, 1.1], 0.08, m); k.part(r, 'box', { pos: [0, 5.25, 1.2], size: [0.3, 0.12, 0.5], mat: m }); k.part(r, 'box', { pos: [0, 5.18, 1.2], size: [0.26, 0.02, 0.44], mat: emissive(k, '#ffcf8a', 5), shadows: false }); } }
];

export function getProp(id: string): PropDef | undefined {
  return PROPS.find((p) => p.id === id);
}
