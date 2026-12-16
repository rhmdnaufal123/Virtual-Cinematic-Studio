import {
  BLEND_NORMAL,
  CLOUDTYPE_FLAT,
  CLOUDTYPE_NONE,
  CLOUDTYPE_VOLUMETRIC,
  Color,
  Curve,
  CurveSet,
  DynamicSkyEffect,
  EMITTERSHAPE_BOX,
  EnvLighting,
  Entity,
  FOG_EXP2,
  FOG_NONE,
  LIGHTFALLOFF_INVERSESQUARED,
  PIXELFORMAT_RGBA8,
  Quat,
  SHADOW_PCF3_32F,
  StandardMaterial,
  Texture,
  Vec3,
  type AppBase,
  type CameraFrame
} from 'playcanvas';
import type { EnvironmentSettings } from '@/project/types';
import { envParam, getEnvironment, placeVegetation, type EnvContext } from '@/environments/EnvironmentLibrary';
import { decodeGrid, sampleGrid, type SculptGrid } from '@/environments/TerrainEdit';
import { getProp } from '@/engine/PropLibrary';
import { LUX_PER_UNIT, toEngineIntensity } from '@/camera/Optics';
import { hexColor, rng, type Kit } from './Kit';
import { MeshMerger } from './MeshMerger';
import { viewExposure } from '@/environments/TimeOfDay';
import { TriGrid } from './SnapWorld';
import type { Collider } from './NavigationController';

export interface PracticalLight {
  entity: Entity;
  baseIntensity: number;
  always: boolean;
}

/** Sun position for an hour of the day (simple mid-latitude arc, east → south → west). */
export function sunFromTime(hour: number): { elevation: number; azimuth: number } {
  const t = ((hour % 24) + 24) % 24;
  const elevation = 62 * Math.sin((Math.PI * (t - 6)) / 12);
  const azimuth = 90 + ((t - 6) / 12) * 180;
  return { elevation, azimuth };
}

/** Full-moon illuminance (lux) and the night sky's ambient (urban sky glow), lux. */
export const MOON_LUX = 0.3;
export const NIGHT_SKY_LUX = 2;

/**
 * Sky illuminance (lux) on a horizontal surface from the sky dome, sun excluded: daylight
 * scales with the sun height and fades through civil twilight (sun down to −6°) to the
 * night glow.
 */
export function skyIlluminance(sunLux: number, skyBrightness: number, elevation: number): number {
  const sunUp = Math.max(0, Math.sin((elevation * Math.PI) / 180));
  const twilight = Math.min(1, Math.max(0, (elevation + 6) / 10));
  return sunLux * 0.12 * skyBrightness * Math.max(sunUp, 0.02 * twilight * twilight) + NIGHT_SKY_LUX;
}

/** 0 at day … 1 at full night, from the sun elevation. */
export function nightFactor(elevation: number) {
  return Math.min(1, Math.max(0, (4 - elevation) / 10));
}

/**
 * Builds and updates the location: procedural set geometry, colliders, practical lights,
 * sun / dynamic sky / HDRI / solid colour backgrounds, fog and weather particles.
 */
export class EnvironmentManager {
  readonly root: Entity;
  readonly sun: Entity;
  sky: DynamicSkyEffect;
  colliders: Collider[] = [];
  heightAt: (x: number, z: number) => number = () => 0;
  /** Height without the sculpt layer (flatten brush targets absolute heights). */
  baseHeightAt: (x: number, z: number) => number = () => 0;
  /** True when the current location has natural terrain that the sculpt brush can shape. */
  sculptable = false;
  sculptGrid: SculptGrid | null = null;
  /** The location's triangles for snapping ray casts, rebuilt with the location. */
  snapGrid: TriGrid | null = null;
  /** Set dressing placed by the location (furniture etc.), separate entities. */
  propRoot: Entity | null = null;
  private builtEdit: EnvironmentSettings['terrainEdit'] = null;
  private builtVeg: EnvironmentSettings['vegetation'] | null = null;
  practicals: PracticalLight[] = [];
  private glowMats: Array<{ m: StandardMaterial; base: number }> = [];
  private buildKey = '';
  private lastSky = '';
  private weatherRoot: Entity;
  private rain: Entity | null = null;
  private snow: Entity | null = null;
  private dust: Entity | null = null;
  private hdriKey = '';
  private hdriTextures: Texture[] = [];
  nightAmount = 0;
  /** Approximate sky illuminance (lux) on a horizontal surface, used by the exposure meter. */
  skyLux = 0;
  sunLux = 0;
  sunDirection = new Vec3(0, -1, 0);
  envSettings: EnvironmentSettings | null = null;

