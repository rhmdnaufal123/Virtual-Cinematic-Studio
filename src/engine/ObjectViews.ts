import { clipTime, resolveClip } from '@/animation/clips';
import {
  Asset,
  BoundingBox,
  Color,
  CULLFACE_NONE,
  BLEND_ADDITIVEALPHA,
  Entity,
  Mesh,
  MeshInstance,
  MorphInstance,
  PRIMITIVE_TRIANGLES,
  LIGHTFALLOFF_INVERSESQUARED,
  LIGHTFALLOFF_LINEAR,
  SHADOW_PCF3_32F,
  SHADOW_PCSS_32F,
  StandardMaterial,
  Vec3,
  Quat,
  AnimStateGraph,
  type AppBase,
  type RenderComponent,
  type Texture
} from 'playcanvas';
import type { CameraData, CharacterData, LightData, MaterialOverride, ModelData, PropData, SceneObject, SplatData, Transform } from '@/project/types';
import { destroyClones, type ContainerCache } from './ResourceManager';
import { classifyMaterial } from '@/assets/CharacterAnalysis';
import { classifyMaterials, materialPlan, type BakedClass, type EnvLighting, type MaterialPlan } from '@/lighting/EnvironmentRelight';
import { analyseEnvironment, ARCHITECTURE_ROLES } from '@/assets/EnvironmentAnalysis';
import { getProp } from './PropLibrary';
import { hexColor, type Kit } from './Kit';
import { Mannequin } from '@/characters/Mannequin';
import { AnimationStateMachine, gaitPose } from '@/characters/CharacterAnimator';
import { ANIMATION_CLIPS } from '@/characters/CharacterLibrary';
import { beamConeGeometry, buildFixture, buildHeadParts, buildLightStand, headFront } from '@/lighting/LightRig';
import { getFixture } from '@/lighting/Fixtures';
import { fxAnimated, fxSpatial, sampleFx, srgbToLinear } from '@/lighting/LedFx';
import { ledPath, lightStations, pathAt, stripGeometry, type StripGeometry } from '@/lighting/LedStrip';
import { buildCameraBody, buildRig, poseCraneRig } from '@/camera/CameraRig';
import { cranePivot, rigState, settleArm, trackAxis, type RigState } from '@/camera/RigConstraints';
import { LUX_PER_UNIT, candelaToIntensity, kelvinToRgb, luxToIntensity } from '@/camera/Optics';

/**
 * Shadow-map size ceiling for object lights, set by the engine from the graphics preset and
 * lowered by adaptive quality when the frame rate drops (Engine.adapt). Final renders use the
 * full preset value.
 */
export const shadowCap = { max: 4096 };

export interface ViewContext {
  app: AppBase;
  kit: Kit;
  resolveAsset: (id: string) => Promise<{ url: string; fileName: string } | null>;
  /** Cached texture for a project image asset (sRGB for colour maps, linear for data maps). */
  loadTexture: (assetId: string, srgb: boolean) => Promise<Texture | null>;
  onAssetLoaded: (objectId: string, info: { animations: string[]; triangles: number; meshes: number }) => void;
  onError: (msg: string) => void;
  /** Layer for camera-body geometry: drawn in the editor view, never by the PIP camera (which sits inside it). */
  bodyLayerId: number;
  /** Layer for stage-light haze beams (drawn by the views, never picked, ray-cast or snapped to); absent = no beams. */
  beamLayerId?: number;
  /** Height of the location's floor / stage / terrain under a world point at or below y. */
  groundBelow: (x: number, y: number, z: number) => number;
  /** Shared, reference-counted glTF containers (see ResourceManager). */
  containers: ContainerCache;
}

export interface TickInfo {
  /** Timeline time in seconds. */
  time: number;
  /** Wall-clock seconds (for blending / idle). */
  now: number;
  /** Timeline is playing or being scrubbed → deterministic timeline time drives animation. */
  timelineDriven: boolean;
  dt: number;
  lookup: (id: string) => ObjectView | undefined;
}

export function applyTransform(e: Entity, t: Transform) {
  e.setLocalPosition(t.position[0], t.position[1], t.position[2]);
  e.setLocalEulerAngles(t.rotation[0], t.rotation[1], t.rotation[2]);
  e.setLocalScale(t.scale[0], t.scale[1], t.scale[2]);
}

/** Tag used by picking to find the object that owns a mesh instance. */
export const OBJECT_ID = Symbol('objectId');

export function objectIdOf(node: { parent: unknown } | null): string | null {
  let n = node as (Entity & { [OBJECT_ID]?: string }) | null;
  while (n) {
    if (n[OBJECT_ID]) return n[OBJECT_ID]!;
    n = n.parent as typeof n;
  }
  return null;
}

type MapSlot = keyof MaterialOverride['maps'];
/** Material override map slot → StandardMaterial texture property, colour space. */
const MAP_SLOTS: Array<[MapSlot, 'diffuseMap' | 'normalMap' | 'glossMap' | 'metalnessMap' | 'aoMap' | 'emissiveMap' | 'opacityMap' | 'heightMap', boolean]> = [
  ['baseColor', 'diffuseMap', true],
  ['normal', 'normalMap', false],
  ['roughness', 'glossMap', false],
  ['metalness', 'metalnessMap', false],
  ['ao', 'aoMap', false],
  ['emissive', 'emissiveMap', true],
  ['opacity', 'opacityMap', false],
  ['height', 'heightMap', false]
];

type OverrideMat = StandardMaterial & { __mapsKey?: string };

function applyMaterialOverride(root: Entity, o: MaterialOverride | null, cache: Map<StandardMaterial, StandardMaterial>, ctx: ViewContext) {
  const renders = root.findComponents('render') as RenderComponent[];
  for (const r of renders)
    for (const mi of r.meshInstances) {
      const orig = (mi as MeshInstance & { __origMat?: StandardMaterial; __litMat?: StandardMaterial }).__origMat ?? (mi as MeshInstance & { __litMat?: StandardMaterial }).__litMat ?? (mi.material as StandardMaterial);
      (mi as MeshInstance & { __origMat?: StandardMaterial }).__origMat = orig;
      if (!o) {
        mi.material = orig;
        continue;
      }
      let m = cache.get(orig) as OverrideMat | undefined;
      if (!m) {
        m = orig.clone() as OverrideMat;
        cache.set(orig, m);
      }
      const maps = o.maps ?? {};
      m.useMetalness = true;
      m.diffuse = hexColor(o.baseColor);
      m.metalness = o.metalness;
      // roughness map: the shader multiplies map × scalar, then inverts to gloss
      m.glossInvert = !!maps.roughness;
      m.gloss = maps.roughness ? o.roughness : 1 - o.roughness;
      // an emissive map needs a non-black tint to show
      m.emissive = maps.emissive && o.emissive.toLowerCase() === '#000000' ? new Color(1, 1, 1) : hexColor(o.emissive);
      m.emissiveIntensity = o.emissiveIntensity;
      m.opacity = o.opacity;
      m.blendType = o.opacity < 1 || (maps.opacity && o.alphaCutoff <= 0) ? 2 : 3; // BLEND_NORMAL : BLEND_NONE
      m.alphaTest = o.alphaCutoff;
      m.clearCoat = o.clearcoat;
      m.clearCoatGloss = 1 - o.clearcoatRoughness;
      for (const [, prop] of MAP_SLOTS) {
        m[`${prop}Tiling`].set(o.tiling[0], o.tiling[1]);
        m[`${prop}Offset`].set(o.offset[0], o.offset[1]);
        m[`${prop}Rotation`] = o.rotation;
      }
      m.bumpiness = o.normalStrength;
      m.heightMapFactor = o.heightScale;
      m.refraction = o.transmission;
      m.refractionIndex = 1 / Math.max(1, o.ior);
      m.thickness = o.thickness;
      // texture maps: load asynchronously; ignore results if the maps changed meanwhile
      const key = JSON.stringify(maps);
      if (m.__mapsKey !== key) {
        m.__mapsKey = key;
        const mat = m;
        for (const [slot, prop, srgb] of MAP_SLOTS) {
          const id = maps[slot];
          if (!id) {
            mat[prop] = orig[prop] ?? null; // keep the model's own map where the override sets none
            continue;
          }
          void ctx.loadTexture(id, srgb).then((tex) => {
            if (mat.__mapsKey !== key) return;
            mat[prop] = tex;
            mat.update();
          });
        }
      }
      m.update();
      mi.material = m;
    }
}

