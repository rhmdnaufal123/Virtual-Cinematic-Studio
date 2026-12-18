import {
  AutoExposureEffect,
  CameraFrame,
  Color,
  Entity,
  LensFlare,
  LensFlareEffect,
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  SSAOTYPE_COMBINE,
  SSAOTYPE_NONE,
  TONEMAP_ACES,
  TONEMAP_ACES2,
  TONEMAP_AGX,
  TONEMAP_FILMIC,
  TONEMAP_LINEAR,
  TONEMAP_NEUTRAL,
  Vec3,
  type AppBase,
  type Layer,
  type Texture,
  type RenderTarget
} from 'playcanvas';
import type { CameraData, PostFxSettings } from '@/project/types';
import { ExposureEffect, FalseColorEffect, FocusPeakingEffect, PipCompositeEffect, GrainEffect, LensDistortionEffect, ZebraEffect } from '@/rendering/PostEffects';
import { ExposureMeterEffect } from '@/rendering/ExposureMeter';
import { DEFAULT_POST } from '@/rendering/Looks';
import { CinematicDofEffect, resolveDofQuality, type DofQuality } from '@/rendering/CinematicDof';
import { DEFAULT_BOKEH } from '@/project/types';
import type { ResolvedOptics } from '@/camera/CameraOptics';
import { hexColor } from './Kit';

export interface QualitySettings {
  preset: QualityPreset;
  renderScale: number;
  msaa: 1 | 2 | 4;
  taa: boolean;
  ssao: boolean;
  bloom: boolean;
  dof: boolean;
  shadows: boolean;
  shadowResolution: number;
  clouds: 'none' | 'flat' | 'volumetric';
  skyLighting: boolean;
  lensFlares: boolean;
  grain: boolean;
  maxPixelRatio: number;
  adaptive: boolean;
  targetFps: number;
  /** Frame-rate cap for the editor viewport; 0 = display refresh rate. Captures ignore it. */
  fpsLimit: number;
  /** Anisotropic texture filtering (1 = off), clamped to what the GPU supports. */
  anisotropy: number;
  /**
   * Budget of real light components for LED strips / tubes / neon across the scene. Strips
   * asking for more share it out (at least one each); their glow stays fully visible.
   */
  ledLights: number;
  /**
   * Dynamic resolution: with adaptive quality on, the ladder also lowers the render resolution
   * (Auto); off, the resolution stays at renderScale (fixed 100 / 90 / 80 / 70 % or custom).
   * Absent = on.
   */
  dynamicResolution?: boolean;
  /** Sun shadow cascades (absent = 3); adaptive quality lowers it. */
  shadowCascades?: number;
  /** Render on demand: an idle view (nothing moving, no input) draws a keep-alive frame only. Absent = on. */
  onDemand?: boolean;
  /** Depth-of-field quality (kernel size and maximum blur); absent = balanced. A camera can override it. */
  dofQuality?: DofQuality;
  /**
   * How a render scale below 100 % reaches the output size (absent = spatial). MetalFX values are
   * only honoured by the native iPad host for final stills; the browser viewport treats them as
   * spatial and never reports MetalFX (see platform/NativeBridge, docs/METALFX.md).
   */
  upscaler?: Upscaler;
  /** Contrast-adaptive sharpening added while upscaling, 0-1 (absent = 0.35). */
  upscaleSharpness?: number;
}

export type Upscaler = 'native' | 'spatial' | 'temporal' | 'metalfx-spatial' | 'metalfx-temporal';

/** What the viewport upscaler actually did on the last frame (read from the render targets). */
export interface UpscaleState {
  /** requested setting */
  requested: Upscaler;
  /** technique in use: none (rendered at output size), spatial (bilinear + CAS) or temporal (TAA upscale) */
  active: 'none' | 'spatial' | 'temporal';
  inputWidth: number;
  inputHeight: number;
  outputWidth: number;
  outputHeight: number;
  sharpness: number;
}

export type QualityPreset = 'cinematic' | 'ultra' | 'high' | 'medium' | 'low' | 'tablet-high' | 'tablet-balanced' | 'tablet-performance' | 'mobile' | 'custom';