  constructor(
    private app: AppBase,
    private kit: Kit,
    private frame: CameraFrame,
    private resolveAsset: (id: string) => Promise<{ url: string; fileName: string } | null>
  ) {
    this.root = new Entity('environment');
    app.root.addChild(this.root);
    this.weatherRoot = new Entity('weather');
    app.root.addChild(this.weatherRoot);
    this.sun = new Entity('sun');
    this.sun.addComponent('light', {
      type: 'directional',
      color: new Color(1, 0.96, 0.9),
      intensity: 2,
      castShadows: true,
      shadowType: SHADOW_PCF3_32F,
      shadowResolution: 2048,
      numCascades: 3,
      cascadeDistribution: 0.6,
      shadowDistance: 80,
      shadowBias: 0.2,
      normalOffsetBias: 0.05
    });
    app.root.addChild(this.sun);
    this.sky = new DynamicSkyEffect(app.graphicsDevice);
    this.sky.light = this.sun.light!;
    this.sky.haze = true;
    this.sky.hazeDensity = 0.0006;
    this.sky.lighting = true;
    // The effect's night defaults are in its own units (moon = 1, night glow ≈ 0.05): at this
    // project's photometric scale (1 unit = LUX_PER_UNIT lux) that is a moon at half the sun's
    // strength and a ~1800 lux night sky, which washed out every night scene. Use real values.
    this.sky.moonIntensity = toEngineIntensity(MOON_LUX / LUX_PER_UNIT);
    this.sky.nightBrightness = 0.052 * (NIGHT_SKY_LUX / 1800);
    frame.addEffect(this.sky);
  }

  /** Other camera frames (the PiP) that show the same dynamic sky and fog as the main view. */
  private mirrors: Array<{ frame: CameraFrame; sky: DynamicSkyEffect }> = [];

  /**
   * Gives another camera frame its own copy of the dynamic sky (a camera without the effect would
   * render the sky as the still environment atlas, without haze or moving clouds). The copy does
   * not drive the sun light and does not generate the scene's environment lighting: the main
   * view's sky does both, once.
   */
  attachFrame(frame: CameraFrame) {
    const sky = new DynamicSkyEffect(this.app.graphicsDevice);
    sky.lighting = false;
    frame.addEffect(sky);
    this.mirrors.push({ frame, sky });
    this.syncMirrors();
  }

  detachFrame(frame: CameraFrame) {
    const i = this.mirrors.findIndex((m) => m.frame === frame);
    if (i < 0) return;
    this.mirrors[i].sky.destroy();
    this.mirrors.splice(i, 1);
  }

  /** Copies the main sky and volumetric fog settings to the attached frames (cheap: property copies). */
  syncMirrors() {
    const a = this.sky;
    const vf = this.frame.volumetricFog;
    for (const { frame, sky } of this.mirrors) {
      sky.enabled = a.enabled;
      sky.azimuth = a.azimuth;
      sky.elevation = a.elevation;
      sky.turbidity = a.turbidity;
      sky.sunIntensity = a.sunIntensity;
      sky.luminance = a.luminance;
      sky.cloudType = a.cloudType;
      sky.cloudCoverage = a.cloudCoverage;
      sky.windSpeed = a.windSpeed;
      sky.haze = a.haze;
      sky.hazeDensity = a.hazeDensity;
      sky.moonIntensity = a.moonIntensity;
      sky.nightBrightness = a.nightBrightness;
      const f = frame.volumetricFog;
      f.enabled = vf.enabled;
      if (vf.enabled) {
        f.light = vf.light;
        f.density = vf.density;
        f.localSpotLights = vf.localSpotLights;
        f.tint = vf.tint;
      }
    }
  }