/** Union of the world AABBs of all mesh instances below an entity. */
export function entityBounds(e: Entity, out = new BoundingBox()): BoundingBox | null {
  let found = false;
  const renders = e.findComponents('render') as RenderComponent[];
  for (const r of renders) {
    if (!r.entity.enabled) continue;
    for (const mi of r.meshInstances) {
      if (!found) {
        out.copy(mi.aabb);
        found = true;
      } else out.add(mi.aabb);
    }
  }
  const splats = e.findComponents('gsplat') as Array<{ customAabb: BoundingBox | null; instance?: { meshInstance?: MeshInstance } }>;
  for (const s of splats) {
    const mi = s.instance?.meshInstance;
    if (mi) {
      if (!found) out.copy(mi.aabb);
      else out.add(mi.aabb);
      found = true;
    }
  }
  return found ? out : null;
}

export abstract class ObjectView {
  readonly root: Entity;
  obj: SceneObject;
  constructor(protected ctx: ViewContext, obj: SceneObject) {
    this.obj = obj;
    this.root = new Entity(obj.name);
    (this.root as Entity & { [OBJECT_ID]?: string })[OBJECT_ID] = obj.id;
  }
  /** Called when the store object changed (by reference). */
  update(obj: SceneObject) {
    const prev = this.obj;
    this.obj = obj;
    if (prev.transform !== obj.transform) applyTransform(this.root, obj.transform);
    this.root.name = obj.name;
    this.root.enabled = obj.visible;
    if (prev.data !== obj.data) this.updateData(prev.data as never);
  }
  init() {
    applyTransform(this.root, this.obj.transform);
    this.root.enabled = this.obj.visible;
    this.updateData(null);
  }
  protected abstract updateData(prev: SceneObject['data'] | null): void;
  tick(_t: TickInfo) {}
  /** Point to aim focus / look-at at (e.g. character head). */
  focusPoint(): Vec3 {
    return this.root.getPosition().clone();
  }
  /** Centre of the visible meshes' world bounds (null when nothing is rendered). */
  protected boundsCentre(root: Entity = this.root): Vec3 | null {
    let lo: Vec3 | null = null;
    let hi: Vec3 | null = null;
    for (const r of root.findComponents('render') as unknown as Array<{ entity: Entity; enabled: boolean; meshInstances: readonly MeshInstance[] }>) {
      if (!r.entity.enabled || !r.enabled) continue;
      for (const mi of r.meshInstances) {
        const mn = mi.aabb.getMin();
        const mx = mi.aabb.getMax();
        if (!lo || !hi) {
          lo = mn.clone();
          hi = mx.clone();
        } else {
          lo.set(Math.min(lo.x, mn.x), Math.min(lo.y, mn.y), Math.min(lo.z, mn.z));
          hi.set(Math.max(hi.x, mx.x), Math.max(hi.y, mx.y), Math.max(hi.z, mx.z));
        }
      }
    }
    return lo && hi ? lo.add(hi).mulScalar(0.5) : null;
  }
  destroy() {
    this.root.destroy();
  }
}

// ───────────────────── group ─────────────────────
export class GroupView extends ObjectView {
  protected updateData() {}
}

// ───────────────────── prop ─────────────────────
export class PropView extends ObjectView {
  private model: Entity | null = null;
  private matCache = new Map<StandardMaterial, StandardMaterial>();
  protected updateData(prev: PropData | null) {
    const d = this.obj.data as PropData;
    if (!prev || prev.preset !== d.preset || prev.color !== d.color) {
      this.model?.destroy();
      const def = getProp(d.preset);
      this.model = new Entity('model');
      this.root.addChild(this.model);
      if (def) def.build(this.ctx.kit, this.model, d.color ?? def.color);
      else this.ctx.kit.part(this.model, 'box', { pos: [0, 0.5, 0], size: [1, 1, 1], mat: this.ctx.kit.mat({ color: '#888' }) });
      destroyClones(this.matCache);
    }
    applyMaterialOverride(this.model!, d.material, this.matCache, this.ctx);
  }
  /** A prop is focused (and aimed at) at its middle, not at its base on the floor. */
  focusPoint(): Vec3 {
    return this.boundsCentre() ?? this.root.getPosition().clone();
  }
  destroy() {
    super.destroy();
    destroyClones(this.matCache);
  }
}