export const QUALITY_PRESETS: Record<Exclude<QualityPreset, 'custom'>, Omit<QualitySettings, 'preset'>> = {
  // render scale above 1 supersamples: the canvas is rendered larger than the screen and scaled down
  cinematic: { renderScale: 1.25, msaa: 1, taa: true, ssao: true, bloom: true, dof: true, shadows: true, shadowResolution: 4096, clouds: 'volumetric', skyLighting: true, lensFlares: true, grain: true, maxPixelRatio: 2, adaptive: false, targetFps: 24, fpsLimit: 0, anisotropy: 16, ledLights: 48 , dofQuality: 'ultra' },
  ultra: { renderScale: 1, msaa: 1, taa: true, ssao: true, bloom: true, dof: true, shadows: true, shadowResolution: 4096, clouds: 'volumetric', skyLighting: true, lensFlares: true, grain: true, maxPixelRatio: 2, adaptive: false, targetFps: 30, fpsLimit: 0, anisotropy: 16, ledLights: 48 , dofQuality: 'ultra' },
  high: { renderScale: 1, msaa: 4, taa: false, ssao: true, bloom: true, dof: true, shadows: true, shadowResolution: 2048, clouds: 'volumetric', skyLighting: true, lensFlares: true, grain: true, maxPixelRatio: 1.5, adaptive: false, targetFps: 30, fpsLimit: 0, anisotropy: 8, ledLights: 32 , dofQuality: 'cinematic' },
  medium: { renderScale: 1, msaa: 2, taa: false, ssao: false, bloom: true, dof: true, shadows: true, shadowResolution: 2048, clouds: 'flat', skyLighting: true, lensFlares: true, grain: true, maxPixelRatio: 1.25, adaptive: true, targetFps: 30, fpsLimit: 0, anisotropy: 4, ledLights: 24 , dofQuality: 'balanced' },
  low: { renderScale: 0.75, msaa: 1, taa: false, ssao: false, bloom: false, dof: false, shadows: true, shadowResolution: 1024, clouds: 'flat', skyLighting: true, lensFlares: false, grain: false, maxPixelRatio: 1, adaptive: true, targetFps: 30, fpsLimit: 0, anisotropy: 2, ledLights: 12 , dofQuality: 'performance' },
  // tablets (iPad 11" class, Retina 2× screens): pixel ratio capped, adaptive resolution and
  // adaptive shadows on, 60 fps cap for battery and heat; Performance holds 30 fps on older chips
  'tablet-high': { renderScale: 1, msaa: 2, taa: false, ssao: true, bloom: true, dof: true, shadows: true, shadowResolution: 2048, clouds: 'flat', skyLighting: true, lensFlares: true, grain: true, maxPixelRatio: 1.5, adaptive: true, targetFps: 40, fpsLimit: 60, anisotropy: 8, ledLights: 24 , dofQuality: 'balanced' },
  'tablet-balanced': { renderScale: 0.85, msaa: 1, taa: false, ssao: false, bloom: true, dof: true, shadows: true, shadowResolution: 1024, clouds: 'flat', skyLighting: true, lensFlares: false, grain: false, maxPixelRatio: 1.25, adaptive: true, targetFps: 30, fpsLimit: 60, anisotropy: 4, ledLights: 16 , dofQuality: 'performance' },
  'tablet-performance': { renderScale: 0.7, msaa: 1, taa: false, ssao: false, bloom: false, dof: false, shadows: true, shadowResolution: 1024, clouds: 'none', skyLighting: true, lensFlares: false, grain: false, maxPixelRatio: 1, adaptive: true, targetFps: 30, fpsLimit: 30, anisotropy: 2, ledLights: 8 , dofQuality: 'performance' },
  mobile: { renderScale: 0.6, msaa: 1, taa: false, ssao: false, bloom: false, dof: false, shadows: true, shadowResolution: 1024, clouds: 'none', skyLighting: false, lensFlares: false, grain: false, maxPixelRatio: 1, adaptive: true, targetFps: 30, fpsLimit: 30, anisotropy: 1, ledLights: 8 , dofQuality: 'performance' }
};