  /** Rebuilds geometry when preset/seed/params change; returns true if rebuilt. */
  sync(env: EnvironmentSettings, quality: { shadows: boolean; shadowResolution: number; clouds: 'none' | 'flat' | 'volumetric'; skyLighting: boolean; shadowCascades?: number }) {
    this.envSettings = env;
    const key = `${env.presetId}|${env.seed}|${JSON.stringify(env.params)}|${env.groundColor}`;
    let rebuilt = false;
    // sculpt / vegetation edits: immer keeps the same object while unchanged
    if (key !== this.buildKey || (env.terrainEdit ?? null) !== this.builtEdit || (env.vegetation ?? null) !== this.builtVeg) {
      this.buildKey = key;
      this.builtEdit = env.terrainEdit ?? null;
      this.builtVeg = env.vegetation ?? null;
      this.rebuild(env);
      rebuilt = true;
    }
    this.applySky(env, quality);
    this.applyWeather(env);
    return rebuilt;
  }

  private rebuild(env: EnvironmentSettings) {
    for (const c of [...this.root.children]) c.destroy();
    this.practicals = [];
    this.glowMats = [];
    this.colliders = [];
    const preset = getEnvironment(env.presetId);
    const merger = new MeshMerger();
    const r = rng(env.seed * 9973 + 17);
    let heightFn = (_x: number, _z: number) => 0;
    const grid = decodeGrid(env.terrainEdit);
    this.sculptGrid = grid;
    this.sculptable = false;
    const propRoot = new Entity('env-props');
    this.root.addChild(propRoot);
    const ctx: EnvContext = {
      kit: this.kit,
      merger,
      root: this.root,
      r,
      p: (k) => envParam(preset, env.params, k),
      prop: (id, pos, rotY = 0, color) => {
        const def = getProp(id);
        if (!def) return null;
        // keep an acting area free of set dressing (templates / user setting)
        const clear = env.params.__clear ?? 0;
        if (clear > 0 && Math.hypot(pos[0], pos[2]) < clear && pos[1] < 1.2) return null;
        const e = new Entity(id);
        propRoot.addChild(e);
        e.setLocalPosition(pos[0], pos[1], pos[2]);
        e.setLocalEulerAngles(0, rotY, 0);
        def.build(this.kit, e, color ?? def.color);
        const [w, h, d] = def.size;
        if (h > 0.6 && Math.max(w, d) > 0.4) {
          const a = (rotY * Math.PI) / 180;
          const ex = Math.abs(Math.cos(a)) * w * 0.5 + Math.abs(Math.sin(a)) * d * 0.5;
          const ez = Math.abs(Math.sin(a)) * w * 0.5 + Math.abs(Math.cos(a)) * d * 0.5;
          this.colliders.push({ min: [pos[0] - ex, pos[1], pos[2] - ez], max: [pos[0] + ex, pos[1] + h, pos[2] + ez] });
        }
        return e;
      },
      practical: (pos, color, intensity, range, always = false, spotDown = false) => {
        if (this.practicals.length >= 24) return; // keep the clustered light count reasonable
        const e = new Entity('practical');
        e.addComponent('light', {
          type: spotDown ? 'spot' : 'omni',
          color: hexColor(color),
          intensity,
          range,
          falloffMode: LIGHTFALLOFF_INVERSESQUARED,
          innerConeAngle: 50,
          outerConeAngle: 80,
          castShadows: false
        });
        e.setLocalPosition(pos[0], pos[1], pos[2]);
        this.root.addChild(e);
        this.practicals.push({ entity: e, baseIntensity: intensity, always });
      },
      nightGlow: (m) => this.glowMats.push({ m, base: m.emissiveIntensity }),
      setHeightFn: (fn) => {
        heightFn = fn;
      },
      heightAt: (x, z) => heightFn(x, z),
      terrainDelta: (x, z) => sampleGrid(grid, x, z),
      sculpted: !!grid,
      markTerrain: () => {
        this.sculptable = true;
      }
    };
    preset.build(ctx);
    for (const v of env.vegetation ?? []) placeVegetation(ctx, v);
    this.colliders.push(...merger.colliders);
    this.snapGrid = new TriGrid(merger.triangles());
    this.propRoot = propRoot;
    if (!merger.empty) merger.build(this.app.graphicsDevice, this.root, 'env-geometry', true);
    this.heightAt = heightFn;
    this.baseHeightAt = this.sculptable ? (x, z) => heightFn(x, z) - sampleGrid(grid, x, z) : heightFn;
  }