// ───────────────────── light ─────────────────────
export class LightView extends ObjectView {
  /** Primary light component (station 0 of a strip; the only one for compact fixtures). */
  readonly emitter: Entity;
  /** Further light components spread along a strip (no shadows). */
  private extras: Entity[] = [];
  /** Strip positions (u) of the emitters, primary first. */
  private stations: number[] = [0.5];
  private fixture: Entity | null = null;
  private stand: Entity | null = null;
  private standHeight = -1;
  private fixtureKey = '';
  /** This light's own emissive material for the fixture's glowing face (animated). */
  private glow: StandardMaterial;
  private strip: { entity: Entity; mesh: Mesh; geom: StripGeometry; colors: Uint8ClampedArray; mat: StandardMaterial } | null = null;
  private stripKey = '';
  /** Real lights the engine's LED light budget allows this light (≤ led.lights). */
  lightBudget = Number.POSITIVE_INFINITY;
  /** Animated overrides from the timeline. */
  animOutput: number | null = null;
  animKelvin: number | null = null;
  /** Effect clock (s) and music level of the current frame. */
  private fxTime = 0;
  private music = 0;
  /** Level of the effect at the centre in the last update (readouts, tests). */
  fxLevel = 1;
  /** Exposure of the main view: caps the glow so lit faces keep their colour (see glowLimit). */
  private displayExposure = 1;
  /** Moving head: pan node (turns about the base's +Y) and tilt node (at the pivot; its −Z is the beam). */
  private yoke: Entity | null = null;
  private headNode: Entity | null = null;
  private headParts: Entity[] = [];
  /** Current pan / tilt of a moving head (degrees). */
  pan = 0;
  tilt = 0;
  /** Haze beam (stage fixtures with environment haze > 0). */
  private beam: { entity: Entity; mesh: Mesh; mat: StandardMaterial; key: string; len: number } | null = null;
  private haze = 0;
  constructor(ctx: ViewContext, obj: SceneObject) {
    super(ctx, obj);
    this.emitter = this.makeEmitter('emitter', true);
    this.glow = new StandardMaterial();
    this.glow.name = 'light-glow';
    this.glow.useMetalness = true;
    this.glow.diffuse = new Color(1, 1, 1);
    this.glow.gloss = 0.7;
    this.glow.emissive = new Color(1, 1, 1);
    this.glow.update();
  }
  private makeEmitter(name: string, shadows: boolean) {
    const e = new Entity(name);
    e.setLocalEulerAngles(90, 0, 0); // light −Y → object −Z
    e.addComponent('light', { type: 'spot', castShadows: shadows, shadowType: SHADOW_PCF3_32F, falloffMode: LIGHTFALLOFF_INVERSESQUARED });
    this.root.addChild(e);
    return e;
  }
  get data() {
    return this.obj.data as LightData;
  }
  colorOf(d: LightData, kelvin = d.kelvin) {
    if (d.useKelvin) {
      const [r, g, b] = kelvinToRgb(kelvin);
      return new Color(r, g, b);
    }
    return hexColor(d.color);
  }
  /** Real light components in use. */
  get lightCount() {
    return 1 + this.extras.length;
  }
  /** Real lights this light asks for (strips: its `lights` setting). */
  get lightsWanted() {
    const d = this.data;
    return d.led && d.type !== 'directional' ? Math.max(1, Math.min(8, Math.round(d.led.lights))) : 1;
  }
  protected updateData() {
    const d = this.data;
    const key = `${d.fixtureId}|${d.showFixture}|${d.sizeM}|${d.type}|${d.led ? JSON.stringify(d.led) : ''}|${!!d.head}`;
    if (key !== this.fixtureKey) {
      this.fixtureKey = key;
      this.fixture?.destroy();
      this.stand?.destroy();
      for (const e of this.headParts) e.destroy();
      this.headParts = [];
      this.fixture = null;
      this.stand = null;
      this.syncHeadNodes();
      if (d.showFixture) {
        this.fixture = buildFixture(this.ctx.kit, this.root, d, this.glow);
        if (this.yoke && this.headNode) this.headParts = buildHeadParts(this.ctx.kit, d, this.glow, this.yoke, this.headNode);
        this.standHeight = -1; // (re)built by updateStand with the ground under the light
      }
    }
    if (this.headNode && d.head && !this.headDriven) this.poseHead(d.head.pan, d.head.tilt);
    this.syncStrip();
    this.syncEmitters();
    this.applyLight();
    this.syncBeam();
  }
  /** True when the head has a yoke (moving-head fixture with head data). */
  get hasHead() {
    return !!this.headNode;
  }
  /** The engine poses the head every frame (programs / follow); the stored home is not re-applied then. */
  headDriven = false;
  /** Pan / tilt range and pivot of this fixture's yoke. */
  get headSpec() {
    return getFixture(this.data.fixtureId).head ?? null;
  }
  /** Node whose −Z is the beam and whose origin is its pivot (the head of a moving head, else the light itself). */
  get beamFrame(): Entity {
    return this.headNode ?? this.root;
  }
  /** Creates / removes the pan and tilt nodes and moves the emitters onto the head. */
  private syncHeadNodes() {
    const d = this.data;
    const spec = getFixture(d.fixtureId).head;
    const want = !!(spec && d.head && d.type !== 'directional');
    const emitters = [this.emitter, ...this.extras];
    if (want && spec) {
      if (!this.yoke) {
        this.yoke = new Entity('yoke');
        this.root.addChild(this.yoke);
        this.headNode = new Entity('head');
        this.yoke.addChild(this.headNode);
      }
      this.headNode!.setLocalPosition(0, spec.pivot, 0);
      for (const e of emitters) if (e.parent !== this.headNode) e.reparent(this.headNode!);
    } else if (this.yoke) {
      for (const e of emitters) if (e.parent !== this.root) e.reparent(this.root);
      this.beam?.entity.reparent(this.root);
      this.yoke.destroy();
      this.yoke = null;
      this.headNode = null;
    }
  }
  /** Turns the yoke and tilts the head (degrees; see MovingHead for the angle convention). */
  poseHead(pan: number, tilt: number) {
    if (!this.yoke || !this.headNode) return;
    this.pan = pan;
    this.tilt = tilt;
    this.yoke.setLocalEulerAngles(0, pan, 0);
    this.headNode.setLocalEulerAngles(90 - tilt, 0, 0);
  }
  /** Stage haze 0..1 from the environment: how visible beams are in the air. */
  setHaze(h: number) {
    const v = Math.max(0, Math.min(1, h || 0));
    if (v === this.haze) return;
    this.haze = v;
    this.syncBeam();
  }
  /** Builds / removes the haze beam of a stage fixture. */
  private syncBeam() {
    const d = this.data;
    const f = getFixture(d.fixtureId);
    const layer = this.ctx.beamLayerId;
    const want = layer !== undefined && this.haze > 0 && f.category === 'stage' && d.type === 'spot' && d.outerCone <= 120;
    const lens = Math.max(0.02, d.sizeM * 0.45);
    const key = want ? `${d.outerCone}|${d.innerCone}|${lens}` : '';
    if (this.beam && this.beam.key !== key) {
      this.beam.entity.destroy();
      this.beam.mat.destroy();
      this.beam.mesh.destroy();
      this.beam = null;
    }
    if (want && !this.beam) {
      const mesh = new Mesh(this.ctx.kit.device);
      const mat = new StandardMaterial();
      mat.name = 'stage-beam';
      mat.useLighting = false;
      mat.useSkybox = false;
      mat.diffuse = new Color(0, 0, 0);
      mat.specular = new Color(0, 0, 0);
      mat.emissive = new Color(1, 1, 1);
      mat.opacityVertexColor = true;
      mat.opacityVertexColorChannel = 'a';
      mat.blendType = BLEND_ADDITIVEALPHA;
      mat.depthWrite = false;
      mat.cull = CULLFACE_NONE;
      mat.update();
      const entity = new Entity('stage-beam');
      entity.addComponent('render', { meshInstances: [new MeshInstance(mesh, mat)], castShadows: false, receiveShadows: false, layers: [layer!] });
      this.beamFrame.addChild(entity);
      this.beam = { entity, mesh, mat, key, len: -1 };
      this.setBeamLength(Math.min(d.range || 30, 30));
    }
    if (this.beam && this.beam.entity.parent !== this.beamFrame) this.beam.entity.reparent(this.beamFrame);
    if (this.beam) this.beam.entity.setLocalPosition(0, 0, this.hasHead ? -headFront(d.fixtureId) : -0.01);
    this.applyOutput();
  }
  private setBeamLength(len: number) {
    const b = this.beam;
    if (!b || Math.abs(len - b.len) < Math.max(0.05, b.len * 0.02)) return;
    b.len = len;
    const d = this.data;
    const g = beamConeGeometry(d.outerCone / 2, Math.max(0.02, d.sizeM * 0.45), len);
    b.mesh.clear(true, false);
    b.mesh.setPositions(g.positions);
    b.mesh.setColors32(g.colors);
    b.mesh.setIndices(g.indices);
    b.mesh.update(PRIMITIVE_TRIANGLES);
  }
  /**
   * Shortens the beam where it meets the floor / stage under the fixture (it would otherwise pass
   * through it); `ground` is that surface's height. Called every frame for visible beams.
   */
  updateBeam(ground: number) {
    if (!this.beam) return;
    const d = this.data;
    const f = this.beamFrame;
    const p = this.beam.entity.getPosition();
    const dir = f.forward;
    let len = Math.min(d.range || 30, 30);
    if (dir.y < -1e-3 && p.y > ground) len = Math.min(len, (ground - p.y) / dir.y);
    this.setBeamLength(Math.max(0.2, len));
  }
  /** Swept strip mesh with one vertex-colour range per addressable pixel. */
  private syncStrip() {
    const d = this.data;
    const key = d.led && d.showFixture ? JSON.stringify(d.led) : '';
    if (key === this.stripKey) return;
    this.stripKey = key;
    if (this.strip) {
      this.strip.entity.destroy();
      this.strip.mat.destroy();
      this.strip = null;
    }
    if (!d.led || !d.showFixture) return;
    const geom = stripGeometry(d.led);
    const device = this.ctx.kit.device;
    const mesh = new Mesh(device);
    mesh.clear(true, false);
    const n = geom.positions.length / 3;
    const colors = new Uint8ClampedArray(n * 4).fill(255);
    mesh.setPositions(geom.positions);
    mesh.setNormals(geom.normals);
    mesh.setColors32(colors);
    mesh.setIndices(geom.indices);
    mesh.update(PRIMITIVE_TRIANGLES);
    const mat = new StandardMaterial();
    mat.name = 'led-strip';
    mat.useMetalness = true;
    const diffuser = d.led.profile === 'neon' || d.led.profile === 'tube' || d.led.profile === 'bar';
    mat.diffuse = diffuser ? new Color(0.85, 0.85, 0.85) : new Color(0.12, 0.12, 0.12);
    mat.gloss = diffuser ? 0.35 : 0.6;
    mat.emissive = new Color(1, 1, 1);
    mat.emissiveVertexColor = true;
    mat.cull = CULLFACE_NONE;
    mat.update();
    const entity = new Entity('led-strip');
    entity.addComponent('render', { meshInstances: [new MeshInstance(mesh, mat)], castShadows: false, receiveShadows: false });
    this.root.addChild(entity);
    this.strip = { entity, mesh, geom, colors, mat };
  }
  /** Primary + extra light components at their stations along the strip. */
  private syncEmitters() {
    const d = this.data;
    const count = d.led && d.type !== 'directional' ? Math.max(1, Math.min(this.lightsWanted, Math.floor(this.lightBudget))) : 1;
    const stations = d.led ? lightStations(count) : [0.5];
    const path = d.led ? ledPath(d.led) : null;
    while (this.extras.length > count - 1) this.extras.pop()!.destroy();
    while (this.extras.length < count - 1) this.extras.push(this.makeEmitter(`emitter-${this.extras.length + 1}`, false));
    this.stations = stations;
    const all = [this.emitter, ...this.extras];
    const front = this.headNode ? -headFront(d.fixtureId) : 0;
    for (const e of this.extras) if (this.headNode && e.parent !== this.headNode) e.reparent(this.headNode);
    all.forEach((e, i) => {
      if (!path) return void e.setLocalPosition(0, 0, front);
      const p = pathAt(path, stations[i]).pos;
      e.setLocalPosition(p[0], p[1], -0.02);
    });
  }
  /**
   * The main view's current exposure (engine scale). Emissive faces are capped to a few stops
   * over it: physically an LED or neon surface is thousands of times brighter than a night
   * room, and the tone mapper turns it white; real sensors clip per channel and keep the hue.
   */
  setDisplayExposure(e: number) {
    if (!(e > 0) || Math.abs(Math.log2(e / this.displayExposure)) < 0.1) return;
    this.displayExposure = e;
    this.applyOutput();
  }
  /** Surface luminance of the emitter in engine units (cd ÷ emitting area), and the display cap. */
  private glowLevel(d: LightData): number {
    const area = d.led ? Math.max(1e-4, ledPath(d.led).length * d.led.width) : Math.max(1e-3, d.sizeM * d.sizeM * 0.5);
    const nits = ((this.animOutput ?? d.output) * d.dimmer) / area;
    const physical = (nits * Math.PI) / LUX_PER_UNIT;
    return Math.min(physical, GLOW_DISPLAY_MAX / this.displayExposure);
  }
  /** Called by the engine when the LED light budget share changes. */
  setLightBudget(n: number) {
    if (n === this.lightBudget) return;
    this.lightBudget = n;
    if (this.data.led) {
      this.syncEmitters();
      this.applyLight();
    }
  }
  /**
   * Advances animated effects (called every frame by the engine). `t` is the effect clock in
   * seconds, `music` the soundtrack level 0..1.
   */
  tickFx(t: number, music: number) {
    const fx = this.data.fx;
    if (!fxAnimated(fx) && !(fx?.mode === 'music')) return;
    this.fxTime = t;
    this.music = music;
    this.applyOutput();
  }
  /**
   * Keeps the light stand upright under the lamp whatever the lamp's aim, reaching down to the
   * surface below it (`groundBelow`: floor, stage, terrain). Called every frame by the engine.
   */
  updateStand(groundBelow: (x: number, y: number, z: number) => number) {
    const d = this.data;
    const want = d.showFixture && d.type !== 'directional' && getFixture(d.fixtureId).stand && this.obj.parentId === null && this.root.enabled;
    if (!want) {
      if (this.stand) {
        this.stand.destroy();
        this.stand = null;
        this.standHeight = -1;
      }
      return;
    }
    const p = this.root.getPosition();
    const h = Math.max(0, p.y - groundBelow(p.x, p.y, p.z));
    if (!this.stand || Math.abs(h - this.standHeight) > 0.01) {
      this.stand?.destroy();
      this.stand = buildLightStand(this.ctx.kit, this.root, h);
      this.standHeight = h;
    }
    // upright, turned only with the lamp's heading
    const f = this.root.forward;
    const yaw = Math.abs(f.x) + Math.abs(f.z) > 1e-4 ? (Math.atan2(-f.x, -f.z) * 180) / Math.PI : 0;
    this.stand.setPosition(p);
    this.stand.setEulerAngles(0, yaw, 0);
  }
  applyLight() {
    const d = this.data;
    const type = d.type === 'area' ? 'spot' : d.type === 'point' ? 'omni' : d.type;
    const soft = d.softness > 0.55 && d.type !== 'directional';
    [this.emitter, ...this.extras].forEach((e, i) => {
      const l = e.light!;
      if (l.type !== type) l.type = type;
      l.range = d.range;
      l.falloffMode = d.falloff === 'linear' ? LIGHTFALLOFF_LINEAR : LIGHTFALLOFF_INVERSESQUARED;
      l.innerConeAngle = Math.min(d.innerCone, d.outerCone - 0.5) / 2;
      l.outerConeAngle = d.outerCone / 2;
      // only the primary emitter of a strip casts shadows (one shadow map per strip)
      l.castShadows = d.castShadows && i === 0;
      if (i > 0) return;
      l.shadowResolution = Math.min(d.shadowResolution, shadowCap.max);
      l.shadowBias = d.shadowBias;
      l.normalOffsetBias = 0.04;
      l.shadowType = soft ? SHADOW_PCSS_32F : SHADOW_PCF3_32F;
      if (soft) l.penumbraSize = 2 + d.sizeM * d.softness * 20;
      if (d.type === 'directional') {
        l.shadowDistance = 60;
        l.numCascades = 2;
      }
    });
    this.applyOutput();
  }
  /** Colour and intensity of every emitter, the fixture glow and the strip pixels (with effects). */
  private applyOutput() {
    const d = this.data;
    const c = this.colorOf(d, this.animKelvin ?? d.kelvin);
    const base: [number, number, number] = [c.r, c.g, c.b];
    const out = (this.animOutput ?? d.output) * d.dimmer;
    const all = [this.emitter, ...this.extras];
    const share = out / all.length;
    const fx = d.fx;
    all.forEach((e, i) => {
      const smp = sampleFx(fx, base, this.fxTime, this.stations[i] ?? 0.5, this.music);
      const l = e.light!;
      tmpLightColor.set(smp.rgb[0], smp.rgb[1], smp.rgb[2]);
      l.color = tmpLightColor;
      const v = share * smp.level;
      l.intensity = d.type === 'directional' ? luxToIntensity(v) : candelaToIntensity(v);
    });
    const mid = sampleFx(fx, base, this.fxTime, 0.5, this.music);
    this.fxLevel = mid.level;
    // fixture face: keep the colour non-black so the shader variant never changes
    this.glow.emissive = tmpLightColor.set(Math.max(1 / 255, mid.rgb[0]), Math.max(1 / 255, mid.rgb[1]), Math.max(1 / 255, mid.rgb[2]));
    this.glow.emissiveIntensity = this.glowLevel(d) * mid.level;
    this.glow.update();
    if (this.beam) {
      // visible haze: more output → denser beam (√ so a 3° beam and a wash both read), scaled by
      // haze and kept in display range by the view's exposure like the fixture glow
      const strength = Math.min(1, Math.sqrt(Math.max(0, out * mid.level) / 200000));
      this.beam.mat.emissive = tmpLightColor.set(mid.rgb[0], mid.rgb[1], mid.rgb[2]);
      this.beam.mat.emissiveIntensity = (this.haze * BEAM_DISPLAY * strength) / this.displayExposure;
      this.beam.mat.update();
      this.beam.entity.enabled = strength * this.haze > 1e-3;
    }
    const st = this.strip;
    if (st) {
      const spatial = fxSpatial(fx) && (d.led?.pixels ?? 1) > 1;
      st.geom.pixelRanges.forEach(([first, count], px) => {
        const smp = spatial ? sampleFx(fx, base, this.fxTime, st.geom.pixelU[px], this.music) : mid;
        const r = srgbToLinear(smp.rgb[0]) * smp.level * 255;
        const g = srgbToLinear(smp.rgb[1]) * smp.level * 255;
        const b = srgbToLinear(smp.rgb[2]) * smp.level * 255;
        for (let v = first; v < first + count; v++) {
          st.colors[v * 4] = r;
          st.colors[v * 4 + 1] = g;
          st.colors[v * 4 + 2] = b;
        }
      });
      st.mesh.setColors32(st.colors);
      st.mesh.update(PRIMITIVE_TRIANGLES, false);
      st.mat.emissiveIntensity = this.glowLevel(d);
      st.mat.update();
    }
  }
  /** Incident illuminance (lux) at a point from this light (meter), summed over its emitters. */
  illuminanceAt(p: Vec3): number {
    const d = this.data;
    if (!this.root.enabled) return 0;
    const total = (this.animOutput ?? d.output) * d.dimmer * this.fxLevel;
    if (d.type === 'directional') return total;
    const all = [this.emitter, ...this.extras];
    let lux = 0;
    for (const e of all) {
      const pos = e.getPosition();
      const dir = e.up.clone().mulScalar(-1);
      const to = new Vec3().sub2(p, pos);
      const dist = Math.max(0.1, to.length());
      to.mulScalar(1 / dist);
      let cone = 1;
      if (d.type !== 'point') {
        const ang = (Math.acos(Math.max(-1, Math.min(1, to.dot(dir)))) * 180) / Math.PI;
        const inner = d.innerCone / 2;
        const outer = d.outerCone / 2;
        cone = ang <= inner ? 1 : ang >= outer ? 0 : 1 - (ang - inner) / (outer - inner);
      }
      const range = d.range > 0 ? Math.max(0, 1 - Math.pow(dist / d.range, 4)) ** 2 : 1;
      lux += ((total / all.length) / (dist * dist)) * cone * range;
    }
    return lux;
  }
  destroy() {
    super.destroy();
    this.glow.destroy();
    this.strip?.mat.destroy();
    this.beam?.mat.destroy();
    this.beam?.mesh.destroy();
  }
}

