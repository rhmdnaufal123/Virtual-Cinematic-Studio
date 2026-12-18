import { ADDRESS_REPEAT, Entity, FILTER_LINEAR, FILTER_LINEAR_MIPMAP_LINEAR, PIXELFORMAT_SRGBA8, StandardMaterial, Texture, Vec2 } from 'playcanvas';
import type { Kit } from '@/engine/Kit';
import { rng } from '@/engine/Kit';
import { MeshMerger } from '@/engine/MeshMerger';
import { getProp } from '@/engine/PropLibrary';

/**
 * Procedural location generators. Every location is generated from a seed so the same seed
 * always yields the same set; changing the seed gives a consistent variation. Generated
 * geometry is merged per material (few draw calls). Practical lights and emissive windows are
 * registered so the engine can switch them on at night.
 */

export type EnvCategory = 'interior' | 'exterior' | 'special';

export interface EnvParamDef {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
}

export interface EnvContext {
  kit: Kit;
  merger: MeshMerger;
  root: Entity;
  r: () => number;
  p: (key: string) => number;
  /** Adds a library prop as an entity. */
  prop: (id: string, pos: [number, number, number], rotY?: number, color?: string) => Entity | null;
  /** Adds an omni / spot practical light that turns on at night (or always if `always`). */
  practical: (pos: [number, number, number], color: string, intensity: number, range: number, always?: boolean, spotDown?: boolean) => void;
  /** Emissive materials that should glow only at night. */
  nightGlow: (m: StandardMaterial) => void;
  /** Height of the ground at x,z (terrain generators override). */
  setHeightFn: (fn: (x: number, z: number) => number) => void;
  heightAt: (x: number, z: number) => number;
  /** Sculpted offset (metres) added to natural terrain; 0 where nothing was sculpted. */
  terrainDelta: (x: number, z: number) => number;
  /** True when the scene has sculpt data (terrain meshes then use a finer grid). */
  sculpted: boolean;
  /** Called by the terrain generator: this location has sculptable ground. */
  markTerrain: () => void;
}

export interface EnvPreset {
  id: string;
  name: string;
  category: EnvCategory;
  description: string;
  params: EnvParamDef[];
  /** Suggested sky / time of day. */
  sky: { elevation: number; azimuth: number; clouds: 'none' | 'flat' | 'volumetric'; coverage: number; mode?: 'dynamic' | 'color'; color?: string; fog?: number; turbidity?: number };
  build: (ctx: EnvContext) => void;
}

/** Locations built on a heightfield terrain, which the terrain brush can sculpt. */
export const SCULPTABLE_ENVIRONMENTS = new Set(['open-terrain', 'village', 'medieval-village', 'forest', 'mountain', 'desert', 'farm', 'fantasy-world']);

const P = (key: string, label: string, min: number, max: number, step: number, def: number): EnvParamDef => ({ key, label, min, max, step, default: def });

// ───────────────────────── building blocks ─────────────────────────

function groundPlane(ctx: EnvContext, size: number, tex: Parameters<Kit['mat']>[0]['map'], color: string, uv = 4) {
  ctx.merger.add('box', ctx.kit.mat({ color, map: tex, roughness: 0.9 }), [0, -0.05, 0], [size, 0.1, size], 0, uv);
}

function facadeMat(ctx: EnvContext, base: string, lit: boolean) {
  // window grid texture shared per colour
  const key = `facade-${base}-${lit}`;
  const cache = (ctx.kit as any).__facades ?? ((ctx.kit as any).__facades = new Map<string, StandardMaterial>());
  let m: StandardMaterial | undefined = cache.get(key);
  if (m) return m;
  const s = 256;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d')!;
  g.fillStyle = base;
  g.fillRect(0, 0, s, s);
  const e = document.createElement('canvas');
  e.width = e.height = s;
  const eg = e.getContext('2d')!;
  eg.fillStyle = '#000';
  eg.fillRect(0, 0, s, s);
  const r = rng(base.length * 31 + base.charCodeAt(1));
  for (let y = 0; y < 4; y++)
    for (let x = 0; x < 4; x++) {
      const wx = x * 64 + 12;
      const wy = y * 64 + 14;
      g.fillStyle = '#1d2733';
      g.fillRect(wx, wy, 40, 38);
      g.fillStyle = 'rgba(160,190,220,0.35)';
      g.fillRect(wx + 2, wy + 2, 17, 34);
      if (lit && r() > 0.45) {
        eg.fillStyle = r() > 0.3 ? '#ffcf8a' : '#cfe3ff';
        eg.fillRect(wx, wy, 40, 38);
      }
    }
  const mk = (canvas: HTMLCanvasElement) => {
    const t = new Texture(ctx.kit.device, { width: s, height: s, format: PIXELFORMAT_SRGBA8, mipmaps: true, minFilter: FILTER_LINEAR_MIPMAP_LINEAR, magFilter: FILTER_LINEAR, addressU: ADDRESS_REPEAT, addressV: ADDRESS_REPEAT, anisotropy: 4 });
    t.setSource(canvas);
    return t;
  };
  m = new StandardMaterial();
  m.useMetalness = true;
  m.diffuseMap = mk(cv);
  m.gloss = 0.35;
  m.metalness = 0.05;
  m.emissiveMap = mk(e);
  m.emissive.set(1, 1, 1);
  m.emissiveIntensity = 0;
  m.diffuseMapTiling = new Vec2(1, 1);
  m.update();
  cache.set(key, m);
  ctx.nightGlow(m);
  return m;
}

/** A building of w × h × d with windows (world UV: 1 texture repeat = 4 floors × 4 bays of 3 m → 12 m). */
function building(ctx: EnvContext, x: number, z: number, w: number, d: number, h: number, color: string, rotY = 0) {
  const m = facadeMat(ctx, color, true);
  ctx.merger.add('box', m, [x, h / 2, z], [w, h, d], rotY, 12);
  ctx.merger.add('box', ctx.kit.mat({ color: '#3a3a3a', roughness: 0.9 }), [x, h + 0.15, z], [w + 0.3, 0.3, d + 0.3], rotY);
}

function road(ctx: EnvContext, length: number, width: number, axis: 'x' | 'z', offset = 0) {
  const asphalt = ctx.kit.mat({ color: '#4a4a4c', map: 'asphalt', roughness: 0.85 });
  const line = ctx.kit.mat({ color: '#e8e2c4', roughness: 0.6 });
  const rot = axis === 'x' ? 90 : 0;
  const pos = (along: number, across: number): [number, number, number] => (axis === 'z' ? [offset + across, 0, along] : [along, 0, offset + across]);
  ctx.merger.add('box', asphalt, [pos(0, 0)[0], 0.005, pos(0, 0)[2]], axis === 'z' ? [width, 0.01, length] : [length, 0.01, width], 0, 6);
  for (let a = -length / 2 + 2; a < length / 2; a += 6) {
    const p = pos(a, 0);
    ctx.merger.add('box', line, [p[0], 0.012, p[2]], [0.15, 0.005, 3], rot);
  }
}

function sidewalk(ctx: EnvContext, cx: number, cz: number, w: number, d: number) {
  ctx.merger.add('box', ctx.kit.mat({ color: '#a7a49c', map: 'concrete', roughness: 0.85 }), [cx, 0.075, cz], [w, 0.15, d], 0, 3);
}

function tree(ctx: EnvContext, x: number, z: number, s: number, kind: 'round' | 'pine' | 'palm' = 'round') {
  const y = ctx.heightAt(x, z);
  const bark = ctx.kit.mat({ color: '#4b3621', map: 'wood', roughness: 0.9 });
  const leaf = ctx.kit.mat({ color: kind === 'pine' ? '#2b4a2a' : kind === 'palm' ? '#4f7a2e' : '#3e6b2a', roughness: 0.9 });
  if (kind === 'pine') {
    ctx.merger.add('cylinder', bark, [x, y + 1.5 * s, z], [0.3 * s, 3 * s, 0.3 * s]);
    for (let i = 0; i < 3; i++) ctx.merger.add('cone', leaf, [x, y + (2.2 + i * 1.4) * s, z], [(3 - i * 0.7) * s, 2.4 * s, (3 - i * 0.7) * s], ctx.r() * 360);
  } else if (kind === 'palm') {
    for (let i = 0; i < 6; i++) ctx.merger.add('cylinder', bark, [x + i * 0.05 * s, y + (0.5 + i) * s, z], [0.3 * s, 1.05 * s, 0.3 * s], 0, 0, 0, i * 2);
    for (let i = 0; i < 7; i++) ctx.merger.add('box', leaf, [x + 0.3 * s, y + 6.1 * s, z], [0.5 * s, 0.05 * s, 3 * s], (i / 7) * 360, 0, 25);
  } else {
    ctx.merger.add('cylinder', bark, [x, y + 1.4 * s, z], [0.3 * s, 2.8 * s, 0.3 * s]);
    ctx.merger.add('sphere', leaf, [x, y + 3.6 * s, z], [2.8 * s, 2.5 * s, 2.8 * s], ctx.r() * 360);
    ctx.merger.add('sphere', leaf, [x + 0.6 * s, y + 4.5 * s, z + 0.3 * s], [1.8 * s, 1.6 * s, 1.8 * s]);
    ctx.merger.add('sphere', leaf, [x - 0.7 * s, y + 4.0 * s, z - 0.4 * s], [1.6 * s, 1.5 * s, 1.6 * s]);
  }
}