  private applySky(env: EnvironmentSettings, q: { shadows: boolean; shadowResolution: number; clouds: 'none' | 'flat' | 'volumetric'; skyLighting: boolean; shadowCascades?: number }) {
    const s = env.sky;
    const sunPos = s.useTimeOfDay ? sunFromTime(s.timeOfDay) : { elevation: s.elevation, azimuth: s.azimuth };
    const ambient = viewExposure(env).ambient;
    const key = JSON.stringify([s, sunPos, q, env.weather.fogDensity, env.weather.fogColor, env.weather.volumetricFog, ambient]);
    const light = this.sun.light!;
    light.castShadows = s.castShadows && q.shadows;
    light.shadowResolution = q.shadowResolution;
    light.numCascades = Math.max(1, Math.min(4, q.shadowCascades ?? 3));
    this.nightAmount = s.mode === 'dynamic' ? nightFactor(sunPos.elevation) : s.mode === 'color' ? 1 : 0;
    const elevRad = (sunPos.elevation * Math.PI) / 180;
    const sunUp = Math.max(0, Math.sin(elevRad));
    const clouds = s.clouds === 'none' ? 0 : s.cloudCoverage;
    if (key === this.lastSky) {
      this.updateNightLights();
      return;
    }
    this.lastSky = key;
    const scene = this.app.scene;
    if (s.mode === 'dynamic') {
      this.sky.enabled = true;
      this.sky.azimuth = sunPos.azimuth;
      this.sky.elevation = sunPos.elevation;
      this.sky.turbidity = s.turbidity;
      this.sky.sunIntensity = s.sunLux / LUX_PER_UNIT;
      this.sky.luminance = s.skyBrightness;
      const cloudType = q.clouds === 'none' || s.clouds === 'none' ? CLOUDTYPE_NONE : s.clouds === 'volumetric' && q.clouds === 'volumetric' ? CLOUDTYPE_VOLUMETRIC : CLOUDTYPE_FLAT;
      this.sky.cloudType = cloudType;
      this.sky.cloudCoverage = s.cloudCoverage;
      this.sky.windSpeed = 2 + env.weather.wind * 20;
      this.sky.haze = true;
      this.sky.hazeDensity = 0.0004 + env.weather.fogDensity * 0.5;
      this.sky.lighting = q.skyLighting;
      scene.fog.type = FOG_NONE;
      scene.skybox = null;
      this.releaseHdri();
      this.sunLux = (s.sunLux * Math.min(1, sunUp / 0.1)) * (1 - clouds * 0.6);
      this.skyLux = skyIlluminance(s.sunLux, s.skyBrightness, sunPos.elevation) * ambient;
      // the sky's environment lighting (ambient + reflections) scales with the ambient setting
      scene.skyboxIntensity = ambient;
      // low-power presets skip sky-based environment lighting: approximate it with a flat
      // sky-tinted ambient term of comparable illuminance so interiors don't go black
      if (q.skyLighting) scene.ambientLight = new Color(0, 0, 0);
      else {
        const a = (this.skyLux * 1.2) / LUX_PER_UNIT;
        scene.ambientLight = new Color(0.6 * a, 0.7 * a, 0.85 * a);
      }
    } else {
      this.sky.enabled = false;
      // manual sun / key directional light
      // light shines along local −Y: point local +Y at the sun (tilt from zenith, then azimuth)
      const q2 = new Quat().setFromEulerAngles(0, sunPos.azimuth, 0).mul(new Quat().setFromEulerAngles(90 - sunPos.elevation, 0, 0));
      this.sun.setRotation(q2);
      if (s.mode === 'color') {
        light.intensity = 0;
        this.sun.enabled = false;
        const c = hexColor(s.color);
        scene.envAtlas = null;
        scene.skybox = null;
        this.releaseHdri();
        const k = s.skyBrightness * 0.02 * ambient;
        scene.ambientLight = new Color(c.r * k, c.g * k, c.b * k);
        this.sunLux = 0;
        this.skyLux = 50 * s.skyBrightness * ambient;
      } else {
        this.sun.enabled = true;
        light.intensity = toEngineIntensity((s.sunLux / LUX_PER_UNIT) * Math.min(1, sunUp / 0.1));
        light.color = new Color(1, 0.96, 0.9);
        scene.ambientLight = new Color(0, 0, 0);
        this.sunLux = s.sunLux * Math.min(1, sunUp / 0.1);
        this.skyLux = 8000 * s.hdriIntensity * ambient;
        void this.loadHdri(env);
      }
      if (env.weather.fogDensity > 0) {
        scene.fog.type = FOG_EXP2;
        scene.fog.density = env.weather.fogDensity;
        scene.fog.color = hexColor(env.weather.fogColor);
      } else scene.fog.type = FOG_NONE;
    }
    if (s.mode !== 'color') this.sun.enabled = true;
    this.sunDirection.copy(this.sun.up).mulScalar(-1);
    // volumetric fog (engine effect; not lit by the dynamic sky — see docs)
    const vf = this.frame.volumetricFog;
    vf.enabled = env.weather.volumetricFog;
    if (env.weather.volumetricFog) {
      vf.light = this.sun.light!;
      vf.density = Math.max(0.002, env.weather.fogDensity * 4);
      vf.localSpotLights = true;
      vf.tint = hexColor(env.weather.fogColor);
    }
    this.frame.update();
    this.updateNightLights();
  }