const tmpLightColor = new Color();
/** Brightest a glowing fixture face is shown, in display units after exposure (≈ +2 stops over white). */
const GLOW_DISPLAY_MAX = 4;
/** Brightest a haze beam is drawn (display units at full haze and full output). */
const BEAM_DISPLAY = 0.9;

// ───────────────────── camera ─────────────────────
export class CameraView extends ObjectView {
  /** Head node: full camera orientation; the optical centre / sensor plane. */
  readonly head: Entity;
  private body: Entity | null = null;
  private rig: Entity | null = null;
  private rigFrame: Entity;
  private bodyKey = '';
  /** Rig state while the camera is being piloted (ahead of the saved one). */
  liveRig: RigState | null = null;
  /** Pose the camera had when it was loaded / created: the home for Reset Camera Position when none is saved. */
  readonly initialPose: { position: [number, number, number]; rotation: [number, number, number] };
  private groundBelow(x: number, y: number, z: number) {
    return this.ctx.groundBelow(x, y, z);
  }
  /** Render pose after shake and target tracking (world). */
  renderPosition = new Vec3();
  renderRotation = new Vec3();
  constructor(ctx: ViewContext, obj: SceneObject) {
    super(ctx, obj);
    this.initialPose = { position: [...obj.transform.position], rotation: [...obj.transform.rotation] };
    this.head = new Entity('head');
    this.root.addChild(this.head);
    this.rigFrame = new Entity('rig-frame');
    this.root.addChild(this.rigFrame);
  }
  get data() {
    return this.obj.data as CameraData;
  }
  protected updateData() {
    const d = this.data;
    const rs = rigState(d.rig, d.rigState);
    const span = d.rig === 'jib' || d.rig === 'crane' ? rs.arm : rs.length;
    const key = `${d.bodyId}|${d.lensId}|${d.settings.focalLengthMm}|${JSON.stringify(d.accessories)}|${d.showBody}|${d.color}`;
    this.rigKey = d.showBody ? `${d.rig}|${span}|${d.color}` : '';
    if (key === this.bodyKey) return;
    this.bodyKey = key;
    this.body?.destroy();
    this.body = null;
    if (!d.showBody) return;
    this.body = buildCameraBody(this.ctx.kit, this.head, d);
    for (const r of this.body.findComponents('render') as RenderComponent[]) r.layers = [this.ctx.bodyLayerId];
    if (this.bodyHidden) this.body.enabled = false;
  }
  private rigKey = '';
  private rigBuilt = '';
  private rigHeight = -1;
  private bodyHidden = false;
  /**
   * (Re)builds the support when its type / size changes or the head height above the floor
   * changes (legs, columns and stands reach the ground wherever the camera is moved).
   */
  private syncRig(height: number) {
    if (this.rigKey === this.rigBuilt && Math.abs(height - this.rigHeight) < 0.01) return;
    this.rig?.destroy();
    this.rig = null;
    this.rigBuilt = this.rigKey;
    this.rigHeight = height;
    if (!this.rigKey) return;
    const d = this.data;
    const rs = rigState(d.rig, d.rigState);
    this.rig = buildRig(this.ctx.kit, this.rigFrame, d.rig, height, d.rig === 'jib' || d.rig === 'crane' ? rs.arm : rs.length);
    if (this.bodyHidden) this.rig.enabled = false;
  }
  setBodyVisible(v: boolean) {
    this.bodyHidden = !v;
    if (this.body) this.body.enabled = v;
    if (this.rig) this.rig.enabled = v;
  }
  /** Places the support under the head: upright, its track / arm where the rig state puts them. */
  private poseRig() {
    const d = this.data;
    // heading from the forward vector (not euler readback): upright whatever the tilt
    const f = this.root.forward;
    const yaw = (Math.atan2(-f.x, -f.z) * 180) / Math.PI;
    this.rigFrame.setPosition(this.root.getPosition());
    const p0 = this.root.getPosition();
    const g0 = this.groundBelow(p0.x, p0.y, p0.z);
    this.syncRig(p0.y - g0);
    const st = this.liveRig ?? settleArm(d.rig, rigState(d.rig, d.rigState), p0.y, g0, yaw);
    if (d.rig === 'slider' || d.rig === 'dolly') {
      const axis = trackAxis(d.rig, st, yaw);
      this.rigFrame.setEulerAngles(0, d.rig === 'slider' ? axis + 90 : axis, 0);
      const track = this.rig?.findByName('track') as Entity | null;
      if (track) {
        if (d.rig === 'slider') track.setLocalPosition(-st.travel, 0, 0);
        else track.setLocalPosition(-st.truck, 0, st.travel);
      }
    } else if (d.rig === 'jib' || d.rig === 'crane') {
      this.rigFrame.setEulerAngles(0, 0, 0);
      if (this.rig) {
        const p = this.root.getPosition();
        const pivot = cranePivot([p.x, p.y, p.z], st, yaw);
        poseCraneRig(this.rig, p, pivot, this.groundBelow(pivot[0], pivot[1], pivot[2]));
      }
    } else {
      this.rigFrame.setEulerAngles(0, yaw, 0);
    }
  }
  tick(t: TickInfo) {
    const d = this.data;
    this.poseRig();
    // target tracking
    this.head.setLocalEulerAngles(0, 0, 0);
    this.head.setLocalPosition(0, 0, 0);
    if (d.targetId) {
      const target = t.lookup(d.targetId);
      if (target) {
        const p = target.focusPoint();
        const cur = this.head.getPosition();
        if (p.distance(cur) > 0.05) this.head.lookAt(p);
      }
    }
    // procedural shake for handheld / shoulder / steadicam
    if (d.shake > 0) {
      const tt = t.timelineDriven ? t.time : t.now;
      const a = d.shake;
      const n = (f: number, o: number) => Math.sin(tt * f + o) * 0.6 + Math.sin(tt * f * 2.13 + o * 1.7) * 0.3 + Math.sin(tt * f * 4.7 + o * 3.1) * 0.1;
      const e = this.head.getLocalEulerAngles();
      this.head.setLocalEulerAngles(e.x + n(1.3, 0.2) * 1.2 * a, e.y + n(1.1, 2.4) * 1.2 * a, e.z + n(0.9, 4.1) * 0.8 * a);
      this.head.setLocalPosition(n(1.7, 1.1) * 0.012 * a, n(2.1, 3.3) * 0.012 * a, 0);
    }
    this.renderPosition.copy(this.head.getPosition());
    this.renderRotation.copy(this.head.getEulerAngles());
  }
}


