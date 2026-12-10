import {
  Asset,
  BoundingBox,
  Color,
  Entity,
  LIGHTFALLOFF_INVERSESQUARED,
  LIGHTFALLOFF_LINEAR,
  SHADOW_PCF3_32F,
  SHADOW_PCSS_32F,
  StandardMaterial,
  Vec3,
  type AppBase,
  type RenderComponent,
  type MeshInstance,
  type Texture
} from 'playcanvas';
import type { CameraData, CharacterData, LightData, MaterialOverride, ModelData, PropData, SceneObject, SplatData, Transform } from '@/project/types';
import { getProp } from './PropLibrary';
import { hexColor, type Kit } from './Kit';
import { Mannequin } from '@/characters/Mannequin';
import { AnimationStateMachine, gaitPose } from '@/characters/CharacterAnimator';
import { ANIMATION_CLIPS } from '@/characters/CharacterLibrary';
import { buildFixture, buildLightStand } from '@/lighting/LightRig';
import { buildCameraBody, buildRig, poseCraneRig } from '@/camera/CameraRig';
import { cranePivot, rigState, settleArm, trackAxis, type RigState } from '@/camera/RigConstraints';
import { candelaToIntensity, kelvinToRgb, luxToIntensity } from '@/camera/Optics';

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
  /** Height of the location's floor / stage / terrain under a world point at or below y. */
  groundBelow: (x: number, y: number, z: number) => number;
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
      this.matCache.clear();
    }
    applyMaterialOverride(this.model!, d.material, this.matCache, this.ctx);
  }
}

