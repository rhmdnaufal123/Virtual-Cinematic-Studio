import {
  ADDRESS_REPEAT,
  BLEND_NORMAL,
  Color,
  Entity,
  FILTER_LINEAR,
  FILTER_LINEAR_MIPMAP_LINEAR,
  Mesh,
  MeshInstance,
  Quat,
  PIXELFORMAT_SRGBA8,
  RoundedBoxGeometry,
  StandardMaterial,
  Texture,
  Vec2,
  Vec3,
  type AppBase,
  type GraphicsDevice
} from 'playcanvas';

/**
 * Small construction kit used by the procedural model builders (props, characters, rigs,
 * environments). Shapes are unit-sized engine primitives scaled per part; materials are
 * cached PBR StandardMaterials (metal/roughness workflow).
 */

export type Shape = 'box' | 'sphere' | 'cylinder' | 'cone' | 'capsule' | 'torus' | 'plane' | 'rbox';

export interface PartOpts {
  pos?: [number, number, number];
  rot?: [number, number, number];
  /** Size of the part in metres (box extents / diameters / height). */
  size?: [number, number, number];
  mat: StandardMaterial;
  name?: string;
  shadows?: boolean;
}

export interface MatOpts {
  color: string;
  roughness?: number;
  metalness?: number;
  emissive?: string;
  emissiveIntensity?: number;
  opacity?: number;
  map?: TextureKind;
  tiling?: number;
  clearcoat?: number;
  twoSided?: boolean;
}

export type TextureKind = 'asphalt' | 'grass' | 'concrete' | 'wood' | 'tiles' | 'sand' | 'dirt' | 'fabric' | 'brick' | 'rock' | 'snow' | 'carpet' | 'metalplate' | 'water';

const hexCache = new Map<string, Color>();
export function hexColor(hex: string): Color {
  let c = hexCache.get(hex);
  if (!c) {
    c = new Color();
    c.fromString(hex.length === 7 || hex.length === 9 ? hex : '#888888');
    hexCache.set(hex, c);
  }
  return c.clone();
}

/** Deterministic PRNG (mulberry32) for procedural content. */
export function rng(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Kit {
  readonly app: AppBase;
  readonly device: GraphicsDevice;
  private materials = new Map<string, StandardMaterial>();
  private textures = new Map<string, Texture>();
  private roundedBox: Mesh | null = null;

  constructor(app: AppBase) {
    this.app = app;
    this.device = app.graphicsDevice;
  }

  mat(o: MatOpts): StandardMaterial {
    const key = JSON.stringify(o);
    let m = this.materials.get(key);
    if (m) return m;
    m = new StandardMaterial();
    m.name = `kit-${o.color}`;
    m.useMetalness = true;
    m.diffuse = hexColor(o.color);
    m.metalness = o.metalness ?? 0;
    m.gloss = 1 - (o.roughness ?? 0.6);
    if (o.emissive) {
      m.emissive = hexColor(o.emissive);
      m.emissiveIntensity = o.emissiveIntensity ?? 1;
    }
    if (o.opacity !== undefined && o.opacity < 1) {
      m.opacity = o.opacity;
      m.blendType = BLEND_NORMAL;
      m.depthWrite = false;
    }
    if (o.clearcoat) {
      m.clearCoat = o.clearcoat;
      m.clearCoatGloss = 0.9;
    }
    if (o.map) {
      const t = this.texture(o.map);
      m.diffuseMap = t;
      const tl = o.tiling ?? 1;
      m.diffuseMapTiling = new Vec2(tl, tl);
    }
    if (o.twoSided) m.cull = 0; // CULLFACE_NONE
    m.update();
    this.materials.set(key, m);
    return m;
  }

  /** Adds a primitive child part to `parent`. */
  part(parent: Entity, shape: Shape, o: PartOpts): Entity {
    const e = new Entity(o.name ?? shape);
    const castShadows = o.shadows ?? true;
    if (shape === 'rbox') {
      if (!this.roundedBox) {
        this.roundedBox = Mesh.fromGeometry(this.device, new RoundedBoxGeometry({ halfExtents: new Vec3(0.5, 0.5, 0.5), radius: 0.08, radiusSegments: 3 }));
        // the kit owns this shared mesh: without its own reference, removing the last part that
        // uses it destroys it (MeshInstance.destroy) and later parts draw a dead mesh
        this.roundedBox.incRefCount();
      }
      e.addComponent('render', { meshInstances: [], castShadows, receiveShadows: true });
      e.render!.meshInstances = [new MeshInstance(this.roundedBox, o.mat)];
    } else {
      e.addComponent('render', { type: shape, material: o.mat, castShadows, receiveShadows: true });
    }
    if (o.pos) e.setLocalPosition(o.pos[0], o.pos[1], o.pos[2]);
    if (o.rot) e.setLocalEulerAngles(o.rot[0], o.rot[1], o.rot[2]);
    if (o.size) {
      const [x, y, z] = o.size;
      // engine primitives: capsule is 1 wide × 2 tall
      if (shape === 'capsule') e.setLocalScale(x, y / 2, z);
      else e.setLocalScale(x, y, z);
    }
    parent.addChild(e);
    return e;
  }

  /** A part pointing from a to b (for limbs, poles, rails). Uses a cylinder / capsule / box. */
  strut(parent: Entity, a: [number, number, number], b: [number, number, number], thickness: number, mat: StandardMaterial, shape: 'cylinder' | 'capsule' | 'box' = 'cylinder'): Entity {
    const va = new Vec3(...a);
    const vb = new Vec3(...b);
    const mid = new Vec3().add2(va, vb).mulScalar(0.5);
    const dir = new Vec3().sub2(vb, va);
    const len = dir.length();
    const e = this.part(parent, shape, { pos: [mid.x, mid.y, mid.z], size: [thickness, shape === 'capsule' ? len + thickness : len, thickness], mat });
    // align local +Y with dir
    dir.normalize();
    const up = new Vec3(0, 1, 0);
    const axis = new Vec3().cross(up, dir);
    const angle = Math.acos(Math.max(-1, Math.min(1, up.dot(dir)))) * (180 / Math.PI);
    if (axis.length() < 1e-5) {
      if (dir.y < 0) e.setLocalEulerAngles(180, 0, 0);
    } else {
      axis.normalize();
      const q = new Quat();
      q.setFromAxisAngle(axis, angle);
      e.setLocalRotation(q);
    }
    return e;
  }

  /** Procedurally generated tiling colour texture (canvas noise patterns), cached. */
  texture(kind: TextureKind): Texture {
    let t = this.textures.get(kind);
    if (t) return t;
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    paintTexture(ctx, kind, size);
    t = new Texture(this.device, {
      name: `proc-${kind}`,
      width: size,
      height: size,
      format: PIXELFORMAT_SRGBA8,
      mipmaps: true,
      minFilter: FILTER_LINEAR_MIPMAP_LINEAR,
      magFilter: FILTER_LINEAR,
      addressU: ADDRESS_REPEAT,
      addressV: ADDRESS_REPEAT,
      anisotropy: 8
    });
    t.setSource(canvas);
    this.textures.set(kind, t);
    return t;
  }

  destroy() {
    this.materials.forEach((m) => m.destroy());
    this.textures.forEach((t) => t.destroy());
    this.roundedBox?.decRefCount();
    this.roundedBox?.destroy();
    this.materials.clear();
    this.textures.clear();
  }
}

/** Value noise used by texture painters. */
function noiseField(size: number, cells: number, r: () => number): (x: number, y: number) => number {
  const g: number[] = [];
  for (let i = 0; i < cells * cells; i++) g.push(r());
  const at = (x: number, y: number) => g[((y % cells) + cells) % cells * cells + (((x % cells) + cells) % cells)];
  return (x, y) => {
    const fx = (x / size) * cells;
    const fy = (y / size) * cells;
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx);
    const sy = ty * ty * (3 - 2 * ty);
    const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * sx;
    const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * sx;
    return a + (b - a) * sy;
  };
}