// ───────────────────── character ─────────────────────
export class CharacterView extends ObjectView {
  private mannequin: Mannequin;
  private sm: AnimationStateMachine;
  private buildKey = '';
  /** [speed, distance] from a gait track or a live character drive; overrides the clip. */
  gait: number[] | null = null;
  constructor(ctx: ViewContext, obj: SceneObject) {
    super(ctx, obj);
    const d = obj.data as CharacterData;
    this.mannequin = new Mannequin(ctx.kit, d);
    this.root.addChild(this.mannequin.root);
    this.sm = new AnimationStateMachine(d.clip);
  }
  get data() {
    return this.obj.data as CharacterData;
  }
  protected updateData() {
    const d = this.data;
    const key = JSON.stringify([d.preset, d.heightM, d.build, d.skinTone, d.colors]);
    if (key !== this.buildKey) {
      if (this.buildKey) this.mannequin.rebuild(d);
      this.buildKey = key;
    }
    this.sm.setClip(d.clip, performance.now() / 1000);
  }
  focusPoint() {
    return this.mannequin.headWorldPosition().clone();
  }
  tick(t: TickInfo) {
    const d = this.data;
    const localT = (t.timelineDriven ? t.time : t.now) * d.clipSpeed + d.clipOffset;
    const pose = this.gait ? gaitPose(this.gait[0], this.gait[1], localT) : this.sm.evaluate(localT, t.now);
    // look-at
    let yaw = 0;
    let pitch = 0;
    if (d.lookAtId) {
      const target = t.lookup(d.lookAtId);
      if (target) {
        const head = this.mannequin.headWorldPosition();
        const p = target.focusPoint();
        const local = new Vec3().sub2(p, head);
        // into character space (+Z forward)
        const inv = this.root.getRotation().clone().invert();
        inv.transformVector(local, local);
        yaw = Math.max(-70, Math.min(70, (Math.atan2(local.x, local.z) * 180) / Math.PI));
        pitch = Math.max(-40, Math.min(40, (-Math.atan2(local.y, Math.hypot(local.x, local.z)) * 180) / Math.PI));
      }
    }
    this.mannequin.applyPose(pose, d, yaw, pitch);
    // root motion: locomotion clips move the figure forward along its facing when driven by the timeline
    const clip = ANIMATION_CLIPS.find((c) => c.id === d.clip);
    if (!this.gait && d.rootMotion && clip && clip.speed > 0 && t.timelineDriven) {
      const dist = clip.speed * Math.max(0, t.time * d.clipSpeed);
      this.mannequin.root.setLocalPosition(0, 0, dist / Math.max(0.01, this.obj.transform.scale[2]));
    } else this.mannequin.root.setLocalPosition(0, 0, 0);
  }
}