const TONEMAPS: Record<PostFxSettings['toneMapping'], number> = {
  aces: TONEMAP_ACES,
  aces2: TONEMAP_ACES2,
  filmic: TONEMAP_FILMIC,
  neutral: TONEMAP_NEUTRAL,
  agx: TONEMAP_AGX,
  linear: TONEMAP_LINEAR
};

const tmpColor = new Color();

/** Previous view-projection that sends every pixel off screen: the TAA resolve then ignores history. */
const OFFSCREEN_VIEWPROJ = new Float32Array([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 10, 10, 0, 1]);


/**
 * A rendering camera with its CameraFrame post stack: exposure, auto exposure, DOF, bloom,
 * grading, colour enhance, vignette, fringing (chromatic aberration), grain, lens distortion,
 * lens flares and an optional dynamic sky. Used for the main viewport, the PIP preview and the
 * multi-view tiles.
 */
export class CineView {
  readonly entity: Entity;
  readonly frame: CameraFrame;
  readonly exposure: ExposureEffect;
  readonly autoExposure: AutoExposureEffect;
  readonly grain: GrainEffect;
  readonly distortion: LensDistortionEffect;
  readonly flares: LensFlareEffect;
  readonly peaking: FocusPeakingEffect;
  readonly zebras: ZebraEffect;
  /** scene-luminance meter (inactive = no passes, no readback) */
  readonly meter: ExposureMeterEffect;
  readonly falseColor: FalseColorEffect;
  /** draws the PiP camera's finished frame into this view (main view only; inactive otherwise) */
  readonly pipComposite: PipCompositeEffect;
  /** Physically based depth of field with bokeh (replaces the engine DofEffect). */
  readonly dof: CinematicDofEffect;
  private sunFlare: LensFlare | null = null;
  private anamorphicFlare: LensFlare | null = null;

  constructor(
    app: AppBase,
    name: string,
    layers: Layer[],
    private flareShapes: Record<string, Texture>,
    renderTarget: RenderTarget | null = null
  ) {
    this.entity = new Entity(name);
    this.entity.addComponent('camera', {
      clearColor: new Color(0.06, 0.065, 0.075),
      nearClip: 0.05,
      farClip: 4000,
      fov: 40,
      layers: layers.map((l) => l.id)
    });
    app.root.addChild(this.entity);
    // an offscreen view (the PiP) must have its target before the frame builds its passes
    if (renderTarget) this.entity.camera!.renderTarget = renderTarget;
    const device = app.graphicsDevice;
    this.frame = new CameraFrame(app, this.entity.camera!);
    this.exposure = new ExposureEffect(device);
    this.autoExposure = new AutoExposureEffect(device);
    this.autoExposure.enabled = false;
    this.autoExposure.minEv = -14;
    this.autoExposure.maxEv = 14;
    this.grain = new GrainEffect(device);
    this.distortion = new LensDistortionEffect(device);
    this.flares = new LensFlareEffect(device);
    this.flares.shapes = flareShapes as never;
    this.flares.intensity = 0;
    this.dof = new CinematicDofEffect(device, this.entity.camera!);
    this.frame.addEffect(this.exposure);
    this.frame.addEffect(this.autoExposure);
    this.frame.addEffect(this.dof);
    this.frame.addEffect(this.distortion);
    this.frame.addEffect(this.flares);
    this.frame.addEffect(this.grain);
    this.peaking = new FocusPeakingEffect(device);
    this.meter = new ExposureMeterEffect(device);
    this.frame.addEffect(this.meter);
    this.falseColor = new FalseColorEffect(device);
    this.frame.addEffect(this.falseColor);
    this.zebras = new ZebraEffect(device);
    this.frame.addEffect(this.zebras);
    this.frame.addEffect(this.peaking);
    this.pipComposite = new PipCompositeEffect(device);
    this.frame.addEffect(this.pipComposite);
    this.frame.dof.enabled = false;
    this.frame.update();
  }

  get camera() {
    return this.entity.camera!;
  }

  /** Frames whose TAA history was discarded (for tests and the Performance Monitor). */
  historyResets = 0;