function paintTexture(ctx: CanvasRenderingContext2D, kind: TextureKind, size: number) {
  const r = rng(kind.length * 7919 + kind.charCodeAt(0));
  const img = ctx.createImageData(size, size);
  const n1 = noiseField(size, 8, r);
  const n2 = noiseField(size, 32, r);
  const n3 = noiseField(size, 64, r);
  const base: Record<TextureKind, [number, number, number]> = {
    asphalt: [58, 58, 60],
    grass: [70, 104, 48],
    concrete: [150, 148, 142],
    wood: [140, 96, 60],
    tiles: [214, 212, 206],
    sand: [210, 188, 140],
    dirt: [110, 86, 60],
    fabric: [200, 200, 200],
    brick: [150, 70, 52],
    rock: [120, 116, 110],
    snow: [236, 240, 246],
    carpet: [190, 190, 190],
    metalplate: [160, 162, 166],
    water: [40, 80, 100]
  };
  const [br, bg, bb] = base[kind];
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let v = 0.55 * n1(x, y) + 0.3 * n2(x, y) + 0.15 * n3(x, y);
      let tint: [number, number, number] = [1, 1, 1];
      switch (kind) {
        case 'wood': {
          const ring = Math.sin((y / size) * 60 + n1(x, y) * 8) * 0.5 + 0.5;
          v = 0.7 + ring * 0.3 + n3(x, y) * 0.1;
          break;
        }
        case 'tiles': {
          const grout = x % 64 < 2 || y % 64 < 2;
          v = grout ? 0.55 : 0.92 + n3(x, y) * 0.08;
          break;
        }
        case 'brick': {
          const row = Math.floor(y / 32);
          const off = row % 2 ? 32 : 0;
          const mortar = y % 32 < 3 || (x + off) % 64 < 3;
          v = mortar ? 1.25 : 0.75 + n2(x, y) * 0.35;
          if (mortar) tint = [1.1, 1.6, 1.7];
          break;
        }
        case 'grass':
          tint = [1 - n2(x, y) * 0.2, 1 + n3(x, y) * 0.15, 1];
          v = 0.6 + v * 0.6;
          break;
        case 'asphalt':
          v = 0.75 + v * 0.35 + (r() > 0.97 ? 0.4 : 0);
          break;
        case 'metalplate': {
          const d = (x % 32) - 16 + ((y % 32) - 16);
          v = 0.85 + n3(x, y) * 0.15 + (Math.abs(d) < 2 && (Math.floor(x / 32) + Math.floor(y / 32)) % 2 ? 0.1 : 0);
          break;
        }
        case 'fabric':
          v = 0.85 + ((x + y) % 4 < 2 ? 0.08 : 0) + n3(x, y) * 0.07;
          break;
        default:
          v = 0.7 + v * 0.5;
      }
      const i = (y * size + x) * 4;
      img.data[i] = Math.min(255, br * v * tint[0]);
      img.data[i + 1] = Math.min(255, bg * v * tint[1]);
      img.data[i + 2] = Math.min(255, bb * v * tint[2]);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}