// ───────────────────── imported model ─────────────────────
type AnimTrackLike = { name: string; duration: number };

export { clipTime, resolveClip };

export class ModelView extends ObjectView {
  private model: Entity | null = null;
  private placeholder: Entity | null = null;
  private loadedId = '';
  private matCache = new Map<StandardMaterial, StandardMaterial>();
  private groupCache = new Map<StandardMaterial, StandardMaterial>();
  private relightCache = new Map<StandardMaterial, StandardMaterial>();
  /** Relighting of the environment this part belongs to (null = materials as imported). */
  private relight: EnvLighting | null = null;
  private relightKey = '';
  private resource: unknown = null;
  private loading = false;
  /** 'loading' until the container is loaded and instantiated; 'error' with loadError when it failed */
  loadState: 'idle' | 'loading' | 'ready' | 'error' = 'idle';
  loadError: string | null = null;
  /** animation tracks by name, state name per clip */
  private tracks = new Map<string, { state: string; track: AnimTrackLike }>();
  private animKey = '';
  /** bone entities by name, and their rest rotation (pose offsets are applied on top) */
  private bones = new Map<string, { e: Entity; rest: Quat }>();
  private poseApplied = false;
  protected updateData(prev: ModelData | null) {
    const d = this.obj.data as ModelData;
    if (d.assetId !== this.loadedId && !this.loading) void this.load(d.assetId);
    else if (this.model) {
      applyMaterialOverride(this.model, d.material, this.matCache, this.ctx);
      this.applyGroups();
      this.applyRelight();
      if (!prev || prev.clip !== d.clip || prev.clipLoop !== d.clipLoop) this.setupAnim();
    }
  }
  private showPlaceholder(on: boolean) {
    if (on && !this.placeholder) {
      this.placeholder = new Entity('loading');
      this.ctx.kit.part(this.placeholder, 'box', { pos: [0, 0.5, 0], size: [1, 1, 1], mat: this.ctx.kit.mat({ color: '#3a7bd5', opacity: 0.25 }), shadows: false });
      this.root.addChild(this.placeholder);
    } else if (!on && this.placeholder) {
      this.placeholder.destroy();
      this.placeholder = null;
    }
  }
  /** Asset this view holds a container reference for (released on switch / destroy). */
  private heldId: string | null = null;
  private destroyed = false;
  private async load(assetId: string) {
    this.loading = true;
    this.loadState = 'loading';
    this.loadError = null;
    this.showPlaceholder(true);
    try {
      const { resource } = await this.ctx.containers.acquire(assetId);
      if (this.destroyed) {
        this.ctx.containers.release(assetId);
        return;
      }
      // drop the previous model and its container reference
      this.model?.destroy();
      this.model = null;
      destroyClones(this.matCache);
      destroyClones(this.groupCache);
      destroyClones(this.relightCache);
      if (this.heldId) this.ctx.containers.release(this.heldId);
      this.heldId = assetId;
      this.resource = resource;
      const d0 = this.obj.data as ModelData;
      this.model = (d0.node !== undefined ? instantiatePart(resource, d0.node, !!d0.subtree) : null) ?? resource.instantiateRenderEntity();
      this.root.addChild(this.model);
      this.loadedId = assetId;
      let tris = 0;
      let meshes = 0;
      for (const r of this.model.findComponents('render') as RenderComponent[]) {
        r.castShadows = true;
        r.receiveShadows = true;
        for (const mi of r.meshInstances) {
          meshes++;
          tris += (mi.mesh?.primitive[0]?.count ?? 0) / 3;
        }
      }
      // skeleton: bones are the entities the skin instances point at
      this.bones.clear();
      for (const r of this.model.findComponents('render') as RenderComponent[])
        for (const mi of r.meshInstances) for (const b of (mi.skinInstance?.bones ?? []) as Entity[]) if (b?.name && !this.bones.has(b.name)) this.bones.set(b.name, { e: b, rest: b.getLocalRotation().clone() });
      // clips by the track's own name (glTF name, else animation_<i>); the container's asset names
      // ("file.glb/animation/0") are not clip names
      const anims = (resource.animations ?? []) as Array<{ name: string; resource: AnimTrackLike }>;
      this.tracks.clear();
      anims.forEach((a, i) => {
        const name = a.resource?.name || `animation_${i}`;
        if (!this.tracks.has(name)) this.tracks.set(name, { state: `clip${i}`, track: a.resource });
      });
      this.animKey = '';
      this.ctx.onAssetLoaded(this.obj.id, { animations: [...this.tracks.keys()], triangles: Math.round(tris), meshes });
      const d = this.obj.data as ModelData;
      applyMaterialOverride(this.model, d.material, this.matCache, this.ctx);
      this.applyGroups();
      this.applyRelight();
      this.setupAnim();
      this.loadState = 'ready';
    } catch (e) {
      this.loadState = 'error';
      this.loadError = (e as Error).message;
      if (!this.destroyed) this.ctx.onError(`Could not load model "${this.obj.name}": ${(e as Error).message}`);
    } finally {
      this.loading = false;
      if (!this.destroyed) this.showPlaceholder(false);
    }
  }
  destroy() {
    this.destroyed = true;
    super.destroy(); // the model entity: its mesh instances drop their mesh references
    this.model = null;
    destroyClones(this.matCache);
    destroyClones(this.groupCache);
    destroyClones(this.relightCache);
    this.resource = null;
    this.bones.clear();
    if (this.heldId) this.ctx.containers.release(this.heldId);
    this.heldId = null;
  }

  /** Clip names of the loaded model and their durations (seconds). */
  clips(): Array<{ name: string; duration: number }> {
    return [...this.tracks.entries()].map(([name, t]) => ({ name, duration: t.track.duration }));
  }

  /**
   * Where focus and look-at aim: a rigged character's eyes (the midpoint of its eye bones), else its
   * head (between the head bone and the head-top end, about eye level), else the middle of the
   * model. The origin of an imported model is usually at its feet, which is no place to focus.
   */
  focusPoint(): Vec3 {
    if (this.bones.size) {
      const names = [...this.bones.keys()];
      const pick = (re: RegExp, not: RegExp) => names.filter((n) => re.test(n) && !not.test(n));
      const eyes = pick(/eye/i, /(brow|lid|lash|end|nub|target|socket)/i).slice(0, 2);
      if (eyes.length) {
        const p = new Vec3();
        for (const n of eyes) p.add(this.bones.get(n)!.e.getPosition());
        return p.mulScalar(1 / eyes.length);
      }
      const head = pick(/head/i, /(top|end|nub|front|tip|band|set|light)/i)[0];
      if (head) {
        const h = this.bones.get(head)!.e.getPosition().clone();
        const top = pick(/head.?(top|end)|head_?nub/i, /^$/)[0];
        return top ? h.add(this.bones.get(top)!.e.getPosition()).mulScalar(0.5) : h;
      }
      // no head bone: the top of the neck chain (the head sits right on it)
      const neck = pick(/neck/i, /(end|nub)/i);
      if (neck.length) return neck.map((n) => this.bones.get(n)!.e.getPosition()).reduce((a, b) => (b.y > a.y ? b : a)).clone();
    }
    return (this.model && this.boundsCentre(this.model)) || this.root.getPosition().clone();
  }