function rock(ctx: EnvContext, x: number, z: number, s: number) {
  const m = ctx.kit.mat({ color: '#7b766e', map: 'rock', roughness: 0.95 });
  const y = ctx.heightAt(x, z);
  ctx.merger.add('sphere', m, [x, y + 0.2 * s, z], [1.2 * s, 0.7 * s, 1.0 * s], ctx.r() * 360, 1.5, ctx.r() * 20, ctx.r() * 20);
}

/** Painted vegetation (Environment → Terrain & vegetation). Uses the item's own yaw, not the RNG. */
export function placeVegetation(ctx: EnvContext, v: { k: string; x: number; z: number; s: number; r: number }) {
  const y = ctx.heightAt(v.x, v.z);
  if (v.k === 'round' || v.k === 'pine' || v.k === 'palm') tree(ctx, v.x, v.z, v.s, v.k);
  else if (v.k === 'rock') {
    const m = ctx.kit.mat({ color: '#7b766e', map: 'rock', roughness: 0.95 });
    ctx.merger.add('sphere', m, [v.x, y + 0.2 * v.s, v.z], [1.2 * v.s, 0.7 * v.s, 1.0 * v.s], v.r, 1.5, (v.r * 7) % 20, (v.r * 13) % 20);
  } else if (v.k === 'bush') {
    const m = ctx.kit.mat({ color: '#3f6a2c', roughness: 0.95 });
    ctx.merger.add('sphere', m, [v.x, y + 0.45 * v.s, v.z], [1.3 * v.s, 0.95 * v.s, 1.2 * v.s], v.r);
    ctx.merger.add('sphere', m, [v.x + 0.35 * v.s, y + 0.35 * v.s, v.z + 0.2 * v.s], [0.8 * v.s, 0.65 * v.s, 0.8 * v.s], v.r + 40);
  } else {
    const m = ctx.kit.mat({ color: '#4d7a2e', roughness: 1 });
    ctx.merger.add('cone', m, [v.x, y + 0.15 * v.s, v.z], [0.25 * v.s, 0.35 * v.s, 0.25 * v.s], v.r);
  }
}

function grassTufts(ctx: EnvContext, count: number, area: number, color = '#4d7a2e') {
  const m = ctx.kit.mat({ color, roughness: 1 });
  for (let i = 0; i < count; i++) {
    const x = (ctx.r() - 0.5) * area;
    const z = (ctx.r() - 0.5) * area;
    ctx.merger.add('cone', m, [x, ctx.heightAt(x, z) + 0.15, z], [0.25, 0.35, 0.25], ctx.r() * 360);
  }
}