  /** Practical lights and lit windows follow the night factor. */
  private updateNightLights() {
    const n = this.nightAmount;
    for (const p of this.practicals) {
      const k = p.always ? 1 : n;
      p.entity.enabled = k > 0.02;
      p.entity.light!.intensity = p.baseIntensity * k;
    }
    for (const g of this.glowMats) {
      const v = g.base * n;
      if (Math.abs(g.m.emissiveIntensity - v) > 1e-3) {
        g.m.emissiveIntensity = v;
        g.m.update();
      }
    }
  }

  /** Frees the HDRI cubemap and lighting atlas when the sky no longer uses them. */
  private releaseHdri() {
    for (const t of this.hdriTextures) t.destroy();
    this.hdriTextures = [];
    this.hdriKey = '';
  }

  private async loadHdri(env: EnvironmentSettings) {
    const id = env.sky.hdriAssetId;
    // rotation and intensity apply directly; only a different HDRI rebuilds the cubemap and the
    // lighting atlas (rebuilding on every slider step was expensive on iPad GPUs)
    const key = `${id}`;
    const scene = this.app.scene;
    if (key === this.hdriKey) {
      scene.skyboxIntensity = env.sky.hdriIntensity * viewExposure(env).ambient;
      if (id) scene.skyboxRotation = new Quat().setFromEulerAngles(0, env.sky.hdriRotation, 0);
      return;
    }
    this.hdriKey = key;
    if (!id) {
      for (const t of this.hdriTextures) t.destroy();
      this.hdriTextures = [];
      scene.skybox = null;
      scene.envAtlas = null;
      return;
    }
    const res = await this.resolveAsset(id);
    if (!res) return;
    const { Asset } = await import('playcanvas');
    const asset = new Asset(res.fileName, 'texture', { url: res.url, filename: res.fileName }, { mipmaps: false });
    this.app.assets.add(asset);
    await new Promise<void>((resolve, reject) => {
      asset.once('load', () => resolve());
      asset.once('error', (e: unknown) => reject(e));
      this.app.assets.load(asset);
    }).catch(() => null);
    const tex = asset.resource as Texture | undefined;
    const dropSource = () => {
      // the equirect source is only needed to build the cubemap and the lighting atlas
      this.app.assets.remove(asset);
      asset.unload();
    };
    if (!tex || this.hdriKey !== key) return dropSource(); // failed, or another HDRI was chosen meanwhile
    for (const t of this.hdriTextures) t.destroy();
    const skybox = EnvLighting.generateSkyboxCubemap(tex);
    const lighting = EnvLighting.generateLightingSource(tex);
    const atlas = EnvLighting.generateAtlas(lighting);
    lighting.destroy();
    dropSource();
    this.hdriTextures = [skybox, atlas];
    scene.skybox = skybox;
    scene.envAtlas = atlas;
    scene.skyboxIntensity = env.sky.hdriIntensity * viewExposure(env).ambient;
    scene.skyboxRotation = new Quat().setFromEulerAngles(0, env.sky.hdriRotation, 0);
  }