  /** True when the model is skinned: its mesh bounds then cover the pose loosely. */
  get skinned(): boolean {
    return this.bones.size > 0;
  }

  /** Bone segments (parent → child, world space) of the skeleton, for body-accurate focus rays. */
  boneSegments(): Array<[[number, number, number], [number, number, number]]> {
    const set = new Set([...this.bones.values()].map((b) => b.e));
    const out: Array<[[number, number, number], [number, number, number]]> = [];
    for (const b of set) {
      let p = b.parent as Entity | null;
      while (p && !set.has(p)) p = p.parent as Entity | null;
      if (!p) continue;
      const a = p.getPosition();
      const c = b.getPosition();
      out.push([
        [a.x, a.y, a.z],
        [c.x, c.y, c.z]
      ]);
    }
    return out;
  }

  /** Bone names of the loaded skeleton. */
  boneNames(): string[] {
    return [...this.bones.keys()];
  }

  /** Current clip time (s) of the active clip, or 0. */
  clipTimeNow(): number {
    return this.model?.anim?.baseLayer?.activeStateCurrentTime ?? 0;
  }

  /** Skeleton hierarchy (depth-first), depth counted in bones (non-bone nodes in between are skipped). */
  boneTree(): Array<{ name: string; depth: number }> {
    const set = new Set([...this.bones.values()].map((b) => b.e));
    const isRoot = (e: Entity) => {
      for (let p = e.parent as Entity | null; p; p = p.parent as Entity | null) if (set.has(p)) return false;
      return true;
    };
    const out: Array<{ name: string; depth: number }> = [];
    const walk = (e: Entity, depth: number) => {
      const bone = set.has(e);
      if (bone) out.push({ name: e.name, depth });
      for (const c of e.children) walk(c as Entity, bone ? depth + 1 : depth);
    };
    for (const b of set) if (isRoot(b)) walk(b, 0);
    return out;
  }

  /**
   * One state per clip in an explicit graph. (The engine's automatic graph is only built for clip
   * names without a dot, so "mixamo.com" clips never played.) The view sets the clip time every
   * frame, so playback follows the timeline and pausing / scrubbing are exact.
   */
  private setupAnim() {
    const model = this.model;
    if (!model) return;
    const d = this.obj.data as ModelData;
    const names = [...this.tracks.keys()];
    if (!names.length) return;
    const loop = d.clipLoop ?? true;
    const key = `${names.join('|')}#${loop}`;
    if (key !== this.animKey) {
      if (!model.anim) model.addComponent('anim', { activate: true });
      const anim = model.anim!;
      anim.loadStateGraph(
        new AnimStateGraph({
          layers: [{ name: 'Base', states: [{ name: 'START' }, ...names.map((n) => ({ name: this.tracks.get(n)!.state, speed: 1, loop }))], transitions: [] }],
          parameters: {}
        } as never)
      );
      for (const n of names) {
        const t = this.tracks.get(n)!;
        anim.baseLayer!.assignAnimation(t.state, t.track as never);
      }
      this.animKey = key;
    }
    const clip = resolveClip(d.clip, names);
    const anim = model.anim!;
    // the component and its layer both stop: the layer's time setter only evaluates the pose (and
    // writes the bones) while the layer itself is paused, so tick() drives every frame exactly
    anim.playing = false;
    if (clip) anim.baseLayer!.transition(this.tracks.get(clip)!.state, 0);
    anim.baseLayer!.playing = false;
  }

  tick(t: TickInfo) {
    const model = this.model;
    const d = this.obj.data as ModelData;
    const anim = model?.anim;
    const clip = resolveClip(d.clip, [...this.tracks.keys()]);
    if (anim?.baseLayer && clip) {
      const tr = this.tracks.get(clip)!;
      const playing = d.clipPlaying ?? true;
      // the timeline drives the clip while it plays or is scrubbed; otherwise it runs live
      const base = playing ? (t.timelineDriven ? t.time : t.now) : 0;
      anim.baseLayer.activeStateCurrentTime = clipTime(base, tr.track.duration, d.clipSpeed ?? 1, d.clipOffset ?? 0, d.clipLoop ?? true);
    }
    this.applyPose(d.pose);
  }

  /** Bone rotation offsets (degrees) on top of the animated (or rest) pose. */
  private applyPose(pose: ModelData['pose']) {
    const has = !!pose && Object.keys(pose).length > 0;
    if (!has && !this.poseApplied) return;
    const animated = !!this.model?.anim?.baseLayer && !!resolveClip((this.obj.data as ModelData).clip, [...this.tracks.keys()]);
    for (const [name, b] of this.bones) {
      const off = pose?.[name];
      // without an animation the bone starts from its rest rotation each frame (no accumulation)
      if (!animated) b.e.setLocalRotation(b.rest);
      if (off) {
        tmpQ.setFromEulerAngles(off[0], off[1], off[2]);
        b.e.setLocalRotation(tmpQ2.mul2(b.e.getLocalRotation(), tmpQ));
      }
    }
    this.poseApplied = has;
  }

  /** Sets the environment relighting for this part (engine, from the environment group). */
  setRelight(l: EnvLighting | null) {
    const key = l ? JSON.stringify(l) : '';
    if (key === this.relightKey) return;
    this.relightKey = key;
    this.relight = l;
    this.applyRelight();
  }

  /** Baked-lighting class of each of this model's materials (null before load). */
  materialClasses(): Map<StandardMaterial, BakedClass> | null {
    return this.resource ? classesFor(this.resource) : null;
  }

  /**
   * Scene-aware relighting (lighting/EnvironmentRelight): per material, a clone with the baked
   * light switched off / kept / blended and lighting on or off; the original material and its
   * textures stay untouched (switching back restores it). A material override wins.
   */
  private applyRelight() {
    const model = this.model;
    const d = this.obj.data as ModelData;
    if (!model || d.material) return;
    const l = this.relight;
    const classes = l && this.resource ? classesFor(this.resource) : null;
    for (const lc of model.findComponents('light') as Array<{ enabled: boolean }>) lc.enabled = l ? l.ownLights : true;
    const used = new Set<StandardMaterial>();
    for (const r of model.findComponents('render') as RenderComponent[])
      for (const mi of r.meshInstances) {
        const cur = mi.material as StandardMaterial;
        // the material as imported (a tinted group clone keeps its own base)
        const base = (mi as MeshInstance & { __origMat?: StandardMaterial }).__origMat ?? cur;
        (mi as MeshInstance & { __origMat?: StandardMaterial }).__origMat = base;
        const plan = l && classes ? materialPlan(classes.get(base) ?? 'lit', l) : null;
        if (!plan) {
          if (this.relightCache.has(base) && cur === this.relightCache.get(base)) mi.material = base;
          mi.receiveShadow = true;
          continue;
        }
        const key = JSON.stringify(plan);
        let m = this.relightCache.get(base) as (StandardMaterial & { __plan?: string }) | undefined;
        if (!m || m.__plan !== key) {
          if (m) m.destroy();
          m = relitMaterial(base, plan) as StandardMaterial & { __plan?: string };
          m.__plan = key;
          this.relightCache.set(base, m);
        }
        used.add(base);
        mi.material = m;
        mi.receiveShadow = plan.receiveShadows;
      }
    for (const [b, m] of this.relightCache)
      if (!used.has(b)) {
        m.destroy();
        this.relightCache.delete(b);
      }
  }

  /** Per material group (skin / hair / eyes / clothing) tint, roughness and visibility. */
  private applyGroups() {
    const model = this.model;
    const d = this.obj.data as ModelData;
    if (!model || d.material) return;
    const groups = d.materialGroups ?? {};
    for (const r of model.findComponents('render') as RenderComponent[])
      for (const mi of r.meshInstances) {
        const orig = (mi as MeshInstance & { __origMat?: StandardMaterial }).__origMat ?? (mi.material as StandardMaterial);
        (mi as MeshInstance & { __origMat?: StandardMaterial }).__origMat = orig;
        const g = groups[classifyMaterial(orig.name ?? '')];
        mi.visible = g?.visible !== false;
        if (!g || (g.tint === undefined && g.roughness === undefined)) {
          mi.material = orig;
          continue;
        }
        let m = this.groupCache.get(orig);
        if (!m) {
          m = orig.clone();
          this.groupCache.set(orig, m);
        }
        const tint = hexColor(g.tint ?? '#ffffff');
        m.diffuse.set(orig.diffuse.r * tint.r, orig.diffuse.g * tint.g, orig.diffuse.b * tint.b, 1);
        if (g.roughness !== undefined) {
          m.useMetalness = orig.useMetalness;
          m.gloss = orig.glossInvert ? g.roughness : 1 - g.roughness;
        }
        m.update();
        mi.material = m;
      }
  }
}