function terrain(ctx: EnvContext, size: number, res: number, amp: number, freq: number, mat: StandardMaterial, flatRadius = 8, waterLevel = -Infinity) {
  const seedOff = ctx.r() * 1000;
  const noise = (x: number, z: number) => {
    let v = 0;
    let a = 1;
    let f = freq;
    for (let o = 0; o < 4; o++) {
      v += a * (Math.sin((x + seedOff) * f) * Math.cos((z - seedOff) * f * 1.13) + Math.sin((x * 0.7 + z) * f * 0.77 + seedOff));
      a *= 0.5;
      f *= 2.03;
    }
    return v;
  };
  const height = (x: number, z: number) => {
    const d = Math.hypot(x, z);
    const k = flatRadius > 0 ? Math.min(1, Math.max(0, (d - flatRadius) / (flatRadius * 1.5))) : 1;
    return Math.max(waterLevel - 0.5, noise(x, z) * amp * k * k + ctx.terrainDelta(x, z));
  };
  ctx.markTerrain();
  // sculpted scenes get a finer mesh so brush detail shows (capped for performance)
  if (ctx.sculpted) res = Math.min(Math.max(res, Math.round(size / 0.75)), 260);
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const step = size / res;
  for (let j = 0; j <= res; j++)
    for (let i = 0; i <= res; i++) {
      const x = -size / 2 + i * step;
      const z = -size / 2 + j * step;
      const y = height(x, z);
      const hx = height(x + 0.5, z) - height(x - 0.5, z);
      const hz = height(x, z + 0.5) - height(x, z - 0.5);
      const l = Math.hypot(hx, 1, hz);
      pos.push(x, y, z);
      nrm.push(-hx / l, 1 / l, -hz / l);
      uv.push(x / 4, z / 4);
    }
  for (let j = 0; j < res; j++)
    for (let i = 0; i < res; i++) {
      const a = j * (res + 1) + i;
      const b = a + 1;
      const c = a + res + 1;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  ctx.merger.addRaw(mat, pos, nrm, uv, idx);
  ctx.setHeightFn(height);
}

function water(ctx: EnvContext, y: number, size: number, color = '#1d4e63') {
  const m = ctx.kit.mat({ color, roughness: 0.04, metalness: 0.2, opacity: 0.82 });
  ctx.merger.add('box', m, [0, y, 0], [size, 0.02, size]);
}

interface RoomOpts {
  w: number;
  d: number;
  h: number;
  floor: Parameters<Kit['mat']>[0]['map'];
  floorColor: string;
  wall: string;
  ceiling?: boolean;
  windows?: boolean;
  openFront?: boolean;
  lightColor?: string;
  lights?: number;
}

function room(ctx: EnvContext, o: RoomOpts) {
  const k = ctx.kit;
  const wallM = k.mat({ color: o.wall, roughness: 0.9 });
  ctx.merger.add('box', k.mat({ color: o.floorColor, map: o.floor, roughness: 0.6 }), [0, -0.05, 0], [o.w, 0.1, o.d], 0, 2.5);
  // back wall (with optional windows)
  if (o.windows) {
    const glass = k.mat({ color: '#a9c4d6', roughness: 0.05, opacity: 0.25 });
    const n = Math.max(1, Math.floor(o.w / 3));
    const seg = o.w / n;
    ctx.merger.add('box', wallM, [0, 0.45, -o.d / 2], [o.w, 0.9, 0.15]);
    ctx.merger.add('box', wallM, [0, o.h - 0.35, -o.d / 2], [o.w, 0.7, 0.15]);
    for (let i = 0; i <= n; i++) ctx.merger.add('box', wallM, [-o.w / 2 + i * seg, (o.h - 1.6) / 2 + 0.9 - 0.0, -o.d / 2], [0.6, o.h - 1.6, 0.15]);
    ctx.merger.add('box', glass, [0, 0.9 + (o.h - 1.6) / 2, -o.d / 2], [o.w, o.h - 1.6, 0.02]);
  } else ctx.merger.add('box', wallM, [0, o.h / 2, -o.d / 2], [o.w, o.h, 0.15], 0, 3);
  for (const s of [-1, 1]) ctx.merger.add('box', wallM, [s * o.w / 2, o.h / 2, 0], [0.15, o.h, o.d], 0, 3);
  if (!o.openFront) {
    // front wall with a door gap
    const seg = (o.w - 1.1) / 2;
    for (const s of [-1, 1]) ctx.merger.add('box', wallM, [s * (0.55 + seg / 2), o.h / 2, o.d / 2], [seg, o.h, 0.15]);
    ctx.merger.add('box', wallM, [0, (o.h + 2.15) / 2, o.d / 2], [1.1, o.h - 2.15, 0.15]);
  }
  // skirting
  ctx.merger.add('box', k.mat({ color: '#efefef', roughness: 0.5 }), [0, 0.05, -o.d / 2 + 0.08], [o.w, 0.1, 0.02]);
  if (o.ceiling !== false) ctx.merger.add('box', k.mat({ color: '#f2f2f0', roughness: 0.95 }), [0, o.h + 0.05, 0], [o.w, 0.1, o.d], 0, 3);
  const nl = o.lights ?? Math.max(1, Math.round((o.w * o.d) / 20));
  const cols = Math.ceil(Math.sqrt(nl));
  for (let i = 0; i < nl; i++) {
    const cx = ((i % cols) + 0.5) / cols - 0.5;
    const cz = (Math.floor(i / cols) + 0.5) / Math.ceil(nl / cols) - 0.5;
    const x = cx * o.w * 0.8;
    const z = cz * o.d * 0.8;
    ctx.merger.add('box', k.mat({ color: '#ffffff', emissive: o.lightColor ?? '#fff3e0', emissiveIntensity: 3 }), [x, o.h - 0.02, z], [0.6, 0.04, 0.6]);
    ctx.practical([x, o.h - 0.3, z], o.lightColor ?? '#ffe6c4', 0.06, Math.max(o.w, o.d), true, true);
  }
}

function scatterProps(ctx: EnvContext, items: Array<[string, number, number, number?, string?]>) {
  for (const [id, x, z, rot, color] of items) ctx.prop(id, [x, 0, z], rot ?? 0, color);
}

function street(ctx: EnvContext, opts: { len: number; blocks: number; minH: number; maxH: number; colors: string[]; ruin?: number; cars?: number; lamps?: boolean; trees?: boolean }) {
  const { len } = opts;
  road(ctx, len, 8, 'z');
  for (const s of [-1, 1]) sidewalk(ctx, s * 5.5, 0, 3, len);
  const lot = len / opts.blocks;
  for (const s of [-1, 1]) {
    for (let i = 0; i < opts.blocks; i++) {
      const z = -len / 2 + lot * (i + 0.5);
      const w = 8 + ctx.r() * 6;
      const h = opts.minH + ctx.r() * (opts.maxH - opts.minH);
      const d = lot * (0.85 + ctx.r() * 0.1);
      const color = opts.colors[Math.floor(ctx.r() * opts.colors.length)];
      if (opts.ruin && ctx.r() < opts.ruin) {
        const hh = h * (0.2 + ctx.r() * 0.4);
        building(ctx, s * (7 + w / 2), z, w, d, hh, color);
        for (let j = 0; j < 6; j++) ctx.merger.add('box', ctx.kit.mat({ color: '#6d6a64', map: 'concrete' }), [s * (6 + ctx.r() * 3), 0.2, z + (ctx.r() - 0.5) * d], [0.4 + ctx.r() * 1.2, 0.3 + ctx.r() * 0.6, 0.4 + ctx.r()], ctx.r() * 360, 1, ctx.r() * 30);
      } else building(ctx, s * (7 + w / 2), z, w, d, h, color);
    }
    if (opts.lamps !== false) for (let z = -len / 2 + 6; z < len / 2; z += 18) {
      ctx.prop('street-lamp', [s * 4.6, 0, z], s > 0 ? -90 : 90);
      ctx.practical([s * 3.6, 5.1, z], '#ffcf8a', 0.25, 22, false, true);
    }
    if (opts.trees) for (let z = -len / 2 + 15; z < len / 2; z += 18) tree(ctx, s * 6.4, z, 0.6);
  }
  const carIds = ['car', 'suv', 'car', 'truck', 'police-car'];
  const carColors = ['#7a1f1f', '#1f3d7a', '#e0e0e0', '#222222', '#b8b8b8', '#56602b'];
  for (let i = 0; i < (opts.cars ?? 4); i++) {
    const lane = ctx.r() > 0.5 ? 1 : -1;
    ctx.prop(carIds[Math.floor(ctx.r() * carIds.length)], [lane * 2.6, 0, (ctx.r() - 0.5) * len * 0.8], lane > 0 ? 180 : 0, carColors[Math.floor(ctx.r() * carColors.length)]);
  }
}

// ───────────────────────── presets ─────────────────────────

const daySky = { elevation: 40, azimuth: 140, clouds: 'flat' as const, coverage: 0.3 };
const interiorSky = { elevation: 30, azimuth: 160, clouds: 'flat' as const, coverage: 0.4 };
const nightSky = { elevation: -15, azimuth: 200, clouds: 'flat' as const, coverage: 0.2 };

export const ENVIRONMENTS: EnvPreset[] = [
  // ── Interiors ──
  {
    id: 'studio', name: 'Film Studio (Cyc)', category: 'interior', description: 'Sound stage with white cyclorama, grid lights and floor.', params: [P('size', 'Stage size', 10, 40, 1, 20)], sky: { ...interiorSky, mode: 'color', color: '#15171a' },
    build: (ctx) => {
      const s = ctx.p('size');
      groundPlane(ctx, s, 'concrete', '#5a5a5a', 4);
      const cyc = ctx.kit.mat({ color: '#e9e9e6', roughness: 0.95 });
      ctx.merger.add('box', cyc, [0, 3.5, -s / 2 + 2], [s - 4, 7, 0.1]);
      ctx.merger.add('box', cyc, [0, 0.01, -s / 2 + 4], [s - 4, 0.02, 4]);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * 90;
        const rr = 2;
        ctx.merger.add('box', cyc, [0, rr - Math.cos((a * Math.PI) / 180) * rr + 0.02, -s / 2 + 2 + rr - Math.sin((a * Math.PI) / 180) * rr], [s - 4, 0.03, 0.42], 0, 0, a);
      }
      const truss = ctx.kit.mat({ color: '#2b2b2b', metalness: 1, roughness: 0.4 });
      for (let x = -s / 2 + 3; x <= s / 2 - 3; x += 4) ctx.merger.add('box', truss, [x, 8, 0], [0.3, 0.3, s - 2]);
      for (const s2 of [-1, 1]) ctx.merger.add('box', ctx.kit.mat({ color: '#222326', roughness: 0.9 }), [s2 * s / 2, 5, 0], [0.3, 10, s]);
      ctx.merger.add('box', ctx.kit.mat({ color: '#222326', roughness: 0.9 }), [0, 5, s / 2], [s, 10, 0.3]);
      scatterProps(ctx, [['c-stand', -6, 3, 30], ['sandbag', -5.8, 3.3], ['monitor-cart', 6, 5, -160], ['apple-box', 2, 4], ['flag', 5, -1, -30]]);
      ctx.practical([0, 7.5, 0], '#ffffff', 0.25, 30, true, true);
    }
  },
  {
    id: 'living-room', name: 'Living Room', category: 'interior', description: 'Furnished living room with windows, sofa, TV and lamps.', params: [P('w', 'Width', 5, 12, 0.5, 7), P('d', 'Depth', 4, 10, 0.5, 6)], sky: interiorSky,
    build: (ctx) => {
      const w = ctx.p('w');
      const d = ctx.p('d');
      room(ctx, { w, d, h: 2.8, floor: 'wood', floorColor: '#a77b52', wall: '#e8e0d4', windows: true, lights: 2 });
      ctx.merger.add('box', ctx.kit.mat({ color: '#8c7b6b', map: 'carpet', roughness: 1 }), [0, 0.005, 0], [3, 0.01, 2.2]);
      scatterProps(ctx, [['sofa', 0, -d / 2 + 1.1, 0], ['coffee-table', 0, 0.2, 0], ['armchair', -w / 2 + 1.2, 0.3, 70], ['television', 0, d / 2 - 0.35, 180], ['floor-lamp', w / 2 - 0.6, -d / 2 + 0.6], ['shelf', -w / 2 + 0.3, -d / 2 + 1.8, 90], ['table-lamp', w / 2 - 0.9, -d / 2 + 0.7]]);
      ctx.prop('cup', [0.2, 0.42, 0.2]);
      ctx.prop('book', [-0.3, 0.42, 0.1], 20, '#2c4f8e');
      ctx.practical([w / 2 - 0.6, 1.45, -d / 2 + 0.6], '#ffd9a0', 0.03, 6, true);
    }
  },
  {
    id: 'bedroom', name: 'Bedroom', category: 'interior', description: 'Bedroom with double bed, cabinet and window.', params: [P('w', 'Width', 4, 9, 0.5, 5), P('d', 'Depth', 4, 9, 0.5, 5)], sky: interiorSky,
    build: (ctx) => {
      const w = ctx.p('w');
      const d = ctx.p('d');
      room(ctx, { w, d, h: 2.7, floor: 'wood', floorColor: '#9e7a58', wall: '#d9d4e8', windows: true, lights: 1 });
      scatterProps(ctx, [['bed', 0, -d / 2 + 1.1, 0], ['cabinet', w / 2 - 0.3, 0.5, -90], ['table-lamp', -1.1, -d / 2 + 0.4], ['clothes-rack', -w / 2 + 0.4, 1, 90]]);
      ctx.prop('chair', [-w / 2 + 0.6, 0, -0.5], 90);
    }
  },
  {
    id: 'kitchen', name: 'Kitchen', category: 'interior', description: 'Kitchen with counters, fridge, stove and dining table.', params: [P('w', 'Width', 4, 10, 0.5, 6), P('d', 'Depth', 4, 10, 0.5, 5)], sky: interiorSky,
    build: (ctx) => {
      const w = ctx.p('w');
      const d = ctx.p('d');
      room(ctx, { w, d, h: 2.7, floor: 'tiles', floorColor: '#d9d6cf', wall: '#f1efe9', windows: true, lights: 2 });
      scatterProps(ctx, [['kitchen-counter', -0.6, -d / 2 + 0.38, 0], ['fridge', w / 2 - 0.5, -d / 2 + 0.45, 0], ['stove', -w / 2 + 0.6, -d / 2 + 0.4, 0], ['table', 0, 0.8, 0], ['chair', -0.5, 1.4, 180], ['chair', 0.5, 0.2, 0]]);
      ctx.prop('bottle', [0.2, 0.75, 0.7]);
      ctx.prop('cup', [-0.3, 0.75, 0.9]);
    }
  },
  {
    id: 'bathroom', name: 'Bathroom', category: 'interior', description: 'Tiled bathroom with tub, sink and mirror.', params: [P('w', 'Width', 2.5, 6, 0.5, 3.5), P('d', 'Depth', 2.5, 6, 0.5, 3)], sky: interiorSky,
    build: (ctx) => {
      const w = ctx.p('w');
      const d = ctx.p('d');
      room(ctx, { w, d, h: 2.5, floor: 'tiles', floorColor: '#b8c4c9', wall: '#e3ecef', lights: 1 });
      const white = ctx.kit.mat({ color: '#f6f6f4', roughness: 0.15, clearcoat: 1 });
      ctx.merger.add('box', white, [-w / 2 + 0.4, 0.3, 0], [0.75, 0.6, 1.7]);
      ctx.merger.add('box', ctx.kit.mat({ color: '#9fc2cc', roughness: 0.05, opacity: 0.6 }), [-w / 2 + 0.4, 0.55, 0], [0.6, 0.01, 1.55]);
      ctx.merger.add('box', white, [w / 2 - 0.3, 0.85, -d / 2 + 0.3], [0.5, 0.15, 0.4]);
      ctx.merger.add('box', ctx.kit.mat({ color: '#e8f0f2', metalness: 1, roughness: 0.02 }), [w / 2 - 0.3, 1.6, -d / 2 + 0.09], [0.6, 0.8, 0.02]);
    }
  },
  {
    id: 'office', name: 'Open Office', category: 'interior', description: 'Office floor with desks, chairs, laptops and glass windows.', params: [P('w', 'Width', 8, 30, 1, 14), P('d', 'Depth', 6, 20, 1, 10), P('rows', 'Desk rows', 1, 5, 1, 3)], sky: interiorSky,
    build: (ctx) => {
      const w = ctx.p('w');
      const d = ctx.p('d');
      room(ctx, { w, d, h: 3, floor: 'carpet', floorColor: '#6e7378', wall: '#eceae6', windows: true, lightColor: '#eef4ff' });
      const rows = ctx.p('rows');
      for (let r = 0; r < rows; r++)
        for (let x = -w / 2 + 2; x < w / 2 - 1; x += 2.2) {
          const z = -d / 2 + 2 + r * 2.4;
          if (z > d / 2 - 1.5) continue;
          ctx.prop('desk', [x, 0, z], 0);
          ctx.prop('office-chair', [x, 0, z + 0.7], 180);
          ctx.prop('laptop', [x, 0.75, z], 0);
        }
    }
  },
  {
    id: 'hospital', name: 'Hospital Ward', category: 'interior', description: 'Ward with beds, IV stands and clinical lighting.', params: [P('beds', 'Beds', 1, 8, 1, 4)], sky: interiorSky,
    build: (ctx) => {
      const n = ctx.p('beds');
      const w = Math.max(6, n * 2.4 + 1);
      room(ctx, { w, d: 7, h: 3, floor: 'tiles', floorColor: '#c8d3d6', wall: '#e4eef0', windows: true, lightColor: '#eef6ff' });
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + 1.6 + i * 2.4;
        ctx.prop('hospital-bed', [x, 0, -2.2], 0);
        ctx.prop('iv-stand', [x + 0.75, 0, -2.6]);
        ctx.merger.add('box', ctx.kit.mat({ color: '#9fd3c7', roughness: 0.9, twoSided: true }), [x + 1.2, 1.3, -1.8], [0.02, 2.2, 2.8]);
      }
    }
  },
  {
    id: 'pharmacy', name: 'Pharmacy', category: 'interior', description: 'Pharmacy counter with stocked shelves.', params: [], sky: interiorSky,
    build: (ctx) => {
      room(ctx, { w: 9, d: 7, h: 3, floor: 'tiles', floorColor: '#e0e3e0', wall: '#f2f5f2', lightColor: '#f1f8ff', lights: 4 });
      for (let x = -3.5; x <= 3.5; x += 1) ctx.prop('shelf', [x, 0, -3.2], 0, '#e8e8e8');
      ctx.merger.add('box', ctx.kit.mat({ color: '#ffffff', roughness: 0.3 }), [0, 0.5, -1.2], [6, 1.0, 0.7]);
      ctx.merger.add('box', ctx.kit.mat({ color: '#1fa35b', emissive: '#1fa35b', emissiveIntensity: 1.5 }), [0, 2.6, -3.42], [2.2, 0.4, 0.05]);
    }
  },
  {
    id: 'restaurant', name: 'Restaurant', category: 'interior', description: 'Dining room with tables, warm practicals.', params: [P('tables', 'Tables', 2, 16, 1, 8)], sky: { ...interiorSky, elevation: 5 },
    build: (ctx) => {
      room(ctx, { w: 14, d: 10, h: 3.2, floor: 'wood', floorColor: '#6b4a32', wall: '#7b2e2b', windows: true, lightColor: '#ffcf8a', lights: 6 });
      const n = ctx.p('tables');
      for (let i = 0; i < n; i++) {
        const x = -5 + (i % 4) * 3.3;
        const z = -3 + Math.floor(i / 4) * 2.6;
        ctx.prop('table', [x, 0, z], 0, '#3b2a20');
        ctx.prop('chair', [x, 0, z - 0.7], 0);
        ctx.prop('chair', [x, 0, z + 0.7], 180);
        ctx.prop('bottle', [x, 0.75, z], 0, '#5a1018');
      }
      ctx.merger.add('box', ctx.kit.mat({ color: '#2b1d14', map: 'wood' }), [5.5, 0.55, 3.5], [3, 1.1, 0.8]);
    }
  },
  {
    id: 'classroom', name: 'Classroom', category: 'interior', description: 'Rows of desks facing a blackboard.', params: [P('rows', 'Rows', 2, 6, 1, 4)], sky: interiorSky,
    build: (ctx) => {
      room(ctx, { w: 10, d: 9, h: 3, floor: 'wood', floorColor: '#a88d6b', wall: '#e9e2c9', windows: true, lightColor: '#f5f8ff', lights: 4 });
      ctx.merger.add('box', ctx.kit.mat({ color: '#1f3a2c', roughness: 0.9 }), [0, 1.5, 4.4], [4, 1.3, 0.05]);
      const rows = ctx.p('rows');
      for (let r = 0; r < rows; r++) for (let c = -2; c <= 2; c++) {
        ctx.prop('table', [c * 1.7, 0, 2.5 - r * 1.5], 0, '#c8a97e');
        ctx.prop('chair', [c * 1.7, 0, 1.9 - r * 1.5], 0);
      }
      ctx.prop('desk', [3, 0, 3.4], 180);
    }
  },
  {
    id: 'laboratory', name: 'Laboratory', category: 'interior', description: 'Lab benches with microscopes and equipment.', params: [], sky: interiorSky,
    build: (ctx) => {
      room(ctx, { w: 12, d: 9, h: 3.2, floor: 'tiles', floorColor: '#d2d8db', wall: '#f4f6f7', lightColor: '#eef6ff', lights: 6 });
      for (const z of [-2, 1.2]) {
        ctx.merger.add('box', ctx.kit.mat({ color: '#2f3336', roughness: 0.3 }), [0, 0.92, z], [8, 0.06, 1.2]);
        ctx.merger.add('box', ctx.kit.mat({ color: '#e8eef0', roughness: 0.5 }), [0, 0.45, z], [7.8, 0.9, 1.1]);
        for (let x = -3; x <= 3; x += 2) ctx.prop('microscope', [x, 0.95, z], 0);
      }
      ctx.prop('generator', [5, 0, -3.8], 0, '#9aa4ad');
      ctx.prop('scifi-pod', [-5, 0, -3.5]);
    }
  },
  {
    id: 'police-station', name: 'Police Station', category: 'interior', description: 'Precinct desks, holding cell bars, flag.', params: [], sky: interiorSky,
    build: (ctx) => {
      room(ctx, { w: 14, d: 10, h: 3, floor: 'tiles', floorColor: '#8e9593', wall: '#cfd6d9', windows: true, lightColor: '#eef4ff', lights: 6 });
      for (let i = 0; i < 4; i++) {
        ctx.prop('desk', [-5 + i * 2.6, 0, -1], 0, '#6b6b6b');
        ctx.prop('office-chair', [-5 + i * 2.6, 0, -0.3], 180);
      }
      const bar = ctx.kit.mat({ color: '#3a3d40', metalness: 1, roughness: 0.4 });
      for (let x = 2; x <= 6.5; x += 0.15) ctx.merger.add('cylinder', bar, [x, 1.5, 3], [0.03, 3, 0.03]);
    }
  },
  {
    id: 'prison', name: 'Prison Block', category: 'interior', description: 'Corridor of cells with bars.', params: [P('cells', 'Cells per side', 2, 8, 1, 4)], sky: { ...interiorSky, elevation: 10 },
    build: (ctx) => {
      const n = ctx.p('cells');
      const len = n * 3.2 + 2;
      groundPlane(ctx, len + 10, 'concrete', '#6e6e6a', 3);
      const wall = ctx.kit.mat({ color: '#8a8a84', map: 'concrete' });
      const bar = ctx.kit.mat({ color: '#2d2f31', metalness: 1, roughness: 0.5 });
      for (const s of [-1, 1]) {
        ctx.merger.add('box', wall, [s * 5.5, 1.6, 0], [0.3, 3.2, len], 0, 3);
        for (let i = 0; i <= n; i++) ctx.merger.add('box', wall, [s * 3.9, 1.6, -len / 2 + 1 + i * 3.2], [3.2, 3.2, 0.25], 0, 3);
        for (let z = -len / 2 + 1; z < len / 2 - 1; z += 0.14) ctx.merger.add('cylinder', bar, [s * 2.3, 1.5, z], [0.035, 3, 0.035]);
      }
      ctx.merger.add('box', wall, [0, 3.3, 0], [11, 0.2, len], 0, 3);
      for (let z = -len / 2 + 2; z < len / 2; z += 4) ctx.practical([0, 3, z], '#d8f0d0', 0.05, 8, true, true);
    }
  },
  {
    id: 'warehouse', name: 'Warehouse', category: 'interior', description: 'Large warehouse with racks, crates and skylights.', params: [P('size', 'Size', 15, 50, 1, 30)], sky: interiorSky,
    build: (ctx) => {
      const s = ctx.p('size');
      groundPlane(ctx, s, 'concrete', '#7d7a73', 4);
      const wall = ctx.kit.mat({ color: '#7c8a8f', map: 'metalplate', roughness: 0.6, metalness: 0.5 });
      for (const sx of [-1, 1]) ctx.merger.add('box', wall, [sx * s / 2, 4.5, 0], [0.3, 9, s], 0, 4);
      ctx.merger.add('box', wall, [0, 4.5, -s / 2], [s, 9, 0.3], 0, 4);
      const rack = ctx.kit.mat({ color: '#2f5fa3', metalness: 0.6, roughness: 0.4 });
      const crate = ctx.kit.mat({ color: '#b28a5a', map: 'wood' });
      for (let x = -s / 2 + 4; x < s / 2 - 3; x += 5) for (let z = -s / 2 + 4; z < s / 2 - 6; z += 3) {
        for (let lv = 0; lv < 3; lv++) {
          ctx.merger.add('box', rack, [x, 0.1 + lv * 1.6, z], [3.6, 0.08, 1.1]);
          if (ctx.r() > 0.25) ctx.merger.add('box', crate, [x + (ctx.r() - 0.5) * 2, 0.6 + lv * 1.6, z], [1, 1, 1], ctx.r() * 10, 1);
        }
        for (const ox of [-1.8, 1.8]) ctx.merger.add('box', rack, [x + ox, 2.3, z], [0.08, 4.6, 1.1]);
      }
      for (let x = -s / 2 + 5; x < s / 2; x += 10) ctx.practical([x, 8, 0], '#f5f1e6', 0.3, 20, true, true);
      ctx.prop('generator', [s / 2 - 3, 0, s / 2 - 4], 90);
    }
  },
  {
    id: 'apartment', name: 'Apartment (Studio)', category: 'interior', description: 'Small loft apartment combining living, kitchen and bed.', params: [], sky: interiorSky,
    build: (ctx) => {
      room(ctx, { w: 10, d: 7, h: 3, floor: 'wood', floorColor: '#8a6a4b', wall: '#ddd6cb', windows: true, lights: 3 });
      scatterProps(ctx, [['bed', -3.3, -2.2, 0], ['sofa', 1.5, -2.5, 0], ['coffee-table', 1.5, -1.3], ['kitchen-counter', 2.5, 3.1, 180], ['fridge', 4.4, 3.1, 180], ['table', -1.5, 1.5], ['chair', -1.5, 2.1, 180], ['chair', -1.5, 0.9, 0], ['television', 1.5, 0.5, 180], ['floor-lamp', 4.3, -3]]);
    }
  },
  {
    id: 'hotel', name: 'Hotel Lobby', category: 'interior', description: 'Lobby with columns, reception desk and seating.', params: [], sky: interiorSky,
    build: (ctx) => {
      room(ctx, { w: 18, d: 14, h: 5, floor: 'tiles', floorColor: '#d9cfc0', wall: '#cbb99e', windows: true, lightColor: '#ffe2b8', lights: 6 });
      for (const x of [-6, -2, 2, 6]) for (const z of [-2, 3]) ctx.prop('pillar', [x, 0, z], 0, '#efe8da');
      ctx.merger.add('box', ctx.kit.mat({ color: '#3b2a20', map: 'wood', roughness: 0.3, clearcoat: 1 }), [0, 0.55, -5], [6, 1.1, 1]);
      scatterProps(ctx, [['sofa', -5, 1, 90], ['sofa', 5, 1, -90], ['armchair', -3.5, 4, 150], ['armchair', 3.5, 4, -150], ['coffee-table', 0, 2]]);
    }
  },
  {
    id: 'mall', name: 'Shopping Mall', category: 'interior', description: 'Mall concourse lined with shopfronts.', params: [P('shops', 'Shops per side', 2, 10, 1, 5)], sky: interiorSky,
    build: (ctx) => {
      const n = ctx.p('shops');
      const len = n * 7 + 4;
      groundPlane(ctx, Math.max(30, len + 6), 'tiles', '#e6e2dc', 2);
      const glass = ctx.kit.mat({ color: '#b9d3e0', opacity: 0.3, roughness: 0.03 });
      const cols = ['#c0392b', '#2980b9', '#27ae60', '#8e44ad', '#f39c12', '#16a085'];
      for (const s of [-1, 1]) for (let i = 0; i < n; i++) {
        const z = -len / 2 + 3.5 + i * 7;
        ctx.merger.add('box', ctx.kit.mat({ color: '#efefef' }), [s * 10, 3, z], [6, 6, 6.6]);
        ctx.merger.add('box', glass, [s * 6.95, 1.6, z], [0.05, 3.2, 6]);
        const sign = cols[i % cols.length];
        ctx.merger.add('box', ctx.kit.mat({ color: sign, emissive: sign, emissiveIntensity: 2 }), [s * 6.9, 3.7, z], [0.1, 0.6, 4]);
      }
      ctx.merger.add('box', ctx.kit.mat({ color: '#f5f5f5', roughness: 0.9 }), [0, 7.5, 0], [26, 0.3, len]);
      for (let z = -len / 2 + 3; z < len / 2; z += 6) ctx.practical([0, 7, z], '#fff7ea', 0.15, 14, true, true);
    }
  },
  // ── Exteriors ──
  { id: 'city-street', name: 'City Street', category: 'exterior', description: 'Two-lane street with mid-rise buildings, lamps and parked cars.', params: [P('len', 'Street length', 40, 200, 10, 100), P('blocks', 'Buildings per side', 3, 16, 1, 8), P('height', 'Max height', 8, 60, 1, 24)], sky: daySky, build: (ctx) => street(ctx, { len: ctx.p('len'), blocks: ctx.p('blocks'), minH: 8, maxH: ctx.p('height'), colors: ['#b9a58e', '#8d8478', '#c9c1b3', '#9a5b45', '#6f7c85'], cars: 6, trees: true }) },
  { id: 'downtown', name: 'Downtown', category: 'exterior', description: 'High-rise canyon of towers.', params: [P('len', 'Street length', 60, 240, 10, 140), P('blocks', 'Towers per side', 3, 12, 1, 6), P('height', 'Max height', 40, 200, 5, 120)], sky: daySky, build: (ctx) => street(ctx, { len: ctx.p('len'), blocks: ctx.p('blocks'), minH: 40, maxH: ctx.p('height'), colors: ['#5c6f80', '#7a8794', '#3d4a56', '#9aa6b0'], cars: 8 }) },
  {
    id: 'residential', name: 'Residential Area', category: 'exterior', description: 'Suburban houses with lawns and trees.', params: [P('houses', 'Houses per side', 2, 10, 1, 5)], sky: daySky,
    build: (ctx) => {
      const n = ctx.p('houses');
      const len = n * 16 + 10;
      groundPlane(ctx, len + 40, 'grass', '#5d8a3a', 4);
      road(ctx, len + 20, 7, 'z');
      for (const s of [-1, 1]) {
        sidewalk(ctx, s * 4.5, 0, 2, len + 20);
        for (let i = 0; i < n; i++) {
          const z = -len / 2 + 8 + i * 16;
          const c = ['#e8dcc7', '#c9d6df', '#f2e4c9', '#d7c4b0', '#b9c7a5'][Math.floor(ctx.r() * 5)];
          building(ctx, s * 14, z, 9, 8, 5.5, c);
          ctx.merger.add('cone', ctx.kit.mat({ color: '#6a3b2c', roughness: 0.8 }), [s * 14, 7.8, z], [12.5, 3.5, 11.5], 45);
          tree(ctx, s * 8, z + 5, 0.7);
          ctx.merger.add('box', ctx.kit.mat({ color: '#8f8a80', map: 'concrete' }), [s * 7.5, 0.02, z - 2], [5, 0.04, 3]);
        }
      }
      ctx.prop('car', [2, 0, 5], 180, '#1f3d7a');
    }
  },
  {
    id: 'village', name: 'Village', category: 'exterior', description: 'Rural village with cottages around a dirt square.', params: [P('houses', 'Cottages', 4, 20, 1, 10)], sky: daySky,
    build: (ctx) => {
      terrain(ctx, 140, 70, 2.5, 0.04, ctx.kit.mat({ color: '#6b8a3e', map: 'grass', roughness: 0.95 }), 25);
      ctx.merger.add('cylinder', ctx.kit.mat({ color: '#8a6e4b', map: 'dirt' }), [0, 0.02, 0], [24, 0.05, 24], 0, 3);
      const n = ctx.p('houses');
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + ctx.r() * 0.3;
        const rr = 15 + ctx.r() * 8;
        const x = Math.cos(a) * rr;
        const z = Math.sin(a) * rr;
        const y = ctx.heightAt(x, z);
        const rot = (-a * 180) / Math.PI + 90;
        ctx.merger.add('box', ctx.kit.mat({ color: '#e8dcc0', map: 'concrete' }), [x, y + 1.6, z], [6, 3.2, 5], rot, 3);
        ctx.merger.add('cone', ctx.kit.mat({ color: '#7a5a3a', roughness: 0.95 }), [x, y + 4.2, z], [8, 2.2, 7], rot + 45);
      }
      for (let i = 0; i < 30; i++) {
        const a = ctx.r() * Math.PI * 2;
        const rr = 30 + ctx.r() * 35;
        tree(ctx, Math.cos(a) * rr, Math.sin(a) * rr, 0.6 + ctx.r() * 0.6);
      }
    }
  },
  {
    id: 'forest', name: 'Forest', category: 'exterior', description: 'Mixed forest on rolling terrain with clearing.', params: [P('trees', 'Tree count', 20, 400, 10, 160), P('clearing', 'Clearing radius', 3, 20, 1, 8), P('hills', 'Hill height', 0, 10, 0.5, 3)], sky: { ...daySky, coverage: 0.5 },
    build: (ctx) => {
      terrain(ctx, 160, 80, ctx.p('hills'), 0.05, ctx.kit.mat({ color: '#4f6b32', map: 'grass', roughness: 0.95, tiling: 1 }), ctx.p('clearing'));
      const n = ctx.p('trees');
      const cl = ctx.p('clearing');
      for (let i = 0; i < n; i++) {
        let x = 0;
        let z = 0;
        do {
          x = (ctx.r() - 0.5) * 150;
          z = (ctx.r() - 0.5) * 150;
        } while (Math.hypot(x, z) < cl + 2);
        tree(ctx, x, z, 0.7 + ctx.r() * 0.8, ctx.r() > 0.45 ? 'pine' : 'round');
      }
      for (let i = 0; i < 40; i++) rock(ctx, (ctx.r() - 0.5) * 120, (ctx.r() - 0.5) * 120, 0.5 + ctx.r() * 2);
      grassTufts(ctx, 600, 60);
    }
  },
  {
    id: 'beach', name: 'Beach', category: 'exterior', description: 'Sandy beach with sea, palms and rocks.', params: [P('palms', 'Palm trees', 0, 40, 1, 12)], sky: { ...daySky, elevation: 25, coverage: 0.2 },
    build: (ctx) => {
      const sand = ctx.kit.mat({ color: '#d8c095', map: 'sand', roughness: 0.95 });
      const pos: number[] = [];
      const nrm: number[] = [];
      const uv: number[] = [];
      const idx: number[] = [];
      const res = 60;
      const size = 200;
      const h = (x: number, z: number) => -z * 0.03 + Math.sin(x * 0.07) * 0.3 + Math.sin(z * 0.2 + x * 0.05) * 0.15;
      for (let j = 0; j <= res; j++) for (let i = 0; i <= res; i++) {
        const x = -size / 2 + (i * size) / res;
        const z = -size / 2 + (j * size) / res;
        pos.push(x, h(x, z), z);
        nrm.push(0, 1, 0.03);
        uv.push(x / 4, z / 4);
      }
      for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
        const a = j * (res + 1) + i;
        idx.push(a, a + res + 1, a + 1, a + 1, a + res + 1, a + res + 2);
      }
      ctx.merger.addRaw(sand, pos, nrm, uv, idx);
      ctx.setHeightFn(h);
      water(ctx, -0.6, 400, '#1f6f86');
      for (let i = 0; i < ctx.p('palms'); i++) tree(ctx, (ctx.r() - 0.5) * 120, -20 - ctx.r() * 50, 0.8 + ctx.r() * 0.4, 'palm');
      for (let i = 0; i < 12; i++) rock(ctx, (ctx.r() - 0.5) * 80, 10 + ctx.r() * 20, 0.6 + ctx.r() * 2);
    }
  },
  {
    id: 'mountain', name: 'Mountain Valley', category: 'exterior', description: 'Steep terrain with pines and a lake.', params: [P('height', 'Peak height', 10, 120, 5, 50), P('trees', 'Pines', 0, 300, 10, 120)], sky: { ...daySky, elevation: 30, coverage: 0.45 },
    build: (ctx) => {
      terrain(ctx, 400, 120, ctx.p('height'), 0.015, ctx.kit.mat({ color: '#6b6a5a', map: 'rock', roughness: 0.95 }), 20, -0.2);
      water(ctx, -0.4, 60, '#2b5d6e');
      for (let i = 0; i < ctx.p('trees'); i++) {
        const x = (ctx.r() - 0.5) * 300;
        const z = (ctx.r() - 0.5) * 300;
        if (Math.hypot(x, z) < 30) continue;
        tree(ctx, x, z, 0.8 + ctx.r() * 0.6, 'pine');
      }
    }
  },
  {
    id: 'desert', name: 'Desert', category: 'exterior', description: 'Dunes, rock formations and a dirt road.', params: [P('dunes', 'Dune height', 0, 20, 0.5, 6)], sky: { ...daySky, elevation: 55, coverage: 0.05, turbidity: 4 },
    build: (ctx) => {
      terrain(ctx, 300, 90, ctx.p('dunes'), 0.025, ctx.kit.mat({ color: '#d9b67c', map: 'sand', roughness: 0.95 }), 12);
      ctx.merger.add('box', ctx.kit.mat({ color: '#9c7a50', map: 'dirt' }), [0, 0.01, 0], [6, 0.02, 300], 0, 4);
      for (let i = 0; i < 18; i++) {
        const x = (ctx.r() - 0.5) * 220;
        const z = (ctx.r() - 0.5) * 220;
        if (Math.abs(x) < 8) continue;
        const s = 2 + ctx.r() * 8;
        ctx.merger.add('box', ctx.kit.mat({ color: '#a0603c', map: 'rock' }), [x, ctx.heightAt(x, z) + s / 2, z], [s * 1.2, s, s], ctx.r() * 90, 3);
      }
    }
  },
  {
    id: 'highway', name: 'Highway', category: 'exterior', description: 'Four-lane highway with barriers and traffic.', params: [P('cars', 'Vehicles', 0, 30, 1, 10)], sky: daySky,
    build: (ctx) => {
      groundPlane(ctx, 400, 'grass', '#7f8a55', 6);
      road(ctx, 400, 16, 'z');
      const barrier = ctx.kit.mat({ color: '#b8b8b2', map: 'concrete' });
      ctx.merger.add('box', barrier, [0, 0.45, 0], [0.5, 0.9, 400], 0, 2);
      for (const s of [-1, 1]) for (let z = -195; z < 200; z += 6) ctx.merger.add('box', ctx.kit.mat({ color: '#d0d0d0', metalness: 1, roughness: 0.3 }), [s * 8.4, 0.7, z], [0.08, 0.3, 6]);
      for (let i = 0; i < ctx.p('cars'); i++) {
        const lane = [-6, -2.5, 2.5, 6][Math.floor(ctx.r() * 4)];
        ctx.prop(['car', 'suv', 'truck', 'bus'][Math.floor(ctx.r() * 4)], [lane, 0, (ctx.r() - 0.5) * 300], lane < 0 ? 0 : 180, ['#7a1f1f', '#1f3d7a', '#e0e0e0', '#222'][Math.floor(ctx.r() * 4)]);
      }
    }
  },
  {
    id: 'parking-lot', name: 'Parking Lot', category: 'exterior', description: 'Open-air lot with bays, cars and lights.', params: [P('cars', 'Parked cars', 0, 40, 1, 14)], sky: { ...nightSky },
    build: (ctx) => {
      groundPlane(ctx, 120, 'asphalt', '#4a4a4c', 6);
      const line = ctx.kit.mat({ color: '#f0f0f0', roughness: 0.6 });
      for (let row = -1; row <= 1; row += 2) for (let x = -30; x <= 30; x += 3) ctx.merger.add('box', line, [x, 0.012, row * 8], [0.12, 0.005, 5]);
      for (let i = 0; i < ctx.p('cars'); i++) {
        const x = -28.5 + Math.floor(ctx.r() * 20) * 3;
        const row = ctx.r() > 0.5 ? 1 : -1;
        ctx.prop(ctx.r() > 0.6 ? 'suv' : 'car', [x, 0, row * 8], row > 0 ? 180 : 0, ['#7a1f1f', '#1f3d7a', '#e0e0e0', '#222', '#9ba3a8'][Math.floor(ctx.r() * 5)]);
      }
      for (let x = -24; x <= 24; x += 16) {
        ctx.prop('street-lamp', [x, 0, 0], 0);
        ctx.practical([x, 5, 1.1], '#ffd9a8', 0.35, 26, false, true);
      }
    }
  },
  {
    id: 'industrial', name: 'Industrial Area', category: 'exterior', description: 'Factories, tanks, chimneys and a yard.', params: [], sky: { ...daySky, coverage: 0.7, turbidity: 6 },
    build: (ctx) => {
      groundPlane(ctx, 200, 'concrete', '#7a7770', 6);
      const metalM = ctx.kit.mat({ color: '#8b9197', map: 'metalplate', metalness: 0.6, roughness: 0.5 });
      for (let i = 0; i < 6; i++) {
        const x = -40 + i * 16;
        ctx.merger.add('box', metalM, [x, 6, -25], [14, 12, 20], 0, 6);
        ctx.merger.add('cylinder', ctx.kit.mat({ color: '#9a4a3a', map: 'brick' }), [x + 4, 16, -32], [2, 24, 2], 0, 3);
      }
      for (let i = 0; i < 4; i++) ctx.merger.add('cylinder', ctx.kit.mat({ color: '#d6d6d0', metalness: 0.7, roughness: 0.4 }), [-30 + i * 9, 5, 18], [7, 10, 7]);
      for (let i = 0; i < 8; i++) ctx.prop('generator', [(ctx.r() - 0.5) * 60, 0, (ctx.r() - 0.5) * 20], ctx.r() * 360);
      ctx.prop('truck', [8, 0, 4], 90);
    }
  },
  {
    id: 'construction-site', name: 'Construction Site', category: 'exterior', description: 'Concrete frame building, materials and machinery.', params: [P('floors', 'Floors', 1, 10, 1, 4)], sky: daySky,
    build: (ctx) => {
      groundPlane(ctx, 160, 'dirt', '#8c6d4f', 5);
      const conc = ctx.kit.mat({ color: '#9c9890', map: 'concrete' });
      const f = ctx.p('floors');
      for (let lv = 0; lv <= f; lv++) {
        ctx.merger.add('box', conc, [0, lv * 3.5, 0], [20, 0.3, 14], 0, 3);
        if (lv < f) for (let x = -9; x <= 9; x += 6) for (const z of [-6, 6]) ctx.merger.add('box', conc, [x, lv * 3.5 + 1.75, z], [0.5, 3.5, 0.5], 0, 2);
      }
      const yellow = ctx.kit.mat({ color: '#f2b705', roughness: 0.5 });
      ctx.merger.add('box', yellow, [16, (f + 3) * 1.75, -10], [1, (f + 3) * 3.5, 1]);
      ctx.merger.add('box', yellow, [8, (f + 3) * 3.5, -10], [24, 1, 1]);
      for (let i = 0; i < 6; i++) ctx.merger.add('box', ctx.kit.mat({ color: '#b28a5a', map: 'wood' }), [-15 + i * 1.3, 0.3, 12], [1.2, 0.6, 3]);
      ctx.prop('truck', [-14, 0, -2], 90, '#e8e8e8');
    }
  },
  {
    id: 'farm', name: 'Farm', category: 'exterior', description: 'Barn, crop rows and fences on open fields.', params: [P('rows', 'Crop rows', 4, 40, 1, 20)], sky: { ...daySky, elevation: 20 },
    build: (ctx) => {
      terrain(ctx, 220, 60, 1.5, 0.02, ctx.kit.mat({ color: '#7d9a4a', map: 'grass' }), 40);
      ctx.merger.add('box', ctx.kit.mat({ color: '#9b2d20', map: 'wood' }), [-15, 4, -15], [12, 8, 16], 0, 4);
      ctx.merger.add('cone', ctx.kit.mat({ color: '#4a4a48' }), [-15, 10, -15], [14, 4, 17.5], 45);
      const crop = ctx.kit.mat({ color: '#5f8a2a', roughness: 1 });
      for (let i = 0; i < ctx.p('rows'); i++) ctx.merger.add('box', crop, [5 + i * 1.2, 0.3, 10], [0.5, 0.6, 30]);
      const fence = ctx.kit.mat({ color: '#a58660', map: 'wood' });
      for (let x = -30; x <= 30; x += 2.5) {
        ctx.merger.add('box', fence, [x, 0.6, 30], [0.12, 1.2, 0.12]);
        ctx.merger.add('box', fence, [x, 0.9, 30], [2.5, 0.1, 0.05]);
      }
    }
  },
  {
    id: 'stadium', name: 'Stadium', category: 'exterior', description: 'Pitch with stands and floodlights.', params: [], sky: nightSky,
    build: (ctx) => {
      ctx.merger.add('box', ctx.kit.mat({ color: '#3f8a35', map: 'grass' }), [0, 0, 0], [70, 0.05, 110], 0, 4);
      const line = ctx.kit.mat({ color: '#f2f2f2' });
      ctx.merger.add('box', line, [0, 0.03, 0], [70, 0.01, 0.15]);
      for (const s of [-1, 1]) {
        ctx.merger.add('box', line, [s * 35, 0.03, 0], [0.15, 0.01, 110]);
        ctx.merger.add('box', line, [0, 0.03, s * 55], [70, 0.01, 0.15]);
      }
      const seat = ctx.kit.mat({ color: '#2a4d8f', roughness: 0.6 });
      for (let t = 0; t < 12; t++) for (const s of [-1, 1]) {
        ctx.merger.add('box', seat, [s * (42 + t * 1.2), 0.6 + t * 0.9, 0], [1.2, 0.5, 120]);
        ctx.merger.add('box', seat, [0, 0.6 + t * 0.9, s * (62 + t * 1.2)], [90, 0.5, 1.2]);
      }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        ctx.merger.add('box', ctx.kit.mat({ color: '#777', metalness: 1 }), [sx * 50, 20, sz * 70], [1, 40, 1]);
        ctx.merger.add('box', ctx.kit.mat({ color: '#fff', emissive: '#ffffff', emissiveIntensity: 8 }), [sx * 50, 40, sz * 70], [6, 3, 1]);
        ctx.practical([sx * 48, 38, sz * 67], '#f4f7ff', 4, 140, false, true);
      }
    }
  },
  {
    id: 'school', name: 'School Exterior', category: 'exterior', description: 'School building with yard, basketball court and flagpole.', params: [], sky: daySky,
    build: (ctx) => {
      groundPlane(ctx, 160, 'grass', '#6c9442', 5);
      ctx.merger.add('box', ctx.kit.mat({ color: '#9c9890', map: 'concrete' }), [0, 0.02, 10], [50, 0.04, 30], 0, 4);
      building(ctx, 0, -12, 50, 14, 10, '#c98d6a');
      ctx.merger.add('box', ctx.kit.mat({ color: '#b84c2f' }), [15, 0.04, 12], [15, 0.02, 26]);
      ctx.merger.add('cylinder', ctx.kit.mat({ color: '#cccccc', metalness: 1 }), [-15, 5, 5], [0.15, 10, 0.15]);
      ctx.merger.add('box', ctx.kit.mat({ color: '#c62828', twoSided: true }), [-14.2, 9.3, 5], [1.5, 1, 0.02]);
      for (let i = 0; i < 8; i++) tree(ctx, -40 + i * 11, 28, 0.7);
    }
  },
  {
    id: 'hospital-exterior', name: 'Hospital Exterior', category: 'exterior', description: 'Hospital facade with ambulance bay.', params: [], sky: daySky,
    build: (ctx) => {
      groundPlane(ctx, 180, 'asphalt', '#55555a', 6);
      building(ctx, 0, -20, 60, 20, 24, '#e6e9ea');
      ctx.merger.add('box', ctx.kit.mat({ color: '#d32f2f', emissive: '#ff3333', emissiveIntensity: 2 }), [0, 20, -9.8], [3, 3, 0.2]);
      ctx.merger.add('box', ctx.kit.mat({ color: '#d32f2f', emissive: '#ff3333', emissiveIntensity: 2 }), [0, 20, -9.8], [1, 3, 0.25]);
      ctx.merger.add('box', ctx.kit.mat({ color: '#d32f2f', emissive: '#ff3333', emissiveIntensity: 2 }), [0, 20, -9.8], [3, 1, 0.25]);
      ctx.merger.add('box', ctx.kit.mat({ color: '#f2f2f2', roughness: 0.5 }), [0, 4.2, -7], [16, 0.4, 8]);
      ctx.prop('ambulance', [-3, 0, -4], 180);
      ctx.prop('ambulance', [3.5, 0, -3], 160);
    }
  },
  // ── Special ──
  { id: 'abandoned', name: 'Abandoned Building', category: 'special', description: 'Derelict interior with debris and broken walls.', params: [], sky: { ...interiorSky, coverage: 0.8 }, build: (ctx) => { room(ctx, { w: 16, d: 12, h: 4, floor: 'concrete', floorColor: '#5e5a52', wall: '#7b7466', windows: true, ceiling: false, lights: 0 }); for (let i = 0; i < 40; i++) ctx.merger.add('box', ctx.kit.mat({ color: '#6d6a64', map: 'concrete' }), [(ctx.r() - 0.5) * 14, 0.15, (ctx.r() - 0.5) * 10], [0.2 + ctx.r() * 1, 0.1 + ctx.r() * 0.4, 0.2 + ctx.r() * 0.8], ctx.r() * 360, 1, ctx.r() * 30); ctx.prop('chair', [2, 0, 1], 37, '#3c3c3c'); ctx.prop('table', [-3, 0, 2], 12, '#4a3b2e'); } },
  { id: 'post-apocalyptic', name: 'Post-Apocalyptic City', category: 'special', description: 'Ruined street, wrecks and haze.', params: [P('len', 'Street length', 40, 200, 10, 100)], sky: { elevation: 15, azimuth: 250, clouds: 'flat', coverage: 0.85, turbidity: 10, fog: 0.02 }, build: (ctx) => street(ctx, { len: ctx.p('len'), blocks: 7, minH: 10, maxH: 35, colors: ['#6b665d', '#5a554c', '#7d756a'], ruin: 0.6, cars: 5, lamps: false }) },
  { id: 'haunted-house', name: 'Haunted House', category: 'special', description: 'Dark old mansion interior lit by candles.', params: [], sky: { ...nightSky, coverage: 0.7 }, build: (ctx) => { room(ctx, { w: 12, d: 10, h: 4.5, floor: 'wood', floorColor: '#3a2a1e', wall: '#3d2f3a', windows: true, lights: 0 }); scatterProps(ctx, [['armchair', -3, -2, 30, '#4a1c1c'], ['shelf', 5.5, -2, -90, '#2a1a10'], ['table', 0, 1, 10, '#2a1a10'], ['pillar', -5, 4, 0, '#5a5048'], ['pillar', 5, 4, 0, '#5a5048']]); for (const [x, z] of [[0, 1], [-2.5, -3.5], [4, 2.5]]) { ctx.merger.add('cylinder', ctx.kit.mat({ color: '#f2e8cf', emissive: '#ffb347', emissiveIntensity: 1.5 }), [x, 0.85, z], [0.05, 0.2, 0.05]); ctx.practical([x, 1.1, z], '#ff9a3c', 0.004, 6, true); } } },
  { id: 'tunnel', name: 'Underground Tunnel', category: 'special', description: 'Concrete tunnel with strip lights.', params: [P('len', 'Length', 30, 300, 10, 120)], sky: { ...nightSky, mode: 'color', color: '#050506' }, build: (ctx) => { const len = ctx.p('len'); const c = ctx.kit.mat({ color: '#8a877f', map: 'concrete' }); road(ctx, len, 8, 'z'); for (let i = 0; i < 16; i++) { const a = (i / 15) * 180; const x = Math.cos((a * Math.PI) / 180) * 6; const y = Math.sin((a * Math.PI) / 180) * 6; ctx.merger.add('box', c, [x, y, 0], [2.4, 0.4, len], 0, 3, 0, a + 90); } for (let z = -len / 2 + 5; z < len / 2; z += 10) { ctx.merger.add('box', ctx.kit.mat({ color: '#fff', emissive: '#e8f0ff', emissiveIntensity: 4 }), [0, 5.9, z], [0.3, 0.05, 3]); if (Math.abs(z) < 40) ctx.practical([0, 5.5, z], '#e8f0ff', 0.08, 14, true, true); } } },
  { id: 'space-station', name: 'Space Station', category: 'special', description: 'Sci-fi corridor module with panels and glowing trims.', params: [P('len', 'Length', 10, 80, 2, 30)], sky: { elevation: -30, azimuth: 0, clouds: 'none', coverage: 0, mode: 'color', color: '#02030a' }, build: (ctx) => { const len = ctx.p('len'); const wall = ctx.kit.mat({ color: '#c9cfd6', map: 'metalplate', metalness: 0.7, roughness: 0.35 }); for (let i = 0; i < 8; i++) { const a = (i / 8) * 360 + 22.5; const x = Math.cos((a * Math.PI) / 180) * 2.4; const y = Math.sin((a * Math.PI) / 180) * 2.4 + 2.2; ctx.merger.add('box', wall, [x, y, 0], [1.9, 0.15, len], 0, 2, 0, a + 90); } for (let z = -len / 2 + 2; z < len / 2; z += 4) { ctx.merger.add('box', ctx.kit.mat({ color: '#0ff', emissive: '#20d4ff', emissiveIntensity: 3 }), [0, 0.35, z], [3.2, 0.03, 0.1]); ctx.practical([0, 4.0, z], '#cfefff', 0.04, 8, true, true); } ctx.prop('scifi-pod', [1.2, 0.2, -len / 2 + 3]); ctx.prop('scifi-pod', [-1.2, 0.2, -len / 2 + 3]); } },
  { id: 'futuristic-city', name: 'Futuristic City', category: 'special', description: 'Neon-lit towers at night.', params: [P('len', 'Street length', 60, 240, 10, 140)], sky: { ...nightSky, coverage: 0.4, fog: 0.008 }, build: (ctx) => { street(ctx, { len: ctx.p('len'), blocks: 7, minH: 40, maxH: 150, colors: ['#1c2331', '#232b3d', '#151b26'], cars: 5 }); const neon = ['#ff2bd6', '#20d4ff', '#7c4dff', '#00ffa3']; for (let i = 0; i < 24; i++) { const c = neon[i % 4]; const s = ctx.r() > 0.5 ? 1 : -1; ctx.merger.add('box', ctx.kit.mat({ color: c, emissive: c, emissiveIntensity: 5 }), [s * 7.05, 4 + ctx.r() * 30, (ctx.r() - 0.5) * ctx.p('len')], [0.1, 0.5 + ctx.r() * 4, 2 + ctx.r() * 4]); } } },
  { id: 'medieval-village', name: 'Medieval Village', category: 'special', description: 'Timber houses, well and cobbled square.', params: [P('houses', 'Houses', 4, 20, 1, 10)], sky: { ...daySky, elevation: 25 }, build: (ctx) => { ENVIRONMENTS.find((e) => e.id === 'village')!.build(ctx); ctx.merger.add('cylinder', ctx.kit.mat({ color: '#8a8478', map: 'rock' }), [0, 0.5, 0], [2, 1, 2], 0, 1); ctx.prop('treasure-chest', [3, 0, 2], 30); } },
  { id: 'historical-city', name: 'Historical City', category: 'special', description: 'Old-town street with stone facades and columns.', params: [P('len', 'Street length', 40, 160, 10, 80)], sky: { ...daySky, elevation: 30 }, build: (ctx) => { street(ctx, { len: ctx.p('len'), blocks: 8, minH: 9, maxH: 16, colors: ['#d4c3a3', '#c2ad8a', '#b69b7b', '#e0d2b6'], cars: 0, trees: false }); for (let z = -30; z <= 30; z += 10) for (const s of [-1, 1]) ctx.prop('pillar', [s * 6.6, 0.15, z], 0, '#e6dcc6'); } },
  { id: 'fantasy-world', name: 'Fantasy World', category: 'special', description: 'Alien flora, glowing crystals and floating rocks.', params: [P('crystals', 'Crystals', 0, 40, 1, 14)], sky: { elevation: 12, azimuth: 300, clouds: 'flat', coverage: 0.5, turbidity: 3 }, build: (ctx) => { terrain(ctx, 200, 70, 4, 0.03, ctx.kit.mat({ color: '#4a6a8a', map: 'grass' }), 12); for (let i = 0; i < 50; i++) tree(ctx, (ctx.r() - 0.5) * 160, (ctx.r() - 0.5) * 160, 0.6 + ctx.r(), 'round'); for (let i = 0; i < ctx.p('crystals'); i++) { const x = (ctx.r() - 0.5) * 60; const z = (ctx.r() - 0.5) * 60; ctx.prop('crystal', [x, ctx.heightAt(x, z), z], ctx.r() * 360, ['#9b6bff', '#20d4ff', '#ff4fd8'][i % 3]); } for (let i = 0; i < 8; i++) ctx.merger.add('sphere', ctx.kit.mat({ color: '#6e6a80', map: 'rock' }), [(ctx.r() - 0.5) * 80, 15 + ctx.r() * 20, (ctx.r() - 0.5) * 80], [4 + ctx.r() * 6, 2 + ctx.r() * 3, 4 + ctx.r() * 6], ctx.r() * 360, 3); } },
  {
    id: 'open-terrain', name: 'Open Terrain (sculptable)', category: 'exterior', description: 'Open meadow to shape yourself: sculpt hills and paint trees, bushes and rocks (Environment → Terrain & vegetation).', params: [P('hills', 'Natural hills', 0, 6, 0.25, 0.4)], sky: daySky,
    build: (ctx) => terrain(ctx, 200, 100, ctx.p('hills'), 0.03, ctx.kit.mat({ color: '#64803c', map: 'grass', roughness: 0.95, tiling: 1 }), 15)
  },
  { id: 'empty', name: 'Empty Grid', category: 'special', description: 'Just a ground plane.', params: [], sky: daySky, build: (ctx) => groundPlane(ctx, 200, 'concrete', '#6d6d6d', 4) }
];

export function getEnvironment(id: string): EnvPreset {
  return ENVIRONMENTS.find((e) => e.id === id) ?? ENVIRONMENTS[0];
}

/** Resolve generator params with defaults. */
export function envParam(preset: EnvPreset, params: Record<string, number>, key: string): number {
  const d = preset.params.find((p) => p.key === key);
  const v = params[key];
  return v ?? d?.default ?? 0;
}

export { getProp };