  /**
   * Discards the temporal AA history for the next frame (camera cut, jump of position or field of
   * view, new resolution), so no ghost of the previous shot blends in. The engine TAA has no reset:
   * its resolve takes only the current frame where the reprojected history falls off screen, so for
   * one frame the previous view-projection is replaced with one that maps everything off screen.
   * Depth of field is applied after the TAA resolve and never enters the history.
   */
  resetHistory() {
    const taa = this.frame.taa as unknown as { enabled: boolean; _pass?: { before: () => void; viewProjPrevId: { setValue(v: Float32Array): void } } | null };
    const pass = taa._pass;
    if (!taa.enabled || !pass || (pass as { __vcsReset?: boolean }).__vcsReset) return;
    const orig = pass.before;
    (pass as { __vcsReset?: boolean }).__vcsReset = true;
    pass.before = function (this: typeof pass) {
      orig.call(this);
      this.viewProjPrevId.setValue(OFFSCREEN_VIEWPROJ);
      this.before = orig;
      (this as { __vcsReset?: boolean }).__vcsReset = false;
    };
    this.historyResets++;
  }

  /** Upscaler setting of the last apply(). */
  upscaler: Upscaler = 'spatial';

  /**
   * What the upscaler did on the last rendered frame, from the frame's own render targets (scene
   * colour = input, camera target or back buffer = output), not from settings.
   */
  upscaleState(): UpscaleState {
    const f = this.frame as unknown as { renderPassCamera?: { rt?: { width: number; height: number } | null } | null; taa: { enabled: boolean; _upscale?: boolean; _pass?: unknown } };
    const rt = f.renderPassCamera?.rt;
    const target = this.entity.camera!.renderTarget ?? this.entity.camera!.system.app.graphicsDevice.backBuffer;
    const outputWidth = target?.width ?? 0;
    const outputHeight = target?.height ?? 0;
    const inputWidth = rt?.width ?? outputWidth;
    const inputHeight = rt?.height ?? outputHeight;
    const scaled = inputWidth < outputWidth || inputHeight < outputHeight;
    const temporal = scaled && f.taa.enabled && !!f.taa._upscale && !!f.taa._pass;
    return { requested: this.upscaler, active: !scaled ? 'none' : temporal ? 'temporal' : 'spatial', inputWidth, inputHeight, outputWidth, outputHeight, sharpness: this.frame.rendering.sharpness };
  }

  /** Sun flare follows the sun light; created lazily. */
  setSun(sunLight: Entity | null, enabled: boolean, anamorphic: number) {
    const shapes = this.flareShapes;
    if (!this.sunFlare && sunLight?.light) {
      this.sunFlare = new LensFlare(
        {
          elements: [
            { shape: shapes.glow, offset: 0, size: 0.35, color: new Color(1, 0.95, 0.85), intensity: 0.6 },
            { shape: shapes.star, offset: 0, size: 0.5, color: new Color(1, 0.95, 0.9), intensity: 0.25, autoRotate: true },
            { shape: shapes.disc, offset: 0.4, size: 0.05, color: new Color(0.6, 0.8, 1), intensity: 0.12 },
            { shape: shapes.ring, offset: 0.7, size: 0.12, color: new Color(0.9, 0.6, 1), intensity: 0.08 },
            { shape: shapes.disc, offset: 1.1, size: 0.09, color: new Color(1, 0.7, 0.5), intensity: 0.1 },
            { shape: shapes.ring, offset: 1.5, size: 0.2, color: new Color(0.5, 1, 0.8), intensity: 0.05 }
          ]
        } as never,
        { light: sunLight.light } as never
      );
      this.anamorphicFlare = new LensFlare(
        { elements: [{ shape: shapes.streak, offset: 0, size: 1.6, aspect: 24, color: new Color(0.45, 0.65, 1), intensity: 0.5 }] } as never,
        { light: sunLight.light } as never
      );
      this.flares.add(this.sunFlare);
      this.flares.add(this.anamorphicFlare);
    }
    if (this.sunFlare) this.sunFlare.enabled = enabled;
    if (this.anamorphicFlare) {
      this.anamorphicFlare.enabled = enabled && anamorphic > 0;
      this.anamorphicFlare.intensity = anamorphic;
    }
  }