const tmpQ = new Quat();
const tmpQ2 = new Quat();

/** Baked-lighting classes of a loaded glTF container's materials (cached per container). */
const classCache = new WeakMap<object, Map<StandardMaterial, BakedClass>>();
function classesFor(resource: unknown): Map<StandardMaterial, BakedClass> {
  const r = resource as { data?: { gltf?: Record<string, unknown>; materials?: StandardMaterial[] } };
  const hit = classCache.get(r as object);
  if (hit) return hit;
  const out = new Map<StandardMaterial, BakedClass>();
  const json = r.data?.gltf as never;
  const mats = r.data?.materials ?? [];
  if (json) {
    // materials on floors / walls / ceilings: an emissive map there is a lightmap
    const arch = new Set<number>();
    try {
      const a = analyseEnvironment(json);
      const j = json as { nodes?: Array<{ mesh?: number }>; meshes?: Array<{ primitives: Array<{ material?: number }> }> };
      for (const p of a.parts) {
        if (!ARCHITECTURE_ROLES.includes(p.role)) continue;
        const mesh = j.nodes?.[p.node]?.mesh;
        for (const pr of mesh !== undefined ? j.meshes?.[mesh]?.primitives ?? [] : []) if (pr.material !== undefined) arch.add(pr.material);
      }
    } catch {
      // analysis is a hint only
    }
    const cls = classifyMaterials(json, arch);
    mats.forEach((m, i) => out.set(m, cls[i] ?? 'lit'));
  }
  classCache.set(r as object, out);
  return out;
}

/** A relit copy of an imported material (the original and its textures are not changed). */
function relitMaterial(orig: StandardMaterial, plan: MaterialPlan): StandardMaterial {
  const m = orig.clone();
  if (plan.albedoFromEmissive) {
    // KHR_materials_unlit: the glTF loader moved the colour to emissive; it becomes albedo again
    m.diffuse.copy(orig.emissive);
    m.diffuseMap = orig.emissiveMap;
    m.diffuseMapUv = orig.emissiveMapUv;
    m.diffuseMapTiling.copy(orig.emissiveMapTiling);
    m.diffuseMapOffset.copy(orig.emissiveMapOffset);
    m.diffuseMapRotation = orig.emissiveMapRotation;
    m.diffuseMapChannel = orig.emissiveMapChannel;
    m.diffuseVertexColor = orig.emissiveVertexColor;
    m.diffuseVertexColorChannel = orig.emissiveVertexColorChannel;
  }
  m.useLighting = plan.lit;
  m.useSkybox = plan.lit;
  m.diffuse.set(m.diffuse.r * plan.diffuseScale, m.diffuse.g * plan.diffuseScale, m.diffuse.b * plan.diffuseScale, m.diffuse.a);
  // the baked map stays on the material; only its strength changes (0 = off)
  m.emissiveIntensity = orig.emissiveIntensity * plan.emissiveScale;
  m.update();
  return m;
}

/** The parts of a loaded GLB container that instantiatePart reads (engine-internal, checked). */
interface GlbData {
  nodes: Entity[];
  gltf: { nodes: Array<{ mesh?: number; skin?: number }> };
  renders: Array<{ meshes: Array<Mesh | null> }>;
  materials: StandardMaterial[];
  meshDefaultMaterials: Record<number, number>;
}

/**
 * One node of a loaded GLB (an environment part), optionally with its children, as a new entity
 * at the origin (the object's transform places it). Meshes and materials are the container's own
 * (shared, nothing copied), so a hundred parts of one environment cost one download and one set
 * of GPU buffers. Skinned nodes return null (the caller shows the whole model instead).
 */
export function instantiatePart(resource: unknown, nodeIndex: number, subtree: boolean): Entity | null {
  const r = resource as { data?: GlbData; renders?: Asset[]; _defaultMaterial?: StandardMaterial };
  const glb = r.data;
  if (!glb?.nodes?.[nodeIndex] || !glb.gltf?.nodes || !glb.renders) return null;
  const index = new Map(glb.nodes.map((n, i) => [n, i]));
  let ok = true;
  const make = (node: Entity, deep: boolean, top: boolean): Entity => {
    const e = new Entity(node.name);
    if (!top) {
      e.setLocalPosition(node.getLocalPosition());
      e.setLocalRotation(node.getLocalRotation());
      e.setLocalScale(node.getLocalScale());
    }
    const i = index.get(node);
    const g = i !== undefined ? glb.gltf.nodes[i] : undefined;
    if (g?.skin !== undefined) ok = false;
    if (g?.mesh !== undefined && glb.renders[g.mesh]) {
      const mis: MeshInstance[] = [];
      for (const mesh of glb.renders[g.mesh].meshes) {
        if (!mesh) continue;
        const mi = glb.meshDefaultMaterials[mesh.id as number];
        const inst = new MeshInstance(mesh, mi === undefined ? r._defaultMaterial ?? new StandardMaterial() : glb.materials[mi]);
        if ((mesh as Mesh & { morph?: unknown }).morph) inst.morphInstance = new MorphInstance((mesh as Mesh & { morph: never }).morph);
        mis.push(inst);
      }
      if (mis.length) {
        e.addComponent('render', { type: 'asset', meshInstances: mis });
        const ra = r.renders?.[g.mesh];
        if (ra) e.render!.assignAsset(ra);
      }
    }
    if (deep) for (const c of node.children as Entity[]) e.addChild(make(c, true, false));
    return e;
  };
  const out = make(glb.nodes[nodeIndex], subtree, true);
  if (!ok) {
    out.destroy();
    return null;
  }
  return out;
}

// ───────────────────── gaussian splat ─────────────────────
export class SplatView extends ObjectView {
  private splat: Entity | null = null;
  private loadedId = '';
  private asset: Asset | null = null;
  private destroyed = false;
  private dropAsset() {
    if (!this.asset) return;
    this.ctx.app.assets.remove(this.asset);
    this.asset.unload();
    this.asset = null;
  }
  destroy() {
    this.destroyed = true;
    super.destroy();
    this.splat = null;
    this.dropAsset();
  }
  protected updateData() {
    const d = this.obj.data as SplatData;
    if (d.assetId !== this.loadedId) void this.load(d.assetId);
  }
  private async load(assetId: string) {
    this.loadedId = assetId;
    try {
      const res = await this.ctx.resolveAsset(assetId);
      if (!res) throw new Error('Asset not found');
      const asset = new Asset(res.fileName, 'gsplat', { url: res.url, filename: res.fileName });
      this.ctx.app.assets.add(asset);
      await new Promise<void>((resolve, reject) => {
        asset.once('load', () => resolve());
        asset.once('error', (e: unknown) => reject(new Error(String(e))));
        this.ctx.app.assets.load(asset);
      });
      if (this.destroyed || this.loadedId !== assetId) {
        this.ctx.app.assets.remove(asset);
        asset.unload();
        return;
      }
      this.splat?.destroy();
      this.dropAsset();
      this.asset = asset;
      this.splat = new Entity('gsplat');
      this.splat.addComponent('gsplat', { asset });
      this.root.addChild(this.splat);
      this.ctx.onAssetLoaded(this.obj.id, { animations: [], triangles: 0, meshes: 1 });
    } catch (e) {
      this.ctx.onError(`Could not load Gaussian splat "${this.obj.name}": ${(e as Error).message}`);
    }
  }
}

export function createView(ctx: ViewContext, obj: SceneObject): ObjectView {
  switch (obj.kind) {
    case 'prop':
      return new PropView(ctx, obj);
    case 'light':
      return new LightView(ctx, obj);
    case 'camera':
      return new CameraView(ctx, obj);
    case 'character':
      return new CharacterView(ctx, obj);
    case 'model':
      return new ModelView(ctx, obj);
    case 'splat':
      return new SplatView(ctx, obj);
    default:
      return new GroupView(ctx, obj);
  }
}