  // ───────────── weather ─────────────
  private particleTex(kind: 'rain' | 'snow' | 'dust') {
    const s = 32;
    const cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const g = cv.getContext('2d')!;
    const grad = g.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    const a = kind === 'rain' ? 0.6 : kind === 'snow' ? 1 : 0.35;
    grad.addColorStop(0, `rgba(255,255,255,${a})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    const t = new Texture(this.app.graphicsDevice, { width: s, height: s, format: PIXELFORMAT_RGBA8, mipmaps: true });
    t.setSource(cv);
    return t;
  }

  private makeEmitter(kind: 'rain' | 'snow' | 'dust'): Entity {
    const e = new Entity(kind);
    const n = kind === 'rain' ? 6000 : kind === 'snow' ? 4000 : 1500;
    const fall = kind === 'rain' ? -11 : kind === 'snow' ? -1.2 : -0.05;
    e.addComponent('particlesystem', {
      numParticles: n,
      lifetime: kind === 'rain' ? 1.6 : kind === 'snow' ? 12 : 14,
      rate: 0.0005,
      rate2: 0.002,
      emitterShape: EMITTERSHAPE_BOX,
      emitterExtents: new Vec3(40, kind === 'dust' ? 10 : 2, 40),
      velocityGraph: new CurveSet([[0, 0], [0, fall], [0, 0]]),
      velocityGraph2: new CurveSet([[0, kind === 'rain' ? 0 : 0.4], [0, fall * 1.2], [0, kind === 'rain' ? 0 : 0.4]]),
      scaleGraph: new Curve([0, kind === 'rain' ? 0.015 : kind === 'snow' ? 0.035 : 0.02]),
      alphaGraph: new Curve([0, 0, 0.1, 1, 0.9, 1, 1, 0]),
      colorMap: this.particleTex(kind),
      stretch: kind === 'rain' ? 0.06 : 0,
      alignToMotion: kind === 'rain',
      blendType: BLEND_NORMAL,
      depthWrite: false,
      lighting: false,
      loop: true,
      preWarm: true,
      localSpace: false
    } as never);
    this.weatherRoot.addChild(e);
    return e;
  }

  private applyWeather(env: EnvironmentSettings) {
    const w = env.weather;
    const set = (cur: Entity | null, kind: 'rain' | 'snow' | 'dust', amount: number): Entity | null => {
      if (amount <= 0) {
        if (cur) cur.enabled = false;
        return cur;
      }
      const e = cur ?? this.makeEmitter(kind);
      e.enabled = true;
      const ps = e.particlesystem!;
      const base = kind === 'rain' ? 6000 : kind === 'snow' ? 4000 : 1500;
      const n = Math.max(50, Math.round(base * amount));
      if (ps.numParticles !== n) ps.numParticles = n;
      ps.velocityGraph = new CurveSet([[0, w.wind * 4], [0, kind === 'rain' ? -11 : kind === 'snow' ? -1.2 : -0.05], [0, w.wind * 1.5]]);
      return e;
    };
    this.rain = set(this.rain, 'rain', w.rain);
    this.snow = set(this.snow, 'snow', w.snow);
    this.dust = set(this.dust, 'dust', w.dust);
  }

  /** Keeps the weather volume around the viewer. */
  followViewer(pos: Vec3) {
    for (const e of [this.rain, this.snow, this.dust]) if (e?.enabled) e.setPosition(pos.x, pos.y + (e === this.dust ? 2 : 12), pos.z);
  }

  destroy() {
    this.root.destroy();
    this.weatherRoot.destroy();
    this.sun.destroy();
    for (const t of this.hdriTextures) t.destroy();
  }
}