  /** Adds a flare for a practical/fixture light (anamorphic streaks and glints on bright sources). */
  addLightFlare(light: Entity): LensFlare {
    const shapes = this.flareShapes;
    const f = new LensFlare(
      {
        elements: [
          { shape: shapes.glow, offset: 0, size: 0.12, color: new Color(1, 1, 1), intensity: 0.35 },
          { shape: shapes.streak, offset: 0, size: 0.9, aspect: 20, color: new Color(0.5, 0.7, 1), intensity: 0.4 }
        ]
      } as never,
      { light: light.light } as never
    );
    f.useLightColor = true;
    this.flares.add(f);
    return f;
  }

  removeFlare(f: LensFlare) {
    this.flares.remove(f);
  }

  /** Applies quality, cine-camera optics and post settings. `opt` null = editor viewport defaults. */
  apply(q: QualitySettings, data: CameraData | null, opt: ResolvedOptics | null, editor: { dof: boolean; post: boolean; gateH?: number; final?: boolean; autoExposure: boolean; manualExposure: number; compensation?: number; wbGains?: [number, number, number]; lut?: Texture | null; peaking?: boolean; zebras?: boolean; meter?: boolean; falseColor?: boolean; clipWarning?: boolean }) {
    const f = this.frame;
    const post = data?.post ?? DEFAULT_POST;
    const optics = data?.optics;
    const usePost = editor.post;
    f.rendering.samples = q.msaa;
    // render scale and upscaling: > 1 is done by the canvas size (Engine.resize). Below 1 the
    // compose pass stretches the scene bilinearly (spatial, + CAS sharpening), or TAA resolves the
    // jittered low-resolution frames into a full-resolution history (temporal). MetalFX is not
    // reachable from the browser: those settings fall back to spatial here.
    const up = q.upscaler ?? 'spatial';
    const scale = up === 'native' ? 1 : Math.min(1, q.renderScale);
    const scaled = scale < 0.999;
    const temporal = scaled && up === 'temporal';
    f.rendering.renderTargetScale = scale;
    f.rendering.toneMapping = TONEMAPS[usePost ? post.toneMapping : 'aces2'];
    const sharpen = usePost ? post.sharpen : 0;
    f.rendering.sharpness = scaled ? Math.max(sharpen, q.upscaleSharpness ?? 0.35) : sharpen;
    f.taa.enabled = q.taa || temporal;
    f.taa.upscale = temporal;
    f.taa.jitter = 1;
    this.upscaler = up;
    f.ssao.type = q.ssao ? SSAOTYPE_COMBINE : SSAOTYPE_NONE;
    f.ssao.intensity = 0.4;
    f.ssao.radius = 0.6;
    f.ssao.samples = 12;
    f.bloom.intensity = q.bloom && usePost ? post.bloom * 0.5 : 0;
    f.bloom.blurLevel = 14;
    f.bloom.threshold = post.bloomThreshold;
    // grading: creative grade × camera white-balance gains
    const tint = hexColor(usePost ? post.tint : '#ffffff');
    const wb = editor.wbGains ?? opt?.wbGains ?? [1, 1, 1];
    f.grading.enabled = true;
    f.grading.brightness = Math.max(0, 1 + (usePost ? post.brightness : 0));
    f.grading.contrast = usePost ? post.contrast : 1;
    f.grading.saturation = usePost ? post.saturation : 1;
    f.grading.tint = tmpColor.set(tint.r * wb[0], tint.g * wb[1], tint.b * wb[2], 1).clone();
    // imported .cube LUT (display-referred, applied after tone mapping)
    f.colorLUT.texture = usePost ? (editor.lut ?? null) : null;
    f.colorLUT.intensity = Math.max(0, Math.min(1, post.lutIntensity ?? 1));
    f.colorEnhance.enabled = usePost && (post.shadows !== 0 || post.highlights !== 0 || post.vibrance !== 0);
    f.colorEnhance.shadows = post.shadows;
    f.colorEnhance.highlights = post.highlights;
    f.colorEnhance.vibrance = post.vibrance;
    // lens vignetting belongs to the camera's image, not to the editor view looking at the set
    const vig = (usePost ? post.vignette : 0) + (optics && editor.dof ? optics.vignetting * 0.6 : 0);
    f.vignette.intensity = Math.min(1, vig);
    f.vignette.inner = 0.45;
    f.vignette.outer = 1.1;
    f.vignette.curvature = 0.6;
    f.fringing.intensity = optics && editor.dof ? optics.chromaticAberration * 25 : 0;
    this.grain.intensity = q.grain && usePost ? post.grain : 0;
    this.distortion.amount = optics && editor.dof ? optics.distortion : 0;
    this.distortion.aspect = opt?.gate.aspect ?? 16 / 9;
    // depth of field: the engine DofEffect stays off (linear CoC ramp, sparse ring kernel, halos -
    // see rendering/CinematicDof); the physical effect takes its place
    const dofOn = !!(q.dof && editor.dof && optics?.dof && opt);
    f.dof.enabled = false;
    const d = this.dof;
    if (dofOn && opt) {
      const b = optics!.bokeh ?? DEFAULT_BOKEH;
      d.focusDistance = opt.physicalDof.focusM;
      // the CoC is a fraction of the gate height; the gate covers gateH of the rendered height
      d.cocInfinity = opt.physicalDof.cocInfinity * (editor.gateH ?? 1);
      d.intensity = b.intensity;
      d.quality = resolveDofQuality(q.dofQuality, optics!.dofQuality, optics!.bokehQuality, editor.final);
      d.nearBlur = true;
      d.bokeh = b.enabled;
      d.shape = b.shape;
      d.blades = b.blades;
      d.rotation = b.rotation;
      d.squeeze = opt.squeeze;
      d.highlightThreshold = b.highlightThreshold;
      d.highlightBoost = b.highlightBoost;
      d.catEye = b.catEye;
    }
    // below a quarter pixel of blur at infinity there is nothing to blur: no passes run
    d.enabled = dofOn && d.cocInfinity * d.intensity * 1080 > 0.25;
    // exposure
    this.exposure.scale = editor.manualExposure;
    this.autoExposure.enabled = editor.autoExposure;
    this.autoExposure.compensation = editor.compensation ?? 0;
    this.flares.intensity = q.lensFlares && optics?.lensFlare && editor.dof ? 1 : 0;
    // monitoring aids: peaking follows the lens's depth of field (everything is sharp without DOF)
    this.peaking.on = !!editor.peaking;
    this.peaking.near = dofOn && opt ? opt.dof.nearM : 0;
    this.peaking.far = dofOn && opt ? opt.dof.farM : Infinity;
    this.zebras.threshold = editor.zebras ? Math.pow(0.95, 2.2) : 0; // 95 % display level, linear
    this.meter.enabled = !!editor.meter;
    this.falseColor.falseColor = !!editor.falseColor;
    this.falseColor.clipWarning = !!editor.clipWarning;
    this.falseColor.blink = Math.floor(performance.now() / 400) % 2;

    f.update();
  }

  setPerspective(fovV: number, aspect: number | null) {
    const c = this.camera;
    c.projection = PROJECTION_PERSPECTIVE;
    c.fov = fovV;
    c.horizontalFov = false;
    if (aspect) {
      c.aspectRatioMode = 1; // ASPECT_MANUAL
      c.aspectRatio = aspect;
    } else c.aspectRatioMode = 0; // ASPECT_AUTO
  }

  setOrtho(height: number) {
    const c = this.camera;
    c.projection = PROJECTION_ORTHOGRAPHIC;
    c.orthoHeight = height;
    c.aspectRatioMode = 0;
  }

  /** World ray through a normalized viewport point (0..1, top-left origin). */
  screenRay(nx: number, ny: number, widthPx: number, heightPx: number) {
    const c = this.camera;
    const from = c.screenToWorld(nx * widthPx, ny * heightPx, c.nearClip, new Vec3());
    const to = c.screenToWorld(nx * widthPx, ny * heightPx, c.farClip * 0.5, new Vec3());
    return { from, dir: to.sub(from).normalize() };
  }

  destroy() {
    this.frame.destroy();
    this.dof.destroy();
    this.entity.destroy();
  }
}