// ───────────────────── light ─────────────────────
export class LightView extends ObjectView {
  readonly emitter: Entity;
  private fixture: Entity | null = null;
  private stand: Entity | null = null;
  private standHeight = -1;
  private fixtureKey = '';
  /** Animated overrides from the timeline. */
  animOutput: number | null = null;
  animKelvin: number | null = null;
  constructor(ctx: ViewContext, obj: SceneObject) {
    super(ctx, obj);
    this.emitter = new Entity('emitter');
    this.emitter.setLocalEulerAngles(90, 0, 0); // light −Y → object −Z
    this.emitter.addComponent('light', { type: 'spot', castShadows: true, shadowType: SHADOW_PCF3_32F, falloffMode: LIGHTFALLOFF_INVERSESQUARED });
    this.root.addChild(this.emitter);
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
  protected updateData() {
    this.applyLight();
    const d = this.data;
    const key = `${d.fixtureId}|${d.showFixture}|${d.sizeM}|${d.type}|${d.useKelvin ? d.kelvin : d.color}|${Math.round(d.dimmer * 10)}`;
    if (key !== this.fixtureKey) {
      this.fixtureKey = key;
      this.fixture?.destroy();
      this.stand?.destroy();
      this.fixture = null;
      this.stand = null;
      if (d.showFixture) {
        const c = this.colorOf(d);
        const hex = `#${[c.r, c.g, c.b].map((v) => Math.round(Math.min(1, v) * 255).toString(16).padStart(2, '0')).join('')}`;
        this.fixture = buildFixture(this.ctx.kit, this.root, d, hex);
        this.standHeight = -1; // (re)built by updateStand with the ground under the light
      }
    }
  }
  /**
   * Keeps the light stand upright under the lamp whatever the lamp's aim, reaching down to the
   * surface below it (`groundBelow`: floor, stage, terrain). Called every frame by the engine.
   */
  updateStand(groundBelow: (x: number, y: number, z: number) => number) {
    const d = this.data;
    const want = d.showFixture && d.type !== 'directional' && this.obj.parentId === null && this.root.enabled;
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
    const l = this.emitter.light!;
    const type = d.type === 'area' ? 'spot' : d.type === 'point' ? 'omni' : d.type;
    if (l.type !== type) l.type = type;
    const out = (this.animOutput ?? d.output) * d.dimmer;
    l.intensity = d.type === 'directional' ? luxToIntensity(out) : candelaToIntensity(out);
    l.color = this.colorOf(d, this.animKelvin ?? d.kelvin);
    l.range = d.range;
    l.falloffMode = d.falloff === 'linear' ? LIGHTFALLOFF_LINEAR : LIGHTFALLOFF_INVERSESQUARED;
    l.innerConeAngle = Math.min(d.innerCone, d.outerCone - 0.5) / 2;
    l.outerConeAngle = d.outerCone / 2;
    l.castShadows = d.castShadows;
    l.shadowResolution = d.shadowResolution;
    l.shadowBias = d.shadowBias;
    l.normalOffsetBias = 0.04;
    const soft = d.softness > 0.55 && d.type !== 'directional';
    l.shadowType = soft ? SHADOW_PCSS_32F : SHADOW_PCF3_32F;
    if (soft) l.penumbraSize = 2 + d.sizeM * d.softness * 20;
    if (d.type === 'directional') {
      l.shadowDistance = 60;
      l.numCascades = 2;
    }
  }
  /** Incident illuminance (lux) at a point from this light (meter). */
  illuminanceAt(p: Vec3): number {
    const d = this.data;
    if (!this.root.enabled) return 0;
    const pos = this.emitter.getPosition();
    const dir = this.emitter.up.clone().mulScalar(-1);
    if (d.type === 'directional') return (this.animOutput ?? d.output) * d.dimmer;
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
    return (((this.animOutput ?? d.output) * d.dimmer) / (dist * dist)) * cone * range;
  }
}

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
  private groundBelow(x: number, y: number, z: number) {
    return this.ctx.groundBelow(x, y, z);
  }
  /** Render pose after shake and target tracking (world). */
  renderPosition = new Vec3();
  renderRotation = new Vec3();
  constructor(ctx: ViewContext, obj: SceneObject) {
    super(ctx, obj);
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
export class ModelView extends ObjectView {
  private model: Entity | null = null;
  private placeholder: Entity | null = null;
  private loadedId = '';
  private matCache = new Map<StandardMaterial, StandardMaterial>();
  private loading = false;
  protected updateData(prev: ModelData | null) {
    const d = this.obj.data as ModelData;
    if (d.assetId !== this.loadedId && !this.loading) void this.load(d.assetId);
    else if (this.model) {
      applyMaterialOverride(this.model, d.material, this.matCache, this.ctx);
      if (!prev || prev.clip !== d.clip) this.playClip();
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
  private async load(assetId: string) {
    this.loading = true;
    this.showPlaceholder(true);
    try {
      const res = await this.ctx.resolveAsset(assetId);
      if (!res) throw new Error('Asset not found in project storage');
      const asset = new Asset(res.fileName, 'container', { url: res.url, filename: res.fileName });
      this.ctx.app.assets.add(asset);
      await new Promise<void>((resolve, reject) => {
        asset.once('load', () => resolve());
        asset.once('error', (e: unknown) => reject(new Error(String(e))));
        this.ctx.app.assets.load(asset);
      });
      if (this.root.parent === null && !this.root.enabled) return;
      this.model?.destroy();
      const resource = asset.resource as { instantiateRenderEntity: () => Entity; animations: Asset[] };
      this.model = resource.instantiateRenderEntity();
      this.root.addChild(this.model);
      this.loadedId = assetId;
      let tris = 0;
      let meshes = 0;
      for (const r of this.model.findComponents('render') as RenderComponent[]) {
        r.castShadows = true;
        for (const mi of r.meshInstances) {
          meshes++;
          tris += (mi.mesh?.primitive[0]?.count ?? 0) / 3;
        }
      }
      const anims = resource.animations ?? [];
      if (anims.length) {
        this.model.addComponent('anim', { activate: true });
        for (const a of anims) this.model.anim!.assignAnimation(a.name, a.resource as never);
      }
      this.ctx.onAssetLoaded(this.obj.id, { animations: anims.map((a) => a.name), triangles: Math.round(tris), meshes });
      const d = this.obj.data as ModelData;
      applyMaterialOverride(this.model, d.material, this.matCache, this.ctx);
      this.playClip();
    } catch (e) {
      this.ctx.onError(`Could not load model "${this.obj.name}": ${(e as Error).message}`);
    } finally {
      this.loading = false;
      this.showPlaceholder(false);
    }
  }
  private playClip() {
    const d = this.obj.data as ModelData;
    const anim = this.model?.anim;
    if (!anim) return;
    if (d.clip) {
      try {
        anim.baseLayer?.transition(d.clip, 0.25);
        anim.playing = true;
      } catch {
        /* clip not present */
      }
    } else anim.playing = false;
  }
}

// ───────────────────── gaussian splat ─────────────────────
export class SplatView extends ObjectView {
  private splat: Entity | null = null;
  private loadedId = '';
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
      this.splat?.destroy();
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
