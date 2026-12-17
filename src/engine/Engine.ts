import { classifyTwoFinger, isDoubleTap, isTwoFingerTap, type TwoFingerGesture } from './Gestures';
import { overlayInsets } from '@/app/overlayInsets';
import {
  SHADOWUPDATE_NONE,
  SHADOWUPDATE_REALTIME,
  SHADOWUPDATE_THISFRAME,
  math,
  Quat,
  ADDRESS_CLAMP_TO_EDGE,
  RENDERSTYLE_SOLID,
  RENDERSTYLE_WIREFRAME,
  StandardMaterial,
  type Material,
  type MeshInstance,
  type RenderComponent,
  ADDRESS_REPEAT,
  FILTER_LINEAR,
  PIXELFORMAT_SRGBA8,
  PIXELFORMAT_RGBA8,
  RenderTarget,
  Texture,
  Application,
  Asset,
  BoundingBox,
  Color,
  DEVICETYPE_WEBGL2,
  DEVICETYPE_WEBGPU,
  Entity,
  FILLMODE_NONE,
  Gizmo,
  Grid,
  Layer,
  Picker,
  PROJECTION_ORTHOGRAPHIC,
  RESOLUTION_AUTO,
  RESOLUTION_FIXED,
  RotateGizmo,
  ScaleGizmo,
  TONEMAP_ACES2,
  TranslateGizmo,
  Vec3,
  Mat4,
  createGraphicsDevice,
  type GraphicsDevice,
  type TransformGizmo
} from 'playcanvas';
import { useEditor, navSpeed, type EditorState, type FocusUi } from '@/app/store';
import { giObjectsChanged } from './giDirty';
import { aimWorldRotation, tidyEuler } from '@/lighting/aimMath';
import { aimAngles, headAngles, headAnimated, targetInBase } from '@/lighting/MovingHead';
import type { CameraData, FocusSettings, Interpolation, LightData, MovingHead, PropData, SceneDoc, SceneObject, Transform, TrackProperty, Vec3T } from '@/project/types';
import { getFixture } from '@/lighting/Fixtures';
import { resolveOptics, type ResolvedOptics } from '@/camera/CameraOptics';
import { engineExposure, fromEngineIntensity, LUX_PER_UNIT, whiteBalanceGains } from '@/camera/Optics';
import { lerpHour, viewExposure, wrapHour } from '@/environments/TimeOfDay';
import { cameraAtFrame, easeFor, evaluateTimeline, evaluateTrack } from '@/animation/Interpolation';
import { evaluateFocusTrack, focusSource, type FocusEval } from '@/camera/FocusAnimation';
import type { EnvLighting } from '@/lighting/EnvironmentRelight';
import { chooseSubject, focalPlaneDistance, focusAreaShape, focusSettings, FocusServo, rayBonesHit, samplePattern, trackingActive, type FocusSample } from '@/camera/Autofocus';
import { createFlareShapes } from '@/rendering/PostEffects';
import { cubeToStrip, parseCube, STRIP_N } from '@/rendering/CubeLut';
import { configureDecoders } from './Decoders';
import { GlobalIllumination } from './gi/GlobalIllumination';
import { DEFAULT_GI } from '@/project/types';
import { Kit } from './Kit';
import { CineView, QUALITY_PRESETS, type QualitySettings, type UpscaleState } from './CineView';
import { meter, type MeterMode, type MeterReading, type MeterSample } from '@/rendering/ExposureMeter';

export interface UpscaleStatus {
  mode: 'browser' | 'native';
  backend: 'webgpu' | 'webgl2';
  gpu: string;
  gpuFamilies: string[] | null;
  /** what the viewport upscaler did on the last frame */
  viewport: UpscaleState;
  scale: number;
  metalfx: { available: boolean; spatial: boolean; temporal: boolean; reason: string | null; viewport: false; viewportReason: string; lastRun: MetalFxRun | null };
  thermal: 'nominal' | 'fair' | 'serious' | 'critical' | 'unavailable';
  lowPowerMode: boolean | null;
}
import { AdaptiveGovernor, IdleTracker, SessionTrend, effectiveQuality, ladderNotes } from './PerformanceManager';
import { AssetPreview } from './AssetPreview';
import { EnvironmentManager } from './EnvironmentManager';
import { NavigationController, type Collider } from './NavigationController';
import { getProp } from './PropLibrary';
import { CameraView, CharacterView, LightView, ModelView, applyTransform, createView, entityBounds, objectIdOf, shadowCap, type ObjectView, type TickInfo, type ViewContext } from './ObjectViews';
import { AudioManager } from '@/audio/AudioManager';
import { ThumbnailRenderer, type ThumbKind } from './Thumbnails';
import { blobUrl } from '@/project/Storage';
import { applyBrush, decodeGrid, emptyGrid, encodeGrid, eraseVegetation, paintVegetation, type SculptGrid } from '@/environments/TerrainEdit';
import type { Keyframe, VegetationItem } from '@/project/types';
import { newCharacterState, stepCharacter, type CharacterState, type CtrlBox } from './CharacterController';
import { thinKeys } from './Physics';
import { RIG_SPECS, heightRoom, rigState, settleArm, stepRig, resetRig, homeRig, type RigPose, type RigState } from '@/camera/RigConstraints';
import { RIG_LABELS } from '@/camera/CameraRig';
import { getLens } from '@/camera/LensDatabase';
import { ContainerCache } from './ResourceManager';
import { type SnapMode } from './SnapWorld';
import { SurfaceRaycaster, prewarmBVHs, bvhBuildStatus, bvhIdle, type RaycastWorld, type SceneHit } from './SurfaceRaycaster';
import {
  SnapStabilizer,
  acceptsSurface,
  add as v3add,
  contactFootprint,
  featurePoint,
  gridOnSurface,
  qConj,
  qMul,
  qRotate,
  qYaw,
  solvePlacement,
  stickiness,
  sub as v3sub,
  yawOf,
  CONTACT_LABELS,
  SURFACE_LABELS,
  type AlignMode,
  type Bounds,
  type ContactInput,
  type ContactKind,
  type Orientation,
  type Placement,
  type Q,
  type V3
} from './SurfaceSnap';

import { chooseBackends, isBlackFrame, probeWebGL2, type Backend } from './RendererHealth';
import { nativeState, type MetalFxRun } from '@/platform/NativeBridge';
export { preferredBackend, setPreferredBackend, type Backend } from './RendererHealth';

export interface EngineStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  objects: number;
  lights: number;
  backend: Backend;
  renderScale: number;
  gpu: string;
  meshes: number;
  cpuUpdateMs: number;
  cpuRenderMs: number;
  /** GPU frame time from timer queries, when the device supports them. */
  gpuMs: number | null;
  textureMB: number;
  vramMB: number;
  fpsLimit: number;
  /** GPU textures / buffers alive on the device (engine-tracked) */
  textures: number;
  buffers: number;
  /** JS heap (MB) where the browser reports it (Chromium), else null */
  heapMB: number | null;
  /** longest frame interval since the previous stats update (ms) */
  worstFrameMs: number;
  /** drawing buffer size (px) */
  bufferW: number;
  bufferH: number;
  adaptive: boolean;
  adaptiveLevel: number;
  /** what the adaptive level has reduced */
  adaptiveNotes: string[];
  targetFps: number;
  /** rendering on demand (idle) */
  idle: boolean;
  deviceLosses: number;
}

/** Animated camera properties that Manual mode keeps under the user's control. */
const CAMERA_PROPS = new Set<TrackProperty>(['transform', 'focalLength', 'focusDistance', 'aperture']);

/** Normalized gate rectangle of the active camera inside the viewport (top-left origin). */
export interface GateRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface EngineEvents {
  onStats?: (s: EngineStats) => void;
  onGate?: (g: GateRect | null) => void;
  onError?: (msg: string) => void;
  onOptics?: (o: ResolvedOptics | null) => void;
  /**
   * The renderer failed: 'startup' = WebGPU can't draw here (validation errors or black frames
   * right after start), 'lost' = the GPU device / context was lost while running and did not
   * come back by itself. The viewport recreates the engine (the scene lives in the store).
   */
  onFatal?: (reason: string, kind: 'startup' | 'lost') => void;
  /** Device lost (true) / restored (false) — the viewport shows "restoring graphics". */
  onDeviceLost?: (lost: boolean) => void;
}

const QUALITY_KEY = 'vcs.quality';

export type DeviceClass = 'phone' | 'tablet' | 'desktop';

/** Phone, tablet (iPad included: iPadOS reports a Mac with touch) or desktop. */
export function deviceClass(): DeviceClass {
  const touch = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
  if (!touch) return 'desktop';
  return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
}

/**
 * Recommended graphics preset: phones get Mobile Performance, tablets Tablet Balanced (Tablet
 * High with ≥ 6 GB memory where the browser reports it; Tablet Performance with ≤ 3 GB or
 * ≤ 4 cores), desktops Desktop High, high-end desktops (≥ 12 threads, ≥ 8 GB) Desktop Ultra.
 */
export function recommendedPreset(): Exclude<QualitySettings['preset'], 'custom'> {
  const cls = deviceClass();
  const mem = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
  if (cls === 'phone') return 'mobile';
  if (cls === 'tablet') {
    if (mem && mem >= 6) return 'tablet-high';
    if ((mem && mem <= 3) || (navigator.hardwareConcurrency ?? 6) <= 4) return 'tablet-performance';
    return 'tablet-balanced';
  }
  return (navigator.hardwareConcurrency ?? 4) >= 12 && (mem ?? 8) >= 8 ? 'ultra' : 'high';
}

export function loadQuality(): QualitySettings {
  try {
    const raw = localStorage.getItem(QUALITY_KEY);
    if (raw) return { ...QUALITY_PRESETS.medium, preset: 'medium', ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  const preset = recommendedPreset();
  return { preset, ...QUALITY_PRESETS[preset] };
}

export function saveQuality(q: QualitySettings) {
  localStorage.setItem(QUALITY_KEY, JSON.stringify(q));
}

/**
 * Base scale under auto exposure. The auto-exposure effect meters the raw scene and targets
 * middle grey relative to the scene exposure (1); any camera scale on top of that is applied
 * twice (a night base of ×1000 washed the viewport out to white), so auto runs from 1.
 */
const AUTO_BASE_EXPOSURE = 1;

const tmpV = new Vec3();
/** Editor view pose handed from a destroyed engine to the next one (renderer restarts). */
let carriedView: { p: V3; yaw: number; pitch: number; roll: number; mode: 'fly' | 'orbit'; pivot: V3; ortho: NavigationController['ortho']; orthoHeight: number } | null = null;
interface SnapMark {
  corners: V3[];
  contact: V3;
  normal: V3;
  from: V3;
  valid: boolean;
  until: number;
}

interface LiveSnap {
  obj: SceneObject;
  root: Entity;
  frame: { pos: V3; R0: Q; F0: Q; tilt: Q };
  bounds: Bounds;
  others: Array<{ root: Entity; pos: V3; rot: Q }>;
  stab: SnapStabilizer;
  lastHit: SceneHit | null;
  applied: boolean;
}

const tmpBox = new BoundingBox();
/** corner index pairs of a box from boxCorners (bit 0 = x, 1 = y, 2 = z) */
const BOX_EDGES: Array<[number, number]> = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7]
];

/** One autofocus measurement (subject distance, what and where it is, whether a target was lost). */
interface FocusMeasure {
  d: number | null;
  subject: string | null;
  marker: [number, number] | null;
  lost: boolean;
  reason: 'frame' | 'occluded' | 'missing' | null;
  /** world point measured on the subject */
  point: [number, number, number] | null;
  /** the part (mesh node) of an imported model the subject is on */
  part?: string | null;
  /** a big mesh in the way is still being prepared for exact ray casts: focus holds meanwhile */
  preparing?: boolean;
}

export class Engine {
  app!: Application;
  device!: GraphicsDevice;
  backend: Backend = 'webgl2';
  kit!: Kit;
  views = new Map<string, ObjectView>();
  view!: CineView;
  env!: EnvironmentManager;
  nav = new NavigationController();
  quality: QualitySettings;
  private helperLayer!: Layer;
  private bodyLayer!: Layer;
  /** Haze beams of stage fixtures: drawn by the views, never picked, ray-cast or snapped to. */
  private beamLayer!: Layer;
  private gizmoLayer!: Layer;
  private gizmos!: Record<'translate' | 'rotate' | 'scale', TransformGizmo>;
  private activeGizmo: TransformGizmo | null = null;
  private picker!: Picker;
  private grid!: Entity;
  /** PiP: a second CineView (the full Camera Preview pipeline) rendering into pipRT */
  private pipView!: CineView;
  private pipRT!: RenderTarget;
  private pipHistoryKey = '';
  private pipHistoryPos = new Vec3();
  /** what the PiP rendered last frame (for the UI): size, mode, reduced or not */
  /** box: where the PiP is drawn, as fractions of the view from its top-left (for the label) */
  pipStatus: { on: boolean; width: number; height: number; displayWidth: number; displayHeight: number; mode: 'match' | 'performance' | 'custom'; reduced: boolean; box?: { x: number; y: number; w: number; h: number } } = { on: false, width: 0, height: 0, displayWidth: 0, displayHeight: 0, mode: 'match', reduced: false };
  private tiles: Entity[] = [];
  private unsub: (() => void) | null = null;
  private sceneRef: SceneDoc | null = null;
  private projectId = '';
  private revision = -1;
  private time = 0;
  private playFrame = 0;
  private gizmoDragging = false;
  private pilotDirty = false;
  /** Height room of the piloted camera's support (for ▲ / ▼): null when not piloting or not a height control. */
  pilotHeight: (NonNullable<ReturnType<typeof heightRoom>> & { rig: CameraData['rig'] }) | null = null;
  private pilotLimitTold: 'up' | 'down' | null = null;
  private pilotIdle = 0;
  /** Piloted camera: target pose + rig state (from input) and the shown (stabilised) pose. */
  private pilot: { id: string; rig: CameraData['rig']; pose: RigPose; shown: RigPose; state: RigState; sync: string; src: 'stored' | 'anim' } | null = null;
  /**
   * Manual edits held over the animation at the current playhead (Keyframe Edit): id → animated
   * properties that show the stored (manual) value instead of the track until the playhead moves,
   * playback starts, or Add / Update Keyframe writes them.
   */
  private held = new Map<string, Set<TrackProperty>>();
  /** Objects whose transform came from their track this frame. */
  private animApplied = new Set<string>();
  private lastAnimApplied = new Set<string>();
  /** The next scene sync comes from undo / redo / load (not a manual edit). */
  private syncFromHistory = false;
  /** Eased Reset Camera Position in progress (cine camera on its rig, or the editor view). */
  private resetAnim:
    | { kind: 'camera'; id: string; from: RigPose; to: RigPose; fromSt: RigState; toSt: RigState; t: number; dur: number }
    | { kind: 'view'; from: { p: Vec3; yaw: number; pitch: number; roll: number }; to: { p: Vec3; yaw: number; pitch: number; roll: number }; t: number; dur: number }
    | null = null;
  /** Autofocus servo per camera, last measurement and indicator state. */
  private focusServos = new Map<string, FocusServo>();
  private afTimer = 0;
  private afMeasure: FocusMeasure = { d: null, subject: null, marker: null, lost: false, reason: null, point: null };
  /** Triangle-accurate rays for autofocus (prepared per measurement, released after). */
  private focusRay = new SurfaceRaycaster(() => this.raycastWorld());
  private focusUiAt = 0;
  private focusUiKey = '';
  /** Live focus pull preview. */
  private pullAnim: { id: string; from: number; to: number; dur: number; interp: Interpolation; t: number; ease?: [number, number, number, number] } | null = null;
  /** Frame the timeline was last evaluated at, and the animated focus per camera for it. */
  private evalFrame = 0;
  private focusEvalCache = new Map<string, { ev: FocusEval | null; src: 'keys' | 'af' | 'lens' }>();
  private statsTimer = 0;
  private lastGate = '';
  /** Shot identity for TAA history resets: camera, view mode, FOV and render size. */
  private historyKey = '';
  private historyFov = 0;
  private historyFrame = 0;
  /** why the viewport's temporal history was last discarded (diagnostics) */
  historyResetReason = '';
  private historyPos = new Vec3();
  /** Gate of the active camera inside the canvas (fractions), for touch focus. */
  private gateRect: GateRect | null = null;
  private overrides = new Map<string, Map<TrackProperty, number[]>>();
  private sunTimeOverride: number | null = null;
  private resizeObserver: ResizeObserver | null = null;
  private disposers: Array<() => void> = [];
  /** Adaptive quality ladder (PerformanceManager): steps down / up with hysteresis. */
  readonly governor = new AdaptiveGovernor(30);
  /** On-demand rendering: idle scenes render a keep-alive frame only. */
  private idleT = new IdleTracker();
  /** Long-session samples (every 10 s) for the Performance Monitor and its diagnosis. */
  readonly trend = new SessionTrend();
  private effCache: { base: QualitySettings; level: number; q: QualitySettings } | null = null;
  private activityKey = '';
  private lastState: unknown = null;
  private inputAt = 0;
  private resChangedAt = 0;
  private trendTimer = 0;
  private sessionT0 = performance.now();
  private worstFrameMs = 0;
  private animCache: { objs: unknown; v: boolean } = { objs: null, v: false };
  /** Graphics device losses seen by this engine (WebGL context loss / WebGPU device loss). */
  deviceLosses = 0;
  private capturing = false;
  /** Probe global illumination (engine/gi). */
  gi!: GlobalIllumination;
  /** Shared glTF containers (reference counted, unloaded when unused). */
  containers!: ContainerCache;
  /** Off-screen model previews for the import previewer and asset thumbnails. */
  preview!: AssetPreview;
  private thumbRenderer: ThumbnailRenderer | null = null;
  private giForce = false;
  private giObjects: unknown = null;
  private giEnvKey = '';
  private giStatusAt = 0;
  private frameEndCallbacks: Array<() => void> = [];
  currentOptics: ResolvedOptics | null = null;
  private renderCameraId: string | null = null;
  private fpsAccum = 0;
  private texCount = -1;
  private envColliders: Collider[] = [];
  /** Terrain brush: ground point under the cursor, and the stroke in progress. */
  private brushHit: Vec3 | null = null;
  /** Character drive (kinematic controller) in progress, and its recording. */
  private drive: { id: string; st: CharacterState; recording: boolean; keys: Keyframe[]; gaitKeys: Keyframe[]; lastFrame: number } | null = null;
  /** Milliseconds the last live stroke preview took (rebuilding the location), to pace the next one. */
  private previewCost = 0;
  private stroke: { grid: SculptGrid | null; veg: VegetationItem[] | null; target: number; last: Vec3 | null; dirty: boolean; lastPreview: number } | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private events: EngineEvents = {}
  ) {
    this.quality = loadQuality();
    shadowCap.max = this.quality.shadowResolution;
  }

  // ─────────────────────────── bootstrap ───────────────────────────
  /** Why WebGPU was not used (probe / earlier failure), shown in the Graphics dialog. */
  backendNote: string | null = null;
  /** WebGPU adapter description when WebGPU was probed. */
  gpuInfo = '';

  async init(force?: Backend) {
    const choice = await chooseBackends(force);
    this.backendNote = choice.note;
    const inf = choice.probe?.info;
    if (inf) this.gpuInfo = [inf.vendor, inf.architecture, inf.device, inf.description].filter(Boolean).join(' · ');
    const order = choice.order.map((b) => (b === 'webgpu' ? DEVICETYPE_WEBGPU : DEVICETYPE_WEBGL2));
    let device: GraphicsDevice;
    try {
      device = await createGraphicsDevice(this.canvas, {
        deviceTypes: order,
        antialias: false,
        alpha: false,
        powerPreference: 'high-performance',
        xrCompatible: false
      } as never);
    } catch (e) {
      throw new Error(`No WebGPU or WebGL 2 support: ${(e as Error).message}`);
    }
    this.device = device;
    this.backend = device.isWebGPU ? 'webgpu' : 'webgl2';
    device.maxPixelRatio = Math.min(window.devicePixelRatio || 1, this.quality.maxPixelRatio);
    configureDecoders();
    const app = new Application(this.canvas, { graphicsDevice: device });
    this.app = app;
    app.setCanvasFillMode(FILLMODE_NONE);
    app.setCanvasResolution(RESOLUTION_AUTO);
    app.scene.exposure = 1;
    app.scene.ambientLight = new Color(0, 0, 0);
    app.scene.lighting.shadowsEnabled = true;
    this.kit = new Kit(app);
    this.containers = new ContainerCache(app, (id) => this.resolveAsset(id));

    // layers: helpers (grid, icons, wire overlays) render after world, editor-only
    const layers = app.scene.layers;
    const world = layers.getLayerByName('World')!;
    const skybox = layers.getLayerByName('Skybox')!;
    const immediate = layers.getLayerByName('Immediate')!;
    const depth = layers.getLayerByName('Depth')!;
    this.beamLayer = new Layer({ name: 'StageBeams' });
    layers.insert(this.beamLayer, layers.getTransparentIndex(world) + 1);
    this.helperLayer = new Layer({ name: 'Helpers' });
    layers.insert(this.helperLayer, layers.getTransparentIndex(this.beamLayer) + 1);
    // camera bodies: opaque layer right after World, excluded from the PIP camera
    this.bodyLayer = new Layer({ name: 'CameraBodies' });
    layers.insert(this.bodyLayer, layers.getOpaqueIndex(world) + 1);

    this.preview = new AssetPreview(app, () => this.waitFrameEnd());

    // global illumination: installs its shader chunks before any material compiles
    this.gi = new GlobalIllumination(app, world, () => this.giFocus());
    this.gi.onStatus = (st) => {
      const now = performance.now();
      if (st.state === 'baking' && st.progress > 0 && st.progress < 1 && now - this.giStatusAt < 150) return;
      // only real changes reach the store: a store update counts as activity for on-demand
      // rendering, and the same status re-sent every few frames kept the view from ever going
      // idle (and the adaptive governor judging every slow frame)
      const cur = useEditor.getState().giStatus;
      if (cur.state === st.state && cur.progress === st.progress && cur.probes === st.probes && cur.bakeMs === st.bakeMs && String(cur.dims) === String(st.dims)) return;
      this.giStatusAt = now;
      useEditor.setState({ giStatus: { state: st.state, progress: st.progress, probes: st.probes, dims: st.dims, bakeMs: st.bakeMs } });
    };

    const shapes = createFlareShapes(device);
    this.view = new CineView(app, 'viewport-camera', [world, this.bodyLayer, depth, skybox, this.beamLayer, immediate, this.helperLayer], shapes);
    this.env = new EnvironmentManager(app, this.kit, this.view.frame, (id) => this.resolveAsset(id));
    this.view.setSun(this.env.sun, false, 0);

    // PiP: the same CineView pipeline as the Camera Preview (exposure, auto exposure, WB, grading,
    // LUT, tone mapping, physical DOF + bokeh, bloom, vignette, CA, distortion, grain, flares, its
    // own copy of the dynamic sky), rendered first into its own target and composited into the
    // main view's frame. It was a plain camera with no post stack (no DOF, grade, LUT, WB or
    // dynamic sky, ACES only), so it never matched the Camera Preview.
    const pipTex = new Texture(device, { name: 'pip-color', width: 64, height: 36, format: PIXELFORMAT_RGBA8, mipmaps: false, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR, addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE });
    this.pipRT = new RenderTarget({ name: 'pip', colorBuffer: pipTex, depth: false });
    this.pipView = new CineView(app, 'pip-view', [world, depth, skybox, this.beamLayer], shapes, this.pipRT);
    this.pipView.camera.priority = -10; // before the main view, which samples its result
    this.pipView.camera.clearColor = new Color(0.05, 0.055, 0.065);
    this.pipView.entity.enabled = false;
    this.env.attachFrame(this.pipView.frame);
    // multi-view tiles: plain cameras (no post stack) with manual exposure scale
    for (const name of ['tile-top', 'tile-front', 'tile-side']) this.tiles.push(this.makePlainCamera(name, [world, this.bodyLayer, depth, skybox, this.beamLayer, this.helperLayer]));

    // grid
    const grid = new Grid(device);
    this.grid = new Entity('grid');
    this.grid.addComponent('render', { meshInstances: grid.meshInstances, castShadows: false, receiveShadows: false, layers: [this.helperLayer.id] });
    app.root.addChild(this.grid);

    // gizmos
    this.gizmoLayer = Gizmo.createLayer(app);
    const cam = this.view.camera;
    this.gizmos = {
      translate: new TranslateGizmo(cam, this.gizmoLayer),
      rotate: new RotateGizmo(cam, this.gizmoLayer),
      scale: new ScaleGizmo(cam, this.gizmoLayer)
    };
    for (const g of Object.values(this.gizmos)) {
      g.size = 1.1;
      g.on('transform:start', () => {
        this.gizmoDragging = true;
        if (g === this.gizmos.translate) this.beginLiveSnap();
      });
      // fired after the gizmo has moved its nodes: surface snap then places them on what the
      // pointer is over (x, y = canvas CSS pixels)
      g.on('transform:move', (_p: Vec3, x: number, y: number) => {
        if (this.live && g === this.gizmos.translate) this.liveSnapMove(x, y);
      });
      g.on('transform:end', () => {
        this.gizmoDragging = false;
        this.endLiveSnap();
        this.commitGizmo();
      });
    }

    this.picker = new Picker(app, 1, 1, true);

    // input + resize
    this.bindInput();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(this.canvas.parentElement ?? this.canvas);
    this.resize();

    app.on('update', (dt: number) => this.update(dt));
    app.on('frameend', () => {
      const cbs = this.frameEndCallbacks;
      this.frameEndCallbacks = [];
      for (const cb of cbs) cb();
    });

    // store subscription
    this.unsub = useEditor.subscribe((s, prev) => this.onStore(s, prev));
    this.onStore(useEditor.getState(), null);
    app.start();
    this.watchRenderer();
    if (carriedView) {
      const c = carriedView;
      carriedView = null;
      this.nav.mode = c.mode;
      this.nav.ortho = c.ortho;
      this.nav.orthoHeight = c.orthoHeight;
      this.nav.setPose(new Vec3(c.p[0], c.p[1], c.p[2]), c.yaw, c.pitch, c.roll);
      this.nav.pivot.set(c.pivot[0], c.pivot[1], c.pivot[2]);
    }
    return this;
  }

  private destroyed = false;
  private fatalReason: string | null = null;

  /**
   * WebGPU watchdog. A WebGPU device can be created and still fail to draw (shader or pipeline
   * validation errors, unsupported formats, a lost device, a canvas that never presents). Any of
   * these during start-up, or a device loss at any time, is reported through `onFatal` so the
   * viewport can start again on WebGL 2 instead of showing a black screen.
   */
  private watchRenderer() {
    const fail = (reason: string, kind: 'startup' | 'lost' = 'startup') => {
      if (this.destroyed || this.fatalReason) return;
      this.fatalReason = reason;
      console.error(`[renderer] ${reason}`);
      this.events.onFatal?.(reason, kind);
    };
    if (this.backend !== 'webgpu') {
      // WebGL: the engine restores a lost context by itself (textures and buffers re-uploaded);
      // if the browser doesn't give the context back within 4 s, the viewport recreates the engine
      let timer: ReturnType<typeof setTimeout> | null = null;
      const onLost = () => {
        this.deviceLosses++;
        console.warn('[renderer] WebGL context lost');
        this.events.onDeviceLost?.(true);
        timer = setTimeout(() => fail('the WebGL context was lost and not restored', 'lost'), 4000);
      };
      const onRestored = () => {
        if (timer) clearTimeout(timer);
        timer = null;
        console.warn('[renderer] WebGL context restored');
        this.events.onDeviceLost?.(false);
        this.effCache = null;
        this.resize();
        this.applyShadowCap(true);
      };
      this.device.on('devicelost', onLost);
      this.device.on('devicerestored', onRestored);
      this.disposers.push(() => {
        if (timer) clearTimeout(timer);
        this.device.off('devicelost', onLost);
        this.device.off('devicerestored', onRestored);
      });
      return;
    }
    const started = performance.now();
    type GpuDev = EventTarget & { lost: Promise<{ reason: string; message: string }> };
    const wgpu = (this.device as unknown as { wgpu?: GpuDev }).wgpu;
    if (wgpu) {
      let warned = false;
      const onErr = (ev: Event) => {
        const err = (ev as Event & { error?: { message?: string } }).error;
        const msg = (err?.message ?? 'unknown error').split('\n')[0].slice(0, 240);
        if (performance.now() - started < 15000) fail(`WebGPU error during start-up: ${msg}`);
        else if (!warned) {
          warned = true;
          console.warn('[renderer] WebGPU error', err?.message);
          this.events.onError?.(`WebGPU reported an error (${msg}). If the view looks wrong, switch to WebGL 2 in Graphics settings.`);
        }
      };
      wgpu.addEventListener('uncapturederror', onErr);
      this.disposers.push(() => wgpu.removeEventListener('uncapturederror', onErr));
      void wgpu.lost.then((info) => {
        if (this.destroyed || info.reason === 'destroyed') return;
        this.deviceLosses++;
        this.events.onDeviceLost?.(true);
        // lost within the start-up window: WebGPU isn't usable here; later: a runtime loss
        // (driver reset, GPU process crash, memory pressure) — worth one restart on WebGPU
        fail(`WebGPU device lost: ${info.message || info.reason}`, performance.now() - started < 15000 ? 'startup' : 'lost');
      });
    }
    // black-frame check: sample the presented canvas a few times after start-up
    const sample = document.createElement('canvas');
    sample.width = sample.height = 16;
    const ctx = sample.getContext('2d', { willReadFrequently: true });
    let frames = 0;
    let checks = 0;
    let black = 0;
    const onFrameEnd = () => {
      frames++;
      if (!ctx || checks >= 6 || frames < 20 || frames % 10 !== 0 || document.hidden || !this.canvas.width) return;
      // only judge views that can't legitimately be black: the editor view with its grid
      const st = useEditor.getState();
      if (st.viewMode === 'camera' || !st.overlays.grid) return;
      checks++;
      try {
        ctx.drawImage(this.canvas, 0, 0, 16, 16);
        if (!isBlackFrame(ctx.getImageData(0, 0, 16, 16).data)) {
          checks = 6; // the canvas presents: healthy
          return;
        }
      } catch {
        return;
      }
      black++;
      if (black >= 4) fail('the WebGPU canvas stays black (frames are rendered but nothing reaches the screen)');
    };
    this.app.on('frameend', onFrameEnd);
    this.disposers.push(() => this.app.off('frameend', onFrameEnd));
  }

  private makePlainCamera(name: string, layers: Layer[]) {
    const e = new Entity(name);
    e.addComponent('camera', {
      clearColor: new Color(0.05, 0.055, 0.065),
      nearClip: 0.05,
      farClip: 3000,
      layers: layers.map((l) => l.id),
      toneMapping: TONEMAP_ACES2,
      priority: 10
    });
    e.enabled = false;
    this.app.root.addChild(e);
    return e;
  }

  private async resolveAsset(id: string) {
    const meta = useEditor.getState().project.assets.find((a) => a.id === id);
    if (!meta) return null;
    if (meta.storage === 'remote' && meta.remoteUrl) return { url: meta.remoteUrl, fileName: meta.fileName };
    const url = await blobUrl(id);
    return url ? { url, fileName: meta.fileName } : null;
  }

  private texCache = new Map<string, Promise<Texture | null>>();
  private texAssets = new Map<string, Asset>();
  /** Loads (once) an image asset as a repeating, mipmapped texture. */
  private loadTexture(id: string, srgb: boolean): Promise<Texture | null> {
    const key = `${id}:${srgb ? 's' : 'l'}`;
    let p = this.texCache.get(key);
    if (!p) {
      p = (async () => {
        const res = await this.resolveAsset(id);
        if (!res) return null;
        const asset = new Asset(`${res.fileName}:${key}`, 'texture', { url: res.url, filename: res.fileName }, { srgb } as never);
        this.app.assets.add(asset);
        this.texAssets.set(key, asset);
        await new Promise<void>((resolve, reject) => {
          asset.once('load', () => resolve());
          asset.once('error', (e: unknown) => reject(new Error(String(e))));
          this.app.assets.load(asset);
        });
        const tex = asset.resource as Texture;
        tex.addressU = ADDRESS_REPEAT;
        tex.addressV = ADDRESS_REPEAT;
        tex.anisotropy = 8;
        return tex;
      })().catch((e: Error) => {
        this.texCache.delete(key);
        this.events.onError?.(`Texture failed to load: ${e.message}`);
        return null;
      });
      this.texCache.set(key, p);
    }
    return p;
  }

  /**
   * Clear Unused Assets (Performance Monitor): unloads glTF containers no object uses, and image
   * textures / LUTs the current scene doesn't reference (they load again when needed).
   * Returns what was released.
   */
  clearUnused(): { containers: number; textures: number } {
    const containers = this.containers.purgeUnused();
    const used = JSON.stringify(useEditor.getState().scene());
    let textures = 0;
    for (const k of [...this.texCache.keys()]) {
      const id = k.slice(0, k.lastIndexOf(':'));
      if (used.includes(id)) continue;
      textures++;
      this.forgetAsset(id);
    }
    for (const [id, t] of [...this.luts]) {
      if (used.includes(id)) continue;
      if (t && t !== 'loading') t.destroy();
      this.luts.delete(id);
      textures++;
    }
    this.resChangedAt = performance.now();
    return { containers, textures };
  }

  /** The asset's file was replaced (e.g. smaller textures): every object using it loads it again. */
  reloadAsset(id: string) {
    const stale = [...this.views.values()].filter((v) => (v.obj.data as { assetId?: string }).assetId === id);
    for (const v of stale) {
      // keep children (parented objects) alive: they are re-attached by the sync below
      for (const c of [...v.root.children]) if (c instanceof Entity && [...this.views.values()].some((o) => o.root === c)) c.reparent(this.app.root);
      v.destroy();
      this.views.delete(v.obj.id);
    }
    this.containers.forget(id);
    this.forgetAsset(id);
    this.syncScene(useEditor.getState().scene(), false);
  }

  /** Drops the cached container / textures of an asset (deleted, or its file was replaced). */
  forgetAsset(id: string) {
    this.containers.forget(id);
    for (const k of [...this.texCache.keys()])
      if (k.startsWith(`${id}:`)) {
        const p = this.texCache.get(k)!;
        this.texCache.delete(k);
        void p.then(() => {
          const a = this.texAssets.get(k);
          this.texAssets.delete(k);
          if (a) {
            this.app.assets.remove(a);
            a.unload(); // destroys the texture
          }
        });
      }
  }

  private luts = new Map<string, Texture | null | 'loading'>();
  /** 256×16 strip texture for a project .cube asset; null until loaded (or if invalid). */
  private lutTexture(id: string | null | undefined): Texture | null {
    if (!id) return null;
    const hit = this.luts.get(id);
    if (hit !== undefined) return hit === 'loading' ? null : hit;
    this.luts.set(id, 'loading');
    void (async () => {
      try {
        const res = await this.resolveAsset(id);
        if (!res) throw new Error('LUT asset not found');
        const lut = parseCube(await (await fetch(res.url)).text());
        const tex = new Texture(this.device, {
          name: `lut-${id}`,
          width: STRIP_N * STRIP_N,
          height: STRIP_N,
          format: PIXELFORMAT_SRGBA8,
          mipmaps: false,
          minFilter: FILTER_LINEAR,
          magFilter: FILTER_LINEAR,
          addressU: ADDRESS_CLAMP_TO_EDGE,
          addressV: ADDRESS_CLAMP_TO_EDGE
        });
        const px = tex.lock() as Uint8Array;
        px.set(cubeToStrip(lut));
        tex.unlock();
        this.luts.set(id, tex);
      } catch (e) {
        this.luts.set(id, null);
        this.events.onError?.(`LUT could not be used: ${(e as Error).message}`);
      }
    })();
    return null;
  }

  private viewContext(): ViewContext {
    return {
      app: this.app,
      kit: this.kit,
      loadTexture: (id, srgb) => this.loadTexture(id, srgb),
      bodyLayerId: this.bodyLayer.id,
      beamLayerId: this.beamLayer.id,
      groundBelow: (x, y, z) => this.groundBelow(x, y, z),
      resolveAsset: (id) => this.resolveAsset(id),
      containers: this.containers,
      onAssetLoaded: (objectId, info) => {
        this.gi.markDirty();
        // exact ray-cast data for big meshes (autofocus, snapping), built in the background now
        const v = this.views.get(objectId);
        if (v) prewarmBVHs(v.root);
        const st = useEditor.getState();
        const obj = st.scene().objects[objectId];
        if (obj?.kind === 'model') {
          const asset = st.project.assets.find((a) => a.id === obj.data.assetId);
          if (asset && (!asset.stats || asset.stats.triangles !== info.triangles))
            st.updateAsset(asset.id, (a) => {
              a.stats = { ...(a.stats ?? {}), triangles: info.triangles, meshes: info.meshes, animations: info.animations };
            });
        }
      },
      onError: (msg) => {
        useEditor.getState().toast(msg, 'error');
        this.events.onError?.(msg);
      }
    };
  }

  resize() {
    const parent = this.canvas.parentElement;
    if (!parent || this.capturing) return;
    const w = Math.max(1, parent.clientWidth);
    const h = Math.max(1, parent.clientHeight);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    // render scale above 100 % supersamples: a fixed drawing buffer larger than the canvas on
    // screen, scaled down by the browser (the engine's auto resolution cannot exceed the device
    // pixel ratio); otherwise the engine sizes the buffer from the CSS size and pixel ratio
    const ss = Math.min(2, this.quality.renderScale);
    if (ss > 1.001) {
      const max = this.device.maxTextureSize || 8192;
      const ratio = Math.min(this.device.maxPixelRatio, window.devicePixelRatio || 1) * ss;
      this.app.setCanvasResolution(RESOLUTION_FIXED, Math.min(max, Math.round(w * ratio)), Math.min(max, Math.round(h * ratio)));
    } else this.app.setCanvasResolution(RESOLUTION_AUTO);
    this.app.resizeCanvas(w, h);
    this.lastGate = '';
  }

  private shadowSceneRef: unknown = null;
  private shadowAt = 0;
  private shadowFrame = 0;

  /**
   * Spot / point light shadow maps don't depend on the view, so they are re-rendered only when
   * the scene changed, while something moves (playback, animation, drive, gizmo drag — every 2nd
   * / 3rd frame at adaptive levels 3 / 5) and at least every 2 s: orbiting a static set costs
   * no local shadow passes. Captures render them every frame.
   */
  private throttleShadows(s: EditorState, scene: SceneDoc) {
    const now = performance.now();
    const moving = s.playback.playing || !!this.drive || this.gizmoDragging || this.sceneAnimating(scene);
    const every = this.governor.level >= 5 ? 3 : this.governor.level >= 3 ? 2 : 1;
    this.shadowFrame++;
    const update = this.capturing || scene.objects !== this.shadowSceneRef || now - this.shadowAt > 2000 || (moving && this.shadowFrame % every === 0);
    if (update) {
      this.shadowSceneRef = scene.objects;
      this.shadowAt = now;
    }
    const mode = this.capturing ? SHADOWUPDATE_REALTIME : update ? SHADOWUPDATE_THISFRAME : SHADOWUPDATE_NONE;
    for (const v of this.views.values()) {
      if (!(v instanceof LightView)) continue;
      const l = v.emitter.light;
      if (l && l.castShadows && l.type !== 'directional') l.shadowUpdateMode = mode;
    }
  }

  /** Vertex / index buffers alive on the device (a Set in the engine). */
  private bufferCount(): number {
    const b = (this.device as unknown as { buffers?: Set<unknown> | unknown[] }).buffers;
    return b ? ('size' in b ? b.size : b.length) : 0;
  }

  /** Marks user input (pointer, keys, touch): the view renders at full rate again. */
  wake() {
    this.inputAt = performance.now();
  }

  /** Something in the scene moves by itself: clips, LED / light effects. Cached per scene edit. */
  private sceneAnimating(scene: SceneDoc): boolean {
    if (this.animCache.objs === scene.objects) return this.animCache.v;
    let v = false;
    for (const o of Object.values(scene.objects)) {
      const d = o.data as { clip?: string | null; fx?: { mode?: string } | null; head?: MovingHead | null };
      if (d.clip || (d.fx && d.fx.mode && d.fx.mode !== 'static') || (o.kind === 'light' && headAnimated(d.head))) {
        v = true;
        break;
      }
    }
    this.animCache = { objs: scene.objects, v };
    return v;
  }

  /**
   * Anything that changes the picture this frame: an edit or UI change (store), a moving or
   * resized view, new GPU resources (loads), input, playback, time of day, GI baking, camera
   * moves in progress, animated objects.
   */
  private frameActive(s: EditorState, scene: SceneDoc): boolean {
    let active = s !== this.lastState;
    this.lastState = s;
    const ve = this.view.entity;
    const p = ve.getPosition();
    const r = ve.getRotation();
    const bufs = this.bufferCount();
    const key = `${p.x.toFixed(4)},${p.y.toFixed(4)},${p.z.toFixed(4)},${r.x.toFixed(5)},${r.y.toFixed(5)},${r.z.toFixed(5)},${r.w.toFixed(5)},${this.view.camera.fov.toFixed(3)},${this.canvas.width}x${this.canvas.height},${this.texCount},${bufs}`;
    if (key !== this.activityKey) {
      this.activityKey = key;
      active = true;
    }
    if (performance.now() - this.inputAt < 400) active = true;
    if (s.playback.playing || s.tod.playing || s.tod.target != null || this.gi.baking || this.drive || this.resetAnim || this.pullAnim || this.gizmoDragging) active = true;
    if (this.sceneAnimating(scene)) active = true;
    return active;
  }

  /**
   * Editor frame pacing: on-demand rendering when idle (keep-alive frame every 0.5 s), else the
   * frame-rate cap (skip rendering until the interval has passed). Captures always render.
   */
  private limitFrameRate(dt: number, s: EditorState, scene: SceneDoc) {
    const onDemand = (this.quality.onDemand ?? true) && !this.capturing;
    // auto exposure adapts over a few rendered frames: wait longer before going idle
    this.idleT.idleAfter = this.view.autoExposure.enabled ? 3 : 1.5;
    const draw = this.idleT.step(dt, !onDemand || this.frameActive(s, scene));
    if (this.idleT.idle) {
      this.app.autoRender = false;
      if (draw) this.app.renderNextFrame = true;
      return;
    }
    const limit = this.quality.fpsLimit;
    if (!limit || this.capturing) {
      this.app.autoRender = true;
      return;
    }
    this.app.autoRender = false;
    this.fpsAccum += dt;
    if (this.fpsAccum >= 1 / limit - 0.004) {
      this.fpsAccum = Math.min(this.fpsAccum - 1 / limit, 1 / limit);
      this.app.renderNextFrame = true;
    }
  }

  /** Anisotropic filtering for every mip-mapped texture (imported and generated alike). */
  private applyAnisotropy() {
    const want = Math.max(1, Math.min(this.renderQ.anisotropy || 1, this.device.maxAnisotropy || 1));
    for (const t of (this.device as unknown as { textures: Iterable<{ mipmaps: boolean; anisotropy: number; volume?: boolean }> }).textures) {
      if (t.mipmaps && !t.volume && t.anisotropy !== want) t.anisotropy = want;
    }
  }

  /** Simulates a device loss for tests and the long-session check (same path as a real loss). */
  simulateDeviceLoss() {
    if (this.backend === 'webgpu') {
      this.deviceLosses++;
      this.events.onDeviceLost?.(true);
      this.fatalReason = null;
      this.events.onFatal?.('WebGPU device lost: simulated', 'lost');
      return;
    }
    const gl = (this.device as unknown as { gl?: WebGL2RenderingContext }).gl;
    const ext = gl?.getExtension('WEBGL_lose_context');
    ext?.loseContext();
    return ext ? () => ext.restoreContext() : undefined;
  }

  destroy() {
    if (!this.destroyed && this.app) {
      // the editor view pose survives an engine restart (device-loss recovery, backend switch)
      const n = this.nav;
      carriedView = { p: [n.position.x, n.position.y, n.position.z], yaw: n.yaw, pitch: n.pitch, roll: n.roll, mode: n.mode, pivot: [n.pivot.x, n.pivot.y, n.pivot.z], ortho: n.ortho, orthoHeight: n.orthoHeight };
    }
    this.destroyed = true;
    this.unsub?.();
    this.resizeObserver?.disconnect();
    for (const d of this.disposers) d();
    for (const v of this.views.values()) v.destroy();
    this.preview?.destroy();
    this.thumbRenderer?.destroy();
    this.gi?.destroy();
    this.containers?.destroy();
    this.texCache.clear();
    this.texAssets.clear(); // the app's asset registry is torn down with the app
    this.app?.destroy();
  }

  // ─────────────────────────── store sync ───────────────────────────
  private onStore(s: EditorState, prev: EditorState | null) {
    const scene = s.scene();
    // assets deleted from the project: free their GPU copies (containers, textures) right away
    if (prev && prev.project.assets !== s.project.assets) {
      const keep = new Set(s.project.assets.map((a) => a.id));
      for (const a of prev.project.assets) if (!keep.has(a.id)) this.forgetAsset(a.id);
    }
    // held manual edits end when the playhead moves, playback starts, the control mode changes or
    // the scene is replaced (undo / redo / load)
    if (prev && (prev.playback.frame !== s.playback.frame || (s.playback.playing && !prev.playback.playing) || prev.camControl.mode !== s.camControl.mode || prev.revision !== s.revision || prev.project.activeSceneId !== s.project.activeSceneId)) this.clearHolds();
    if (scene !== this.sceneRef || s.revision !== this.revision) {
      this.syncFromHistory = !prev || s.revision !== this.revision;
      // full rebuild only when another project/scene is loaded; undo/redo diff by reference
      const loaded = s.project.id !== this.projectId || scene.id !== this.sceneRef?.id;
      this.projectId = s.project.id;
      this.syncScene(scene, loaded);
      this.syncGi(scene, loaded);
    }
    if (!prev || prev.selection !== s.selection || prev.gizmoMode !== s.gizmoMode || prev.gizmoSpace !== s.gizmoSpace || prev.gizmoTouch !== s.gizmoTouch || prev.gizmoPrecision !== s.gizmoPrecision || prev.snap !== s.snap || prev.viewMode !== s.viewMode) this.syncGizmo(s);
    if (!prev || prev.nav !== s.nav) this.syncNav(s);
    if (!prev || prev.viewMode !== s.viewMode) this.applyViewMode(s, prev?.viewMode ?? null);
    if (!prev || prev.playback.frame !== s.playback.frame) {
      if (!s.playback.playing) this.playFrame = s.playback.frame;
    }
  }

  private syncScene(scene: SceneDoc, full: boolean) {
    const prevScene = this.sceneRef;
    this.sceneRef = scene;
    this.revision = useEditor.getState().revision;
    if (full) {
      for (const v of this.views.values()) v.destroy();
      this.views.clear();
    }
    const ctx = this.viewContext();
    // remove deleted / kind-changed
    for (const [id, v] of this.views) {
      const o = scene.objects[id];
      if (!o || o.kind !== v.obj.kind) {
        v.destroy();
        this.views.delete(id);
      }
    }
    // create / update
    for (const id of scene.order) {
      const o = scene.objects[id];
      if (!o) continue;
      let v = this.views.get(id);
      if (!v) {
        v = createView(ctx, o);
        this.app.root.addChild(v.root);
        v.init();
        this.views.set(id, v);
      } else if (v.obj !== o) {
        if (!full && !this.syncFromHistory) this.holdManualEdit(scene, v.obj, o);
        v.update(o);
      }
    }
    this.syncFromHistory = false;
    this.syncRelight(scene);
    // hierarchy
    for (const id of scene.order) {
      const o = scene.objects[id];
      const v = this.views.get(id);
      if (!o || !v) continue;
      const parentEntity = o.parentId ? this.views.get(o.parentId)?.root ?? this.app.root : this.app.root;
      if (v.root.parent !== parentEntity) v.root.reparent(parentEntity);
    }
    if (!prevScene || prevScene.environment !== scene.environment || full) {
      const rebuilt = this.env.sync(scene.environment, this.renderQuality());
      if (rebuilt) this.envColliders = this.env.colliders;
      this.nav.groundHeight = this.env.heightAt;
    }
    this.updateColliders();
    this.syncGizmo(useEditor.getState());
    if (full) this.frameActiveCamera();
  }

  /**
   * Scene-aware relighting: every part of an imported environment takes the lighting mode of its
   * environment group (absent = materials exactly as imported). Parts no-op when unchanged.
   */
  private syncRelight(scene: SceneDoc) {
    for (const v of this.views.values()) {
      if (!(v instanceof ModelView) || !v.obj.tags.includes('env-part')) continue;
      let p = v.obj.parentId;
      let l: EnvLighting | null = null;
      while (p) {
        const o = scene.objects[p];
        if (!o) break;
        if (o.kind === 'group' && o.data.env) {
          l = o.data.env.lighting ?? null;
          break;
        }
        p = o.parentId;
      }
      v.setRelight(l);
    }
  }

  /** Baked-lighting classes found on the loaded parts of an environment group (for the Inspector). */
  environmentMaterialClasses(groupId: string): Record<string, number> | null {
    const scene = useEditor.getState().scene();
    const counts: Record<string, number> = {};
    const seen = new Set<unknown>();
    let any = false;
    for (const v of this.views.values()) {
      if (!(v instanceof ModelView)) continue;
      let p = v.obj.parentId;
      while (p && p !== groupId) p = scene.objects[p]?.parentId ?? null;
      if (p !== groupId) continue;
      const cls = v.materialClasses();
      if (!cls) continue;
      any = true;
      for (const r of v.root.findComponents('render') as unknown as Array<{ meshInstances: MeshInstance[] }>)
        for (const mi of r.meshInstances) {
          const base = (mi as MeshInstance & { __origMat?: StandardMaterial }).__origMat ?? mi.material;
          if (seen.has(base)) continue;
          seen.add(base);
          const c = cls.get(base as StandardMaterial) ?? 'lit';
          counts[c] = (counts[c] ?? 0) + 1;
        }
    }
    return any ? counts : null;
  }

  /** Puts the editor camera a little behind and above the active cine camera. */
  frameActiveCamera() {
    const cv = this.activeCameraView();
    if (!cv) return;
    const p = cv.root.getPosition();
    const f = cv.root.forward;
    const yaw = (Math.atan2(-f.x, -f.z) * 180) / Math.PI;
    const pos = p.clone().sub(new Vec3(f.x, 0, f.z).normalize().mulScalar(2.5)).add(new Vec3(0, 0.9, 0));
    this.setEditorPose({ position: [pos.x, pos.y, pos.z], yaw, pitch: -14 });
    this.nav.pivot.copy(p).add(new Vec3(f.x, 0, f.z).normalize().mulScalar(3));
  }

  private updateColliders() {
    const extra: Collider[] = [];
    for (const v of this.views.values()) {
      if (v.obj.kind !== 'prop' && v.obj.kind !== 'model') continue;
      const b = entityBounds(v.root, tmpBox);
      if (!b) continue;
      const he = b.halfExtents;
      if (Math.max(he.x, he.z) < 0.25 || he.y < 0.3) continue;
      if (v.obj.tags.includes('env-part')) {
        // environment parts: only with collision on; floors / ceilings / room shells would box
        // in the whole room, so only thin walls, doors and furniture-sized parts collide
        const d = v.obj.data as { physics?: string; role?: string };
        if (d.physics === 'none' || d.role === 'floor' || d.role === 'ceiling' || d.role === 'stairs') continue;
        if (Math.min(he.x, he.z) > 0.6 && (d.role === 'architecture' || d.role === 'wall' || !d.role)) continue;
      }
      const parts = v.obj.kind === 'prop' ? getProp((v.obj.data as PropData).preset)?.colliders : undefined;
      if (parts) {
        // open frames (truss goalposts): only their solid parts, in world space
        const W = v.root.getWorldTransform();
        const c = new Vec3();
        for (const [cx, cy, cz, w, h, d] of parts) {
          const lo: [number, number, number] = [Infinity, Infinity, Infinity];
          const hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
          for (let k = 0; k < 8; k++) {
            W.transformPoint(c.set(cx + (k & 1 ? w : -w) / 2, cy + (k & 2 ? h : -h) / 2, cz + (k & 4 ? d : -d) / 2), c);
            const p = [c.x, c.y, c.z];
            for (let a = 0; a < 3; a++) {
              lo[a] = Math.min(lo[a], p[a]);
              hi[a] = Math.max(hi[a], p[a]);
            }
          }
          extra.push({ min: lo, max: hi });
        }
        continue;
      }
      const mn = b.getMin();
      const mx = b.getMax();
      extra.push({ min: [mn.x, mn.y, mn.z], max: [mx.x, mx.y, mx.z] });
    }
    this.nav.colliders = [...this.envColliders, ...extra];
  }

  private syncNav(s: EditorState) {
    const n = s.nav;
    this.nav.mode = n.mode;
    this.nav.speed = navSpeed(n);
    this.nav.sensitivityH = n.sensitivityH;
    this.nav.sensitivityV = n.sensitivityV;
    this.nav.invertY = n.invertY;
    this.nav.collision = n.collision;
    this.nav.smoothing = n.smoothing;
  }

  private applyViewMode(s: EditorState, prev: EditorState['viewMode'] | null) {
    const mode = s.viewMode;
    this.nav.ortho = mode === 'top' || mode === 'front' || mode === 'side' ? mode : null;
    if (mode === 'camera' && s.nav.pilotCamera) {
      const cv = this.activeCameraView();
      if (cv) this.nav.setFromEntity(cv.head);
    } else if (prev === 'camera' && mode === 'perspective') {
      /* keep editor pose */
    }
  }

  private syncGizmo(s: EditorState) {
    if (!this.gizmos) return;
    const ids = s.selection.filter((id) => {
      const o = s.scene().objects[id];
      if (o?.kind === 'light' && s.gizmoMode === 'rotate' && (o.data.aimLock || (o.data.aimFollow && (o.data.aimTargetId || o.data.aimPoint)))) return false;
      return o && !o.locked;
    });
    const entities = ids.map((id) => this.views.get(id)?.root).filter((e): e is Entity => !!e);
    const mode = s.gizmoMode;
    const want = mode === 'select' || s.viewMode === 'camera' || entities.length === 0 ? null : this.gizmos[mode];
    for (const g of Object.values(this.gizmos)) {
      if (g !== want) g.detach();
    }
    this.activeGizmo = want;
    // touch: larger handles and wider grab zones for a finger; precision: fine fixed steps
    for (const g of Object.values(this.gizmos)) g.size = s.gizmoTouch ? 1.55 : 1.1;
    (this.gizmos.translate as TranslateGizmo).axisLineTolerance = s.gizmoTouch ? 0.22 : 0.1;
    (this.gizmos.scale as ScaleGizmo).axisLineTolerance = s.gizmoTouch ? 0.22 : 0.1;
    (this.gizmos.rotate as RotateGizmo).ringTolerance = s.gizmoTouch ? 0.12 : 0.05;
    if (want) {
      want.coordSpace = s.gizmoSpace;
      want.snap = s.snap.grid || s.gizmoPrecision;
      want.snapIncrement = s.gizmoPrecision ? (mode === 'scale' ? 0.01 : 0.01) : mode === 'scale' ? s.snap.scale : s.snap.gridSize;
      want.snapAngleIncrement = s.gizmoPrecision ? 1 : s.snap.angle;
      const same = want.nodes.length === entities.length && want.nodes.every((n, i) => n === entities[i]);
      if (!same) want.attach(entities);
    }
  }

  private commitGizmo() {
    const s = useEditor.getState();
    const g = this.activeGizmo;
    if (!g) return;
    const entries: Array<[string, Transform]> = [];
    for (const node of g.nodes) {
      const id = objectIdOf(node as Entity);
      if (!id) continue;
      const e = node as Entity;
      let p = e.getLocalPosition();
      const r = e.getLocalEulerAngles();
      const sc = e.getLocalScale();
      const t: Transform = {
        position: [round(p.x), round(p.y), round(p.z)],
        rotation: [round(r.x, 2), round(r.y, 2), round(r.z, 2)],
        scale: [round(sc.x), round(sc.y), round(sc.z)]
      };
      entries.push([id, t]);
    }
    if (!entries.length) return;
    // (surface snap already placed the objects during the drag: the gizmo nodes hold the result)
    s.setTransforms(entries);
    // animated objects keep the drag: held over their keys at this playhead (written with Add /
    // Update Keyframe), or keyed right away with Auto key — other keys never change
    const ed = useEditor.getState();
    if (ed.camControl.autoKey) {
      for (const [id, t] of entries) {
        ed.setKey(id, 'transform', Math.round(ed.playback.frame), [...t.position, ...t.rotation, ...t.scale]);
        this.clearHold(id);
      }
    }
  }

  // ─────────────────────────── per-frame ───────────────────────────
  private activeCameraView(): CameraView | null {
    const s = useEditor.getState();
    const scene = s.scene();
    const id = this.renderCameraId ?? s.playbackCameraId ?? scene.activeCameraId;
    const v = id ? this.views.get(id) : null;
    if (v instanceof CameraView) return v;
    for (const v2 of this.views.values()) if (v2 instanceof CameraView) return v2;
    return null;
  }

  /**
   * Camera data as rendered: timeline values for focal length / focus / aperture (unless Manual
   * mode or a held edit keeps the user's), and the live focus distance (autofocus, focus pull).
   */
  private animatedCameraData(v: CameraView): CameraData {
    const d = v.data;
    const id = v.obj.id;
    const s = useEditor.getState();
    const o = this.overrides.get(id);
    const pick = (prop: TrackProperty) => {
      const val = o?.get(prop)?.[0];
      return val !== undefined && !this.overrideBlocked(s, id, prop) ? val : undefined;
    };
    const fl = pick('focalLength');
    const ap = pick('aperture');
    const fd = this.liveFocus(s, v) ?? undefined;
    if (fl === undefined && fd === undefined && ap === undefined) return d;
    return { ...d, settings: { ...d.settings, focalLengthMm: fl ?? d.settings.focalLengthMm, focusDistanceM: fd ?? d.settings.focusDistanceM, aperture: ap ?? d.settings.aperture } };
  }

  private clayMat: StandardMaterial | null = null;
  private shadingTimer = 0;
  private appliedShading: 'lit' | 'clay' | 'wireframe' = 'lit';
  /**
   * Viewport shading: swaps every world mesh to a neutral clay material or wireframe. Runs when
   * the mode changes and twice a second (to catch new objects); captures always render lit.
   */
  private applyShading(dt: number) {
    const mode = this.capturing || this.giForce ? 'lit' : useEditor.getState().shading;
    this.shadingTimer += dt;
    if (mode === this.appliedShading && (mode === 'lit' || this.shadingTimer < 0.5)) return;
    this.shadingTimer = 0;
    if (!this.clayMat) {
      const m = new StandardMaterial();
      m.name = 'viewport-clay';
      m.useMetalness = true;
      m.metalness = 0;
      m.gloss = 0.25;
      m.diffuse = new Color(0.62, 0.62, 0.6);
      m.update();
      this.clayMat = m;
    }
    const clay = this.clayMat;
    const allowed = new Set([this.app.scene.layers.getLayerByName('World')!.id, this.bodyLayer.id]);
    for (const r of this.app.root.findComponents('render') as RenderComponent[]) {
      if (!r.layers.some((l) => allowed.has(l))) continue;
      r.renderStyle = mode === 'wireframe' ? RENDERSTYLE_WIREFRAME : RENDERSTYLE_SOLID;
      for (const mi of r.meshInstances) {
        const m = mi as MeshInstance & { __litMat?: Material | null };
        if (mode === 'clay') {
          if (mi.material !== clay) {
            m.__litMat = mi.material;
            mi.material = clay;
          }
        } else if (m.__litMat) {
          if (mi.material === clay) mi.material = m.__litMat;
          delete m.__litMat;
        }
      }
    }
    this.appliedShading = mode;
  }

  /** Centroid of the user's objects: where the probe grid is centred when the set is huge. */
  private giFocus(): [number, number, number] | null {
    const objs = Object.values(useEditor.getState().scene().objects).filter((o) => o.kind === 'character' || o.kind === 'prop' || o.kind === 'model' || o.kind === 'camera');
    if (!objs.length) return null;
    const c: [number, number, number] = [0, 0, 0];
    for (const o of objs) for (let a = 0; a < 3; a++) c[a] += o.transform.position[a] / objs.length;
    return c;
  }

  /** Feed GI settings; re-bake when objects or the environment (not the GI settings) change. */
  private syncGi(scene: SceneDoc, loaded: boolean) {
    // haze only changes how visible stage beams are: no re-bake
    const { gi, stageHaze: _haze, ...env } = scene.environment;
    this.gi.setSettings(gi ?? DEFAULT_GI);
    const envKey = JSON.stringify(env);
    if (loaded || envKey !== this.giEnvKey || giObjectsChanged(this.giObjects as SceneDoc['objects'] | null, scene.objects)) this.gi.markDirty(loaded ? 1500 : 900);
    this.giObjects = scene.objects;
    this.giEnvKey = envKey;
  }

  private update(dt: number) {
    this.applyShading(dt);
    const s = useEditor.getState();
    this.gi.update(dt, this.giForce || (!s.playback.playing && !this.capturing && !this.gizmoDragging && s.shading === 'lit'));
    const scene = s.scene();
    const tl = scene.timeline;
    const now = performance.now() / 1000;

    // playback clock
    if (s.playback.playing && !this.capturing) {
      this.playFrame += dt * tl.fps * s.playback.speed;
      if (this.playFrame >= tl.durationFrames) {
        if (tl.loop) this.playFrame = this.playFrame % tl.durationFrames;
        else {
          this.playFrame = tl.durationFrames - 1;
          s.setPlaying(false);
        }
      }
      const f = Math.floor(this.playFrame);
      if (f !== s.playback.frame) s.setFrame(f);
    }
    const frame = s.playback.playing ? this.playFrame : s.playback.frame;
    this.time = frame / tl.fps;

    // timeline evaluation → transient overrides on views
    this.overrides = evaluateTimeline(tl, frame);
    this.evalFrame = frame;
    this.focusEvalCache.clear();
    this.animApplied.clear();
    this.sunTimeOverride = null;
    for (const [id, props] of this.overrides) {
      if (id === '__environment__') {
        const st = props.get('sunTime');
        if (st) this.sunTimeOverride = st[0];
        continue;
      }
      const v = this.views.get(id);
      if (!v) continue;
      if (this.drive?.id === id) continue; // the controller places a driven character
      if (v instanceof CharacterView) v.gait = props.get('gait') ?? null;
      const tr = props.get('transform');
      if (tr && !(this.gizmoDragging && this.activeGizmo?.nodes.includes(v.root)) && !this.overrideBlocked(s, id, 'transform')) {
        applyTransform(v.root, { position: [tr[0], tr[1], tr[2]], rotation: [tr[3], tr[4], tr[5]], scale: [tr[6] ?? 1, tr[7] ?? 1, tr[8] ?? 1] });
        this.animApplied.add(id);
      }
      if (v instanceof LightView) {
        v.animOutput = props.get('lightOutput')?.[0] ?? null;
        v.animKelvin = props.get('lightKelvin')?.[0] ?? null;
        v.applyLight();
      }
    }
    // views whose animation stopped driving them (track removed, manual mode, held edit) return
    // to their stored pose
    for (const id of this.lastAnimApplied) {
      const v = this.views.get(id);
      if (v && !this.animApplied.has(id) && !(this.pilot?.id === id && (this.pilotDirty || this.resetAnim))) applyTransform(v.root, v.obj.transform);
    }
    this.lastAnimApplied = new Set(this.animApplied);
    // views that lost their animation return to stored values
    for (const v of this.views.values()) {
      if (!this.overrides.has(v.obj.id)) {
        if (v instanceof CharacterView && v.gait && this.drive?.id !== v.obj.id) v.gait = null;
        if (v instanceof LightView && (v.animOutput !== null || v.animKelvin !== null)) {
          v.animOutput = null;
          v.animKelvin = null;
          v.applyLight();
        }
      }
    }
    if (this.sunTimeOverride !== null && scene.environment.sky.mode === 'dynamic') {
      const env = { ...scene.environment, sky: { ...scene.environment.sky, useTimeOfDay: true, timeOfDay: this.sunTimeOverride } };
      this.env.sync(env, this.renderQuality());
    }

    this.stepTimeOfDay(s, scene, dt);
    this.followLight(s, scene);

    // camera cuts
    let cutCam: string | null = null;
    if (tl.useCameraCuts && (s.playback.playing || this.capturing)) cutCam = cameraAtFrame(tl, frame);
    if (cutCam !== s.playbackCameraId && (s.playback.playing || this.capturing)) useEditor.setState({ playbackCameraId: cutCam });
    if (!s.playback.playing && !this.capturing && s.playbackCameraId) useEditor.setState({ playbackCameraId: null });

    this.updateDrive(s, dt);

    const timelineDriven = s.playback.playing || this.capturing || tl.tracks.length > 0 || frame > 0;
    const tick: TickInfo = { time: this.time, now, timelineDriven, dt, lookup: (id) => this.views.get(id) };
    for (const v of this.views.values()) if (v instanceof CharacterView || v instanceof CameraView || v instanceof ModelView) v.tick(tick);
    this.updateAim(dt);
    this.updateLeds(s.playback.playing || this.capturing ? this.time : now);
    this.updateHeads(s.playback.playing || this.capturing ? this.time : now, scene);
    if (this.standCache.size > this.views.size + 16) this.standCache.clear();
    for (const v of this.views.values()) if (v instanceof LightView) v.updateStand((x, y, z) => this.standGround(v.obj.id, x, y, z));

    // navigation / camera pilot
    const camMode = s.viewMode === 'camera';
    const activeCam = this.activeCameraView();
    this.stepReset(dt);
    if (camMode && s.nav.pilotCamera && activeCam && !s.playback.playing && !this.capturing) {
      this.nav.ortho = null;
      this.pilotCamera(activeCam, dt);
    } else {
      this.pilotHeight = null;
      if (this.pilotDirty) {
        // piloting stopped (playback, view or setting changed) before the move was saved
        const pv = this.pilot ? this.views.get(this.pilot.id) : null;
        if (pv instanceof CameraView) this.commitPilot(pv);
        else this.pilotDirty = false;
      }
      if (!camMode || this.drive) this.nav.update(dt); // in camera view this only feeds the drive input
    }

    this.stepFocus(s, dt, activeCam);
    this.renderViews(s, scene, dt);
    this.drawHelpers(s, scene);
    this.env.followViewer(this.view.entity.getPosition());

    // new textures (imports, environment maps) pick up the anisotropy setting right away
    const texCount = (this.device as unknown as { textures: { size: number } }).textures.size;
    if (texCount !== this.texCount) {
      this.texCount = texCount;
      this.resChangedAt = performance.now();
      this.applyAnisotropy();
    }
    this.limitFrameRate(dt, s, scene);
    this.throttleShadows(s, scene);
    this.worstFrameMs = Math.max(this.worstFrameMs, dt * 1000);

    // stats + adaptive quality
    // wall clock, not the engine's clamped dt: at low frame rates a "0.5 s" of dt is much longer
    const wall = performance.now();
    if (wall - this.statsTimer > 500) {
      this.statsTimer = wall;
      const st = this.app.stats;
      const prof = (this.device as unknown as { gpuProfiler?: { enabled: boolean } }).gpuProfiler;
      if (prof) prof.enabled = !!s.overlays.stats;
      this.events.onStats?.({
        fps: st.frame.fps,
        frameMs: st.frame.ms,
        drawCalls: st.drawCalls.total ?? st.drawCalls.forward,
        triangles: (st.frame as unknown as { triangles?: number }).triangles ?? st.frame.primitives ?? 0,
        objects: this.views.size,
        lights: [...this.views.values()].filter((v) => v instanceof LightView).length + this.env.practicals.length,
        backend: this.backend,
        renderScale: this.renderQ.renderScale,
        gpu: (this.device as unknown as { unmaskedRenderer?: string }).unmaskedRenderer ?? '',
        meshes: this.app.root.findComponents('render').reduce((n, rc) => n + ((rc as unknown as { meshInstances: unknown[] }).meshInstances?.length ?? 0), 0),
        cpuUpdateMs: st.frame.updateTime ?? 0,
        cpuRenderMs: st.frame.renderTime ?? 0,
        gpuMs: st.gpuFrameTime ?? null,
        textureMB: (st.vram?.tex ?? 0) / 1048576,
        vramMB: ((st.vram?.tex ?? 0) + (st.vram?.vb ?? 0) + (st.vram?.ib ?? 0)) / 1048576,
        fpsLimit: this.quality.fpsLimit,
        textures: this.texCount,
        buffers: this.bufferCount(),
        heapMB: (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory ? (performance as unknown as { memory: { usedJSHeapSize: number } }).memory.usedJSHeapSize / 1048576 : null,
        worstFrameMs: this.worstFrameMs,
        bufferW: this.device.width,
        bufferH: this.device.height,
        adaptive: this.quality.adaptive,
        adaptiveLevel: this.governor.level,
        adaptiveNotes: this.quality.adaptive ? ladderNotes(this.quality, this.governor.level) : [],
        targetFps: this.quality.targetFps,
        idle: this.idleT.idle,
        deviceLosses: this.deviceLosses
      });
      this.worstFrameMs = 0;
      this.trendTimer += 0.5;
      if (this.trendTimer >= 10) {
        this.trendTimer = 0;
        this.sampleTrend(st.frame.fps, (st.frame.updateTime ?? 0) + (st.frame.renderTime ?? 0), st.gpuFrameTime ?? null, st);
      }
      if (this.quality.adaptive && !this.capturing) this.adapt(st.frame.fps, (st.frame.updateTime ?? 0) + (st.frame.renderTime ?? 0), st.gpuFrameTime ?? null);
    }
  }

  /** Settings rendered now: the stored settings at the current adaptive level (captures: as stored). */
  get renderQ(): QualitySettings {
    if (this.capturing) return this.quality;
    const c = this.effCache;
    if (c && c.base === this.quality && c.level === this.governor.level) return c.q;
    const q = effectiveQuality(this.quality, this.governor.level);
    this.effCache = { base: this.quality, level: this.governor.level, q };
    return q;
  }

  /** Whether the view is rendering on demand right now (idle scene, keep-alive frames only). */
  get idle() {
    return this.idleT.idle;
  }

  private adapt(fps: number, cpuMs: number, gpuMs: number | null) {
    const g = this.governor;
    g.target = this.quality.targetFps;
    // loading hitches (new textures / buffers) and idle keep-alive frames are not judged
    const skip = document.hidden || this.idleT.idle || performance.now() - this.resChangedAt < 2500;
    // native iPad host only: a serious / critical thermal state counts as a frame-rate miss, so
    // Auto steps down before iPadOS throttles the GPU (the browser has no thermal API)
    const thermal = nativeState().caps?.thermalState;
    if (thermal === 'serious' || thermal === 'critical') fps = Math.min(fps, g.target * 0.75);
    const lv = g.push({ fps, cpuMs, gpuMs, cap: this.quality.fpsLimit, skip });
    if (lv !== null) this.applyLevel();
  }

  /**
   * Upscaling status for the Graphics dialog, from runtime state only: the render targets of the
   * last frame, the backend that was created and what the native host answered. MetalFX is never
   * reported from settings: in Browser Mode it is always unavailable.
   */
  upscaleStatus(): UpscaleStatus {
    const ns = nativeState();
    const view = this.view.upscaleState();
    if (!this.gpuInfo && this.backend === 'webgl2') {
      const p = probeWebGL2();
      this.gpuInfo = p.renderer ?? '';
    }
    const c = ns.caps;
    const browserReason = 'Browsers cannot access Apple MetalFX (MTLFXSpatialScaler / MTLFXTemporalScaler); it needs the native iPad host app (native/ios).';
    return {
      mode: ns.native ? 'native' : 'browser',
      backend: this.backend,
      gpu: c?.gpu || this.gpuInfo || 'unavailable',
      gpuFamilies: c?.gpuFamilies ?? null,
      viewport: view,
      scale: view.outputWidth ? view.inputWidth / view.outputWidth : 1,
      metalfx: ns.native
        ? {
            available: !!c?.metalfx.framework,
            spatial: !!c?.metalfx.spatial,
            temporal: !!c?.metalfx.temporal,
            reason: c ? c.metalfx.reason ?? null : ns.error ?? 'Waiting for the native host',
            viewport: false,
            viewportReason: 'WKWebView renders WebGPU in the WebKit GPU process; the app cannot hand those frames to MetalFX. The viewport uses the browser upscaler.',
            lastRun: ns.lastRun
          }
        : { available: false, spatial: false, temporal: false, reason: browserReason, viewport: false, viewportReason: browserReason, lastRun: null },
      thermal: c ? c.thermalState : 'unavailable',
      lowPowerMode: c ? c.lowPowerMode : null
    };
  }

  private sampleTrend(fps: number, cpuMs: number, gpuMs: number | null, st: { drawCalls: { total?: number; forward: number }; frame: { primitives?: number }; vram?: { tex?: number; vb?: number; ib?: number } }) {
    const heap = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    this.trend.push({
      t: (performance.now() - this.sessionT0) / 1000,
      fps,
      cpuMs,
      gpuMs,
      drawCalls: st.drawCalls.total ?? st.drawCalls.forward,
      triangles: (st.frame as { triangles?: number }).triangles ?? st.frame.primitives ?? 0,
      textures: this.texCount,
      buffers: this.bufferCount(),
      vramMB: ((st.vram?.tex ?? 0) + (st.vram?.vb ?? 0) + (st.vram?.ib ?? 0)) / 1048576,
      heapMB: heap ? heap.usedJSHeapSize / 1048576 : null,
      renderScale: this.renderQ.renderScale,
      level: this.governor.level,
      idle: this.idleT.idle || document.hidden
    });
  }

  /** Starts the session statistics again (Performance Monitor → Reset stats). */
  resetStats() {
    this.trend.reset();
    this.sessionT0 = performance.now();
    this.trendTimer = 0;
    this.worstFrameMs = 0;
    this.governor.changes = 0;
  }

  /** Re-applies everything that depends on the adaptive level. */
  private applyLevel() {
    this.effCache = null;
    this.applyAnisotropy();
    this.applyShadowCap(true);
  }

  /** Back to the stored settings (level 0), e.g. from the Performance Monitor. */
  resetAdaptive() {
    this.governor.reset(0);
    this.applyLevel();
  }

  /**
   * Adaptive shadows: the shadow map size of the current adaptive level (the ladder halves it
   * from level 4); captures and final renders always use the stored settings.
   */
  get effectiveShadowResolution(): number {
    return this.renderQ.shadowResolution;
  }

  private renderQuality(): QualitySettings {
    return this.renderQ;
  }

  private applyShadowCap(force = false) {
    const r = this.effectiveShadowResolution;
    if (!force && r === shadowCap.max) return;
    shadowCap.max = r;
    for (const v of this.views.values()) if (v instanceof LightView) v.applyLight();
    this.env.sync({ ...useEditor.getState().scene().environment }, this.renderQuality());
  }

  private renderViews(s: EditorState, scene: SceneDoc, _dt: number) {
    const camMode = s.viewMode === 'camera';
    const activeCam = this.activeCameraView();
    const ve = this.view.entity;
    const cw = this.app.graphicsDevice.width;
    const ch = this.app.graphicsDevice.height;
    const canvasAspect = cw / Math.max(1, ch);
    const q = this.renderQ;

    // hide the body of the camera we look through
    for (const v of this.views.values()) if (v instanceof CameraView) v.setBodyVisible(!(camMode && v === activeCam) && !this.capturingHideHelpers);

    let optics: ResolvedOptics | null = null;
    let camData: CameraData | null = null;
    if (activeCam) {
      camData = this.animatedCameraData(activeCam);
      optics = resolveOptics(camData, Math.round(cw));
    }
    this.currentOptics = optics;
    this.events.onOptics?.(optics);

    const cam = this.view.camera;
    let gate: GateRect | null = null;
    if (camMode && activeCam && optics && camData) {
      ve.setPosition(activeCam.renderPosition);
      ve.setEulerAngles(activeCam.renderRotation);
      // fit the gate inside the viewport; outside is matted by the UI overlay
      const ga = optics.gate.aspect;
      let vfov = optics.fov.vertical;
      if (canvasAspect >= ga) gate = { x: (1 - ga / canvasAspect) / 2, y: 0, w: ga / canvasAspect, h: 1 };
      else {
        const tanH = Math.tan(((optics.fov.horizontal * Math.PI) / 180) / 2);
        vfov = (2 * Math.atan(tanH / canvasAspect) * 180) / Math.PI;
        const gh = canvasAspect / ga;
        gate = { x: 0, y: (1 - gh) / 2, w: 1, h: gh };
      }
      if (this.capturing) gate = { x: 0, y: 0, w: 1, h: 1 };
      this.view.setPerspective(vfov, null);
      const manual = camData.settings.exposureMode !== 'auto';
      this.view.apply(q, camData, optics, { dof: true, post: true, gateH: gate.h, final: this.capturing, autoExposure: !manual, manualExposure: manual ? optics.exposure : AUTO_BASE_EXPOSURE, compensation: manual ? 0 : camData.settings.exposureCompensation, lut: this.lutTexture(camData.post.lutAssetId), peaking: s.overlays.focusPeaking && !this.capturing, zebras: s.overlays.zebras && !this.capturing, meter: (s.overlays.exposureMeter || s.overlays.histogram || s.overlays.meterMini) && !this.capturing, falseColor: s.overlays.falseColor && !this.capturing, clipWarning: s.overlays.clipWarning && !this.capturing });
      this.meterGate = gate;
      this.meterCameraId = activeCam ? s.scene().activeCameraId : null;
      this.view.setSun(this.env.sun, !!camData.optics.lensFlare && scene.environment.sky.mode !== 'color', camData.optics.anamorphicStreaks);
      this.helperLayer.enabled = false;
      this.gizmoLayer.enabled = false;
    } else {
      this.nav.apply(ve);
      if (this.nav.ortho) this.view.setOrtho(this.nav.orthoHeight);
      else this.view.setPerspective(50, null);
      // viewport exposure (Environment → Time of day & exposure): auto-adapting by default so any
      // location and hour is readable, or a fixed EV; own white balance
      const ex = viewExposure(scene.environment);
      const auto = ex.mode === 'auto';
      this.view.apply(q, camData, optics, { dof: false, post: false, autoExposure: auto, manualExposure: auto ? AUTO_BASE_EXPOSURE : engineExposure(ex.ev, ex.compensation), compensation: auto ? ex.compensation : 0, wbGains: whiteBalanceGains(ex.whiteBalanceK, 0) });
      this.view.setSun(this.env.sun, false, 0);
      this.helperLayer.enabled = !this.capturingHideHelpers;
      this.gizmoLayer.enabled = !this.capturingHideHelpers;
    }
    cam.nearClip = this.nav.ortho ? -500 : 0.05;
    this.grid.enabled = s.overlays.grid && !camMode && !this.capturingHideHelpers;
    this.gateRect = gate;
    // temporal AA history belongs to one shot: discard it on a cut, a lens swap, a jump of the
    // camera (teleport, reset) or the FOV, a new render size, another scene or location. Focus
    // changes (pulls, animated focus) need nothing: DOF runs after the TAA resolve, so it never
    // enters the history and cannot leave a ghost of the previous focus.
    {
      // a FOV jump (cut to another focal length) resets; gradual changes (zoom keys, the focus
      // breathing of a pull) reproject like camera motion and keep the history
      // during playback the limits are per timeline frame: a slow device that renders every few
      // frames of the timeline must not read the continuous motion of those frames as a cut
      const frame = s.playback.frame;
      const span = s.playback.playing ? Math.min(12, Math.max(1, Math.abs(frame - this.historyFrame))) : 1;
      this.historyFrame = frame;
      const fovDelta = Math.abs(cam.fov - this.historyFov);
      const fovJump = fovDelta > span;
      this.historyFov = cam.fov;
      const hk = `${camMode ? (activeCam?.obj.id ?? 'none') : 'editor'}|${camMode ? (camData?.lensId ?? '') : ''}|${this.nav.ortho ? 'o' : 'p'}|${this.app.graphicsDevice.width}x${this.app.graphicsDevice.height}|${q.renderScale}|${scene.id}|${scene.environment.presetId}`;
      const pos = ve.getPosition();
      const jumped = this.historyPos.distance(pos) > 1.5 * span;
      if (hk !== this.historyKey || jumped || fovJump) {
        if (this.historyKey) {
          this.historyResetReason = hk !== this.historyKey ? `view changed: ${this.historyKey} → ${hk}` : jumped ? `camera jumped ${this.historyPos.distance(pos).toFixed(2)} m over ${span} frame(s)` : `FOV jumped ${fovDelta.toFixed(2)}° over ${span} frame(s)`;
          this.view.resetHistory();
        }
        this.historyKey = hk;
      }
      this.historyPos.copy(pos);
    }
    const gateKey = gate ? `${gate.x.toFixed(4)},${gate.y.toFixed(4)},${gate.w.toFixed(4)},${gate.h.toFixed(4)}` : 'none';
    if (gateKey !== this.lastGate) {
      this.lastGate = gateKey;
      this.events.onGate?.(gate);
    }

    // PiP preview of the active camera
    this.renderPip(s, scene, activeCam, camData, optics, canvasAspect, camMode);

    // multi-view: main view top-left, ortho tiles in the other quadrants
    const mv = s.multiView && !this.capturing;
    const half = (x: number, y: number) => new (cam.rect.constructor as never as new (a: number, b: number, c: number, d: number) => typeof cam.rect)(x, y, 0.5, 0.5);
    cam.rect = mv ? half(0, 0.5) : new (cam.rect.constructor as never as new (a: number, b: number, c: number, d: number) => typeof cam.rect)(0, 0, 1, 1);
    const center = this.nav.pivot;
    const vx = viewExposure(scene.environment);
    const exposure = optics?.exposure ?? (vx.mode === 'manual' ? engineExposure(vx.ev, vx.compensation) : engineExposure(this.editorEv(scene)));
    this.tiles.forEach((t, i) => {
      t.enabled = mv;
      if (!mv) return;
      const c = t.camera!;
      c.projection = PROJECTION_ORTHOGRAPHIC;
      c.orthoHeight = Math.max(4, this.nav.orthoHeight);
      c.nearClip = -500;
      c.camera.exposureScale = exposure;
      c.rect = half(i === 0 ? 0.5 : i === 1 ? 0 : 0.5, i === 0 ? 0.5 : 0);
      if (i === 0) {
        t.setPosition(center.x, center.y + 50, center.z);
        t.setEulerAngles(-90, 0, 0);
      } else if (i === 1) {
        t.setPosition(center.x, center.y, center.z + 50);
        t.setEulerAngles(0, 0, 0);
      } else {
        t.setPosition(center.x + 50, center.y, center.z);
        t.setEulerAngles(0, 90, 0);
      }
    });
    void scene;
  }

  /**
   * The PiP: the active camera through the same pipeline and settings as the Camera Preview
   * (camera view) - only the output size differs. Quality: 'match' = the Camera Preview quality at
   * the PiP's displayed size in device pixels; 'performance' = half that size, no TAA / SSAO /
   * MSAA, performance DOF (reported as reduced); 'custom' = Camera Preview quality at a chosen width.
   */
  private renderPip(s: EditorState, scene: SceneDoc, activeCam: CameraView | null, camData: CameraData | null, optics: ResolvedOptics | null, canvasAspect: number, camMode: boolean) {
    const comp = this.view.pipComposite;
    const pipOn = s.pip && !camMode && !!activeCam && !!optics && !!camData && !s.multiView && !this.capturing;
    this.pipView.entity.enabled = pipOn;
    if (!pipOn || !activeCam || !optics || !camData) {
      if (comp.enabled) {
        comp.enabled = false;
        comp.texture = null;
        this.view.frame.update();
      }
      this.pipStatus = { ...this.pipStatus, on: false };
      return;
    }
    const cw = this.app.graphicsDevice.width;
    const ch = this.app.graphicsDevice.height;
    const pw = 0.28;
    const ph = Math.min(0.5, (pw * canvasAspect) / optics.gate.aspect);
    // with on-screen joysticks the bottom corners are taken: dock the PiP top-right under the toolbar
    const cssH = Math.max(1, this.app.graphicsDevice.canvas.clientHeight);
    const py = s.ui.joysticks ? Math.max(0.03, 1 - ph - (overlayInsets.top + 2) / cssH) : 0.03;
    const rect: [number, number, number, number] = [1 - pw - 0.012, py, pw, ph];
    const dispW = Math.max(16, Math.round(pw * cw));
    const dispH = Math.max(16, Math.round(ph * ch));
    const pq = s.pipQuality;
    const maxTex = this.app.graphicsDevice.maxTextureSize || 4096;
    let rw = dispW;
    let rh = dispH;
    if (pq.mode === 'performance') {
      rw = Math.max(16, Math.round(dispW / 2));
      rh = Math.max(16, Math.round(dispH / 2));
    } else if (pq.mode === 'custom') {
      rw = Math.min(maxTex, Math.max(160, Math.round(pq.width)));
      rh = Math.min(maxTex, Math.max(16, Math.round(rw / optics.gate.aspect)));
    }
    if (this.pipRT.width !== rw || this.pipRT.height !== rh) this.pipRT.resize(rw, rh);

    const v = this.pipView;
    v.entity.setPosition(activeCam.renderPosition);
    v.entity.setEulerAngles(activeCam.renderRotation);
    // the target has the gate's aspect: the vertical FOV of the gate, no letterbox (gateH = 1)
    v.setPerspective(optics.fov.vertical, optics.gate.aspect);
    const perf = pq.mode === 'performance';
    const q: QualitySettings = perf ? { ...this.renderQ, taa: false, ssao: false, msaa: 1, renderScale: Math.min(1, this.renderQ.renderScale), upscaler: 'spatial' } : this.renderQ;
    const manual = camData.settings.exposureMode !== 'auto';
    this.env.syncMirrors();
    v.apply(q, camData, optics, { dof: true, post: true, gateH: 1, autoExposure: !manual, manualExposure: manual ? optics.exposure : AUTO_BASE_EXPOSURE, compensation: manual ? 0 : camData.settings.exposureCompensation, lut: this.lutTexture(camData.post.lutAssetId) });
    if (perf && v.dof.enabled && v.dof.quality !== 'performance') {
      v.dof.quality = 'performance';
      v.frame.update();
    }
    v.setSun(this.env.sun, !!camData.optics.lensFlare && scene.environment.sky.mode !== 'color', camData.optics.anamorphicStreaks);
    // temporal history of the PiP: same rules as the main view (cut, jump, FOV, size)
    const hk = `${activeCam.obj.id}|${Math.round(v.camera.fov * 4)}|${rw}x${rh}|${q.renderScale}`;
    const pos = activeCam.renderPosition;
    if (hk !== this.pipHistoryKey || this.pipHistoryPos.distance(pos) > 1.5) {
      if (this.pipHistoryKey) v.resetHistory();
      this.pipHistoryKey = hk;
    }
    this.pipHistoryPos.copy(pos);

    const wasActive = comp.active;
    comp.enabled = true;
    comp.texture = this.pipRT.colorBuffer;
    comp.rect = rect;
    comp.outputSize = [cw, ch];
    comp.borderPx = Math.max(1, Math.round(this.app.graphicsDevice.maxPixelRatio));
    if (!wasActive) this.view.frame.update();
    else comp.update();
    this.pipStatus = { on: true, width: rw, height: rh, displayWidth: dispW, displayHeight: dispH, mode: pq.mode, reduced: perf || (pq.mode === 'custom' && rw < dispW), box: { x: rect[0], y: 1 - rect[1] - rect[3], w: rect[2], h: rect[3] } };
  }

  /** Rough editor EV so auto exposure starts in the right range. */
  private editorEv(scene: SceneDoc) {
    const lux = this.env.sunLux * 0.5 + this.env.skyLux + 200;
    void scene;
    return Math.log2(Math.max(1, lux) / 2.5);
  }

  /**
   * Incident light meter: illuminance (lux) at a point on a surface facing `normal`, from the
   * sun, the sky estimate and every scene light. Used to set camera exposure / ND.
   */
  meterAt(point: Vec3, normal: Vec3) {
    // sky: fraction of a few upward rays that escape the set
    const dirs = [new Vec3(0, 1, 0), new Vec3(0.6, 0.8, 0), new Vec3(-0.6, 0.8, 0), new Vec3(0, 0.8, 0.6), new Vec3(0, 0.8, -0.6), normal.clone().add(new Vec3(0, 0.4, 0)).normalize()];
    const open = dirs.filter((d) => !this.occluded(point, d, 200)).length / dirs.length;
    let lux = this.env.skyLux * (0.08 + 0.92 * open);
    const sunDir = this.env.sun.up; // towards the sun
    if (this.env.sun.enabled && !this.occluded(point, sunDir, 500)) lux += fromEngineIntensity(this.env.sun.light!.intensity) * LUX_PER_UNIT * Math.max(0, normal.dot(sunDir));
    for (const v of this.views.values()) {
      if (!(v instanceof LightView)) continue;
      const lp = v.emitter.getPosition();
      const to = tmpV.sub2(lp, point);
      const dist = to.length();
      to.normalize();
      if (this.occluded(point, to.clone(), dist - 0.3)) continue;
      lux += v.illuminanceAt(point) * Math.max(0.2, normal.dot(to));
    }
    for (const p of this.env.practicals) {
      if (!p.entity.enabled) continue;
      const lp = p.entity.getPosition();
      const d2 = Math.max(0.25, lp.distance(point) ** 2);
      lux += (fromEngineIntensity(p.entity.light!.intensity) * LUX_PER_UNIT) / d2 * 0.5;
    }
    return lux;
  }

  /** Ray vs. collider AABBs (environment walls/buildings + large props). */
  occluded(from: Vec3, dir: Vec3, maxDist: number) {
    for (const c of this.nav.colliders) {
      let tmin = 0.05;
      let tmax = maxDist;
      let hit = true;
      for (let a = 0; a < 3; a++) {
        const o = a === 0 ? from.x : a === 1 ? from.y : from.z;
        const d = a === 0 ? dir.x : a === 1 ? dir.y : dir.z;
        if (Math.abs(d) < 1e-6) {
          if (o < c.min[a] || o > c.max[a]) {
            hit = false;
            break;
          }
          continue;
        }
        let t1 = (c.min[a] - o) / d;
        let t2 = (c.max[a] - o) / d;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) {
          hit = false;
          break;
        }
      }
      if (hit) return true;
    }
    return false;
  }

  /**
   * Sets each camera's exposure (ND, then ISO, then compensation) so that a subject at the focus
   * distance is exposed to the incident meter reading. Used after loading templates and by the
   * inspector's "Meter" button. Not recorded in undo history when `record` is false.
   */
  autoExposeCameras(ids?: string[], record = false) {
    const s = useEditor.getState();
    const scene = s.scene();
    const targets = ids ?? Object.values(scene.objects).filter((o) => o.kind === 'camera').map((o) => o.id);
    const results = new Map<string, { ndStops: number; iso: number; comp: number; lux: number }>();
    for (const id of targets) {
      const v = this.views.get(id);
      if (!(v instanceof CameraView)) continue;
      v.tick({ time: this.time, now: performance.now() / 1000, timelineDriven: false, dt: 0, lookup: (x) => this.views.get(x) });
      const m = this.meterCamera(id);
      if (!m) continue;
      const d = v.data;
      const body = d.settings;
      const o = resolveOptics({ ...d, settings: { ...body, ndStops: 0, exposureCompensation: 0 } });
      let delta = m.ev - o.ev100; // stops of light to remove (+) or add (−)
      let iso = body.iso;
      let nd = 0;
      if (delta > 0) {
        nd = Math.min(7, Math.round(delta * 3) / 3);
        delta -= nd;
      } else {
        // too dark: raise ISO up to 3200, the rest becomes positive compensation
        while (delta < -0.5 && iso < 3200) {
          iso *= 2;
          delta += 1;
        }
      }
      const comp = Math.max(-3, Math.min(3, Math.round(-delta * 3) / 3));
      results.set(id, { ndStops: nd, iso, comp, lux: m.lux });
    }
    if (!results.size) return results;
    s.mutateScene(
      (sc) => {
        for (const [id, r] of results) {
          const o = sc.objects[id];
          if (o?.kind !== 'camera') continue;
          o.data.settings.ndStops = r.ndStops;
          o.data.settings.iso = r.iso;
          o.data.settings.exposureCompensation = r.comp;
        }
      },
      { record, key: 'meter' }
    );
    return results;
  }

  private meterSample: MeterSample | null = null;
  private meterGate: GateRect | null = null;
  private meterCameraId: string | null = null;
  private meterHooked = false;

  /**
   * Exposure meter reading of the frame on screen (camera view): the rendered scene luminance
   * inside the gate for the meter mode, against the camera's own exposure settings. null while
   * the meter is off, not in camera view, or before the first sample arrives.
   */
  exposureReading(): (MeterReading & { cameraId: string; ageMs: number; evSettings: number; evApplied: number; evScene: number; iso: number; aperture: number; shutter: number; ndStops: number; compensation: number; auto: boolean; mode: MeterMode }) | null {
    if (!this.meterHooked) {
      this.meterHooked = true;
      this.view.meter.onSample = (x) => (this.meterSample = x);
    }
    const s = useEditor.getState();
    const smp = this.meterSample;
    const id = this.meterCameraId;
    const v = id ? this.views.get(id) : null;
    if (!smp || !id || !(v instanceof CameraView) || s.viewMode !== 'camera' || !this.view.meter.enabled) return null;
    const d = v.data;
    const o = resolveOptics(d);
    const r = meter(smp, { mode: s.meter.mode, spot: s.meter.spot, gate: this.meterGate ?? undefined, topDown: this.app.graphicsDevice.isWebGPU });
    const auto = d.settings.exposureMode === 'auto';
    return {
      ...r,
      cameraId: id,
      ageMs: performance.now() - smp.at,
      evSettings: o.ev100,
      // EV100 the renderer actually applied (inverse of engineExposure: E = 50000 / (2.5 · 2^EV))
      evApplied: Math.log2(LUX_PER_UNIT / (2.5 * Math.max(1e-9, smp.exposure))),
      // EV100 that would expose the metered area at middle grey: offset stops over → offset more EV
      evScene: Math.log2(LUX_PER_UNIT / (2.5 * Math.max(1e-9, smp.exposure))) + r.offset,
      iso: d.settings.iso,
      aperture: d.settings.aperture,
      shutter: o.shutterSeconds,
      ndStops: d.settings.ndStops ?? 0,
      compensation: d.settings.exposureCompensation,
      auto,
      mode: s.meter.mode
    };
  }

  /** Suggest ISO / ND for the camera so that a subject at its focus distance is correctly exposed. */
  meterCamera(cameraId: string): { lux: number; ev: number; ndStops: number } | null {
    const v = this.views.get(cameraId);
    if (!(v instanceof CameraView)) return null;
    const d = v.data;
    const pos = v.head.getPosition();
    const fwd = v.head.forward;
    const target = pos.clone().add(fwd.clone().mulScalar(d.settings.focusDistanceM));
    const lux = this.meterAt(target, fwd.clone().mulScalar(-1));
    const evNeeded = Math.log2(Math.max(0.01, lux) / 2.5);
    const o = resolveOptics({ ...d, settings: { ...d.settings, ndStops: 0 } });
    const nd = Math.max(0, Math.round((evNeeded - o.ev100) * 3) / 3);
    return { lux, ev: evNeeded, ndStops: Math.min(10, nd) };
  }

  // ─────────────────────────── helpers (lines) ───────────────────────────
  private capturingHideHelpers = false;

  private drawHelpers(s: EditorState, scene: SceneDoc) {
    if (s.viewMode === 'camera' || this.capturingHideHelpers) return;
    const layer = this.helperLayer;
    const ov = s.overlays;
    const pos: number[] = [];
    const col: number[] = [];
    // helper lines render in the exposed HDR frame: undo the view's exposure so they keep their
    // colour at night (×100 auto exposure would turn every helper white)
    const vexp = this.view.autoExposure.enabled ? this.view.autoExposure.exposure : this.view.exposure.scale;
    const k = 1 / Math.max(1e-6, vexp || 1);
    const line = (a: Vec3, b: Vec3, c: Color) => {
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z);
      col.push(c.r * k, c.g * k, c.b * k, c.a, c.r * k, c.g * k, c.b * k, c.a);
    };
    const sel = new Set(s.selection);
    const selColor = new Color(1, 0.62, 0.1);
    // selection boxes
    for (const id of s.selection) {
      const v = this.views.get(id);
      if (!v) continue;
      const b = entityBounds(v.root, tmpBox);
      if (!b) continue;
      const mn = b.getMin().clone();
      const mx = b.getMax().clone();
      const c = [
        new Vec3(mn.x, mn.y, mn.z), new Vec3(mx.x, mn.y, mn.z), new Vec3(mx.x, mn.y, mx.z), new Vec3(mn.x, mn.y, mx.z),
        new Vec3(mn.x, mx.y, mn.z), new Vec3(mx.x, mx.y, mn.z), new Vec3(mx.x, mx.y, mx.z), new Vec3(mn.x, mx.y, mx.z)
      ];
      for (const [a, b2] of [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]]) line(c[a], c[b2], selColor);
    }
    // camera frustums + focus plane
    for (const v of this.views.values()) {
      if (!(v instanceof CameraView) || !v.root.enabled) continue;
      if (!ov.frustums && !sel.has(v.obj.id)) continue;
      const d = this.animatedCameraData(v);
      const o = resolveOptics(d);
      const isActive = v.obj.id === scene.activeCameraId;
      const c = sel.has(v.obj.id) ? selColor : isActive ? new Color(0.35, 0.85, 1) : new Color(0.55, 0.6, 0.7);
      const h = v.head;
      const p = h.getPosition();
      const f = h.forward;
      const r = h.right;
      const u = h.up;
      const th = Math.tan(((o.fov.horizontal * Math.PI) / 180) / 2);
      const tv = Math.tan(((o.fov.vertical * Math.PI) / 180) / 2);
      const corner = (dist: number, sx: number, sy: number) => p.clone().add(f.clone().mulScalar(dist)).add(r.clone().mulScalar(sx * th * dist)).add(u.clone().mulScalar(sy * tv * dist));
      const far = Math.min(6, Math.max(1.5, d.settings.focusDistanceM));
      const cs = [corner(far, -1, -1), corner(far, 1, -1), corner(far, 1, 1), corner(far, -1, 1)];
      for (let i = 0; i < 4; i++) {
        line(p, cs[i], c);
        line(cs[i], cs[(i + 1) % 4], c);
      }
      // up indicator triangle
      const top = corner(far, 0, 1.25);
      line(cs[2], top, c);
      line(cs[3], top, c);
      if (ov.focusPlane || sel.has(v.obj.id)) {
        const fd = d.settings.focusDistanceM;
        const fc = [corner(fd, -1, -1), corner(fd, 1, -1), corner(fd, 1, 1), corner(fd, -1, 1)];
        const focusC = new Color(0.3, 1, 0.45);
        for (let i = 0; i < 4; i++) line(fc[i], fc[(i + 1) % 4], focusC);
        line(fc[0], fc[2], focusC);
        line(fc[1], fc[3], focusC);
        // near / far DOF limits
        const dofC = new Color(0.3, 0.7, 0.4);
        for (const dist of [o.dof.nearM, Math.min(o.dof.farM, fd * 6)]) {
          if (!Number.isFinite(dist) || dist <= 0) continue;
          const dc = [corner(dist, -1, -1), corner(dist, 1, -1), corner(dist, 1, 1), corner(dist, -1, 1)];
          for (let i = 0; i < 4; i++) line(dc[i], dc[(i + 1) % 4], dofC);
        }
      }
    }
    // light helpers
    if (ov.lightHelpers) {
      for (const v of this.views.values()) {
        if (!(v instanceof LightView) || !v.root.enabled) continue;
        const d = v.data;
        const c = sel.has(v.obj.id) ? selColor : new Color(1, 0.85, 0.4);
        const e = v.emitter;
        // the pivot (a strip's emitters are spread along it); beam along the object's −Z (a moving head's head)
        const bf = v.beamFrame;
        const p = bf.getPosition();
        const dir = bf.forward;
        if (d.type === 'spot' || d.type === 'area') {
          // fixed slant length: wide LED beams (150°+) would otherwise draw cones metres across
          const small = getFixture(d.fixtureId).category !== 'studio' && !sel.has(v.obj.id);
          const slant = Math.min(d.range, small ? 0.6 : d.outerCone > 100 ? 1.2 : 2.5);
          const half = ((d.outerCone / 2) * Math.PI) / 180;
          const len = slant * Math.cos(half);
          const rad = slant * Math.sin(half);
          const a = bf.right;
          const b = bf.up;
          const ring: Vec3[] = [];
          for (let i = 0; i < 16; i++) {
            const t = (i / 16) * Math.PI * 2;
            ring.push(p.clone().add(dir.clone().mulScalar(len)).add(a.clone().mulScalar(Math.cos(t) * rad)).add(b.clone().mulScalar(Math.sin(t) * rad)));
          }
          for (let i = 0; i < 16; i++) line(ring[i], ring[(i + 1) % 16], c);
          for (let i = 0; i < 16; i += 4) line(p, ring[i], c);
        } else if (d.type === 'point') {
          const rr = Math.min(0.5, d.range * 0.05);
          for (const [ax, bx] of [[e.right, e.up], [e.up, e.forward], [e.right, e.forward]] as const) {
            for (let i = 0; i < 16; i++) {
              const t0 = (i / 16) * Math.PI * 2;
              const t1 = ((i + 1) / 16) * Math.PI * 2;
              line(p.clone().add(ax.clone().mulScalar(Math.cos(t0) * rr)).add(bx.clone().mulScalar(Math.sin(t0) * rr)), p.clone().add(ax.clone().mulScalar(Math.cos(t1) * rr)).add(bx.clone().mulScalar(Math.sin(t1) * rr)), c);
            }
          }
        } else {
          line(p, p.clone().add(dir.clone().mulScalar(3)), c);
        }
      }
    }
    // camera / object paths from transform tracks
    if (ov.cameraPath) {
      const tl = scene.timeline;
      for (const tr of tl.tracks) {
        if (tr.property !== 'transform' || tr.keys.length < 2) continue;
        const o = scene.objects[tr.targetId];
        if (!o) continue;
        const parent = o.parentId ? this.views.get(o.parentId)?.root : null;
        const c = o.kind === 'camera' ? new Color(0.35, 0.85, 1) : new Color(0.9, 0.5, 1);
        const first = tr.keys[0].frame;
        const last = tr.keys[tr.keys.length - 1].frame;
        const steps = Math.min(240, Math.max(16, (last - first) / 2));
        let prev: Vec3 | null = null;
        for (let i = 0; i <= steps; i++) {
          const f = first + ((last - first) * i) / steps;
          const val = evaluateTrack(tr, f);
          if (!val) continue;
          const pt = new Vec3(val[0], val[1], val[2]);
          if (parent) parent.getWorldTransform().transformPoint(pt, pt);
          if (prev) line(prev, pt, c);
          prev = pt;
        }
        for (const k of tr.keys) {
          const pt = new Vec3(k.value[0], k.value[1], k.value[2]);
          if (parent) parent.getWorldTransform().transformPoint(pt, pt);
          const sz = 0.08;
          line(pt.clone().add(new Vec3(-sz, 0, 0)), pt.clone().add(new Vec3(sz, 0, 0)), Color.WHITE);
          line(pt.clone().add(new Vec3(0, -sz, 0)), pt.clone().add(new Vec3(0, sz, 0)), Color.WHITE);
          line(pt.clone().add(new Vec3(0, 0, -sz)), pt.clone().add(new Vec3(0, 0, sz)), Color.WHITE);
        }
      }
    }
    // light aim: line to the target, target cross, beam footprint at the target
    for (const v of this.views.values()) {
      if (!(v instanceof LightView) || !v.root.enabled) continue;
      const d = v.obj.data as LightData;
      if (!sel.has(v.obj.id) && !(d.aimFollow && ov.lightHelpers)) continue;
      const tp = this.aimPointOf(d, v.obj.id);
      if (!tp) continue;
      const from = v.beamFrame.getPosition();
      const ac = sel.has(v.obj.id) ? new Color(1, 0.8, 0.2) : new Color(1, 0.8, 0.2, 0.45);
      line(from, tp, ac);
      const sz = 0.12;
      line(tp.clone().add(new Vec3(-sz, 0, 0)), tp.clone().add(new Vec3(sz, 0, 0)), ac);
      line(tp.clone().add(new Vec3(0, -sz, 0)), tp.clone().add(new Vec3(0, sz, 0)), ac);
      line(tp.clone().add(new Vec3(0, 0, -sz)), tp.clone().add(new Vec3(0, 0, sz)), ac);
      if (d.type === 'spot' && sel.has(v.obj.id)) {
        // where the beam lands: outer cone circle on the plane through the target
        const fwd = v.beamFrame.forward;
        const dist = tp.clone().sub(from).dot(fwd);
        if (dist > 0.1) {
          const rad = dist * Math.tan(((d.outerCone / 2) * Math.PI) / 180);
          const r = v.beamFrame.right;
          const u = v.beamFrame.up;
          const c0 = from.clone().add(fwd.clone().mulScalar(dist));
          let prev: Vec3 | null = null;
          for (let i = 0; i <= 40; i++) {
            const t = (i / 40) * Math.PI * 2;
            const q = c0.clone().add(r.clone().mulScalar(Math.cos(t) * rad)).add(u.clone().mulScalar(Math.sin(t) * rad));
            if (prev) line(prev, q, ac);
            prev = q;
          }
        }
      }
    }
    // snap feedback: placed bounds, contact point, surface normal, guide line (green = valid,
    // red = no surface / too far: the object stays where the gizmo put it)
    if (this.snapMarks.length || this.snapPreview) {
      const now = performance.now();
      this.snapMarks = this.snapMarks.filter((m) => m.until > now);
      const V = (p: V3) => new Vec3(p[0], p[1], p[2]);
      for (const m of this.snapPreview ? [...this.snapMarks, this.snapPreview] : this.snapMarks) {
        const c = m.valid ? new Color(0.25, 1, 0.5) : new Color(1, 0.3, 0.25);
        const faint = new Color(c.r, c.g, c.b, 0.55);
        const k = m.corners.map(V);
        for (const [a, b] of BOX_EDGES) line(k[a], k[b], c);
        const p = V(m.contact);
        const n = V(m.normal);
        // contact cross in the surface plane + normal arrow
        const t1 = Math.abs(n.y) > 0.9 ? new Vec3(1, 0, 0) : new Vec3().cross(n, Vec3.UP).normalize();
        const t2 = new Vec3().cross(n, t1).normalize();
        const r = 0.12;
        line(p.clone().add(t1.clone().mulScalar(r)), p.clone().sub(t1.clone().mulScalar(r)), c);
        line(p.clone().add(t2.clone().mulScalar(r)), p.clone().sub(t2.clone().mulScalar(r)), c);
        const tip = p.clone().add(n.clone().mulScalar(0.35));
        line(p, tip, c);
        line(tip, tip.clone().sub(n.clone().mulScalar(0.08)).add(t1.clone().mulScalar(0.05)), c);
        line(tip, tip.clone().sub(n.clone().mulScalar(0.08)).sub(t1.clone().mulScalar(0.05)), c);
        // guide line: from where the pointer / object was to the contact
        line(V(m.from), p, faint);
      }
    }
    // terrain brush cursor
    const brush = s.terrainBrush;
    if (brush && this.brushHit) {
      const bc = brush.mode === 'erase' ? new Color(1, 0.35, 0.3) : brush.mode === 'plant' ? new Color(0.4, 1, 0.45) : new Color(0.35, 0.85, 1);
      const ring = (rad: number, c: Color) => {
        let prev: Vec3 | null = null;
        for (let i = 0; i <= 48; i++) {
          const t = (i / 48) * Math.PI * 2;
          const x = this.brushHit!.x + Math.cos(t) * rad;
          const z = this.brushHit!.z + Math.sin(t) * rad;
          const pt = new Vec3(x, this.env.heightAt(x, z) + 0.05, z);
          if (prev) line(prev, pt, c);
          prev = pt;
        }
      };
      ring(brush.radius, bc);
      ring(brush.radius * 0.5, new Color(bc.r * 0.6, bc.g * 0.6, bc.b * 0.6));
      const h = this.brushHit;
      line(new Vec3(h.x, h.y + 0.02, h.z), new Vec3(h.x, h.y + Math.max(0.5, brush.radius * 0.3), h.z), bc);
    }
    // world axes
    if (ov.axes && !this.nav.ortho) {
      line(new Vec3(0, 0.001, 0), new Vec3(1, 0.001, 0), new Color(1, 0.25, 0.25));
      line(new Vec3(0, 0.001, 0), new Vec3(0, 1, 0), new Color(0.3, 1, 0.3));
      line(new Vec3(0, 0.001, 0), new Vec3(0, 0.001, 1), new Color(0.3, 0.5, 1));
    }
    if (pos.length) this.app.drawLineArrays(pos, col, false, layer);
  }

  // ─────────────────────────── input ───────────────────────────
  private bindInput() {
    const c = this.canvas;
    c.style.touchAction = 'none';
    c.tabIndex = 0;
    const pointers = new Map<number, { x: number; y: number; button: number; type: string; startX: number; startY: number; moved: boolean; t: number; held?: boolean; multi?: boolean }>();
    let pinchDist = 0;
    // two-finger gesture: start state, the gesture it locked to, and the largest finger travel (for the two-finger tap)
    let two: { t: number; dist0: number; ang0: number; mid0: { x: number; y: number }; lock: TwoFingerGesture | null; maxMove: number; count: number } | null = null;
    let lastTap: { t: number; x: number; y: number } | null = null;
    // long press (touch / pen) = context menu; any movement or a second finger cancels it
    let holdTimer = 0;
    const cancelHold = () => {
      window.clearTimeout(holdTimer);
      holdTimer = 0;
    };
    let pinchAngle = 0;
    let pinchMid = { x: 0, y: 0 };

    const brushActive = () => {
      const s = useEditor.getState();
      return s.terrainBrush && s.viewMode !== 'camera' ? s.terrainBrush : null;
    };
    const onDown = (e: PointerEvent) => {
      c.focus({ preventScroll: true });
      if (e.defaultPrevented) return; // gizmo handled it
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, button: e.button, type: e.pointerType, startX: e.clientX, startY: e.clientY, moved: false, t: performance.now() });
      if (pointers.size === 1 && e.button === 0 && !e.altKey && brushActive()) {
        this.beginStroke(e.clientX, e.clientY);
      } else if (this.stroke) this.cancelStroke(); // a second finger turns the gesture into navigation
      cancelHold();
      if (pointers.size === 1 && e.pointerType !== 'mouse' && e.button === 0 && !brushActive() && !this.gizmoDragging) {
        const id = e.pointerId;
        holdTimer = window.setTimeout(() => {
          holdTimer = 0;
          const p = pointers.get(id);
          if (!p || pointers.size !== 1 || Math.hypot(p.x - p.startX, p.y - p.startY) > 10 || this.gizmoDragging) return;
          p.held = true;
          navigator.vibrate?.(12);
          void this.openContextMenu(p.x, p.y);
        }, 550);
      }
      if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
        pinchAngle = Math.atan2(b.y - a.y, b.x - a.x);
        pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        for (const q of pointers.values()) q.multi = true;
        if (a.type !== 'mouse' && b.type !== 'mouse') two = { t: performance.now(), dist0: pinchDist, ang0: pinchAngle, mid0: pinchMid, lock: null, maxMove: 0, count: 2 };
      } else if (pointers.size > 2 && two) two.count = pointers.size;
      if (e.button === 2 || e.button === 1) e.preventDefault();
    };
    const onMove = (e: PointerEvent) => {
      if (brushActive()) {
        const rect = c.getBoundingClientRect();
        this.brushHit = this.terrainRay(e.clientX - rect.left, e.clientY - rect.top);
      } else this.brushHit = null;
      const p = pointers.get(e.pointerId);
      if (!p) return;
      if (this.stroke) {
        p.x = e.clientX;
        p.y = e.clientY;
        p.moved = true;
        this.continueStroke();
        return;
      }
      const dx = e.clientX - p.x;
      const dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 4) p.moved = true;
      if (two && p.multi) two.maxMove = Math.max(two.maxMove, Math.hypot(e.clientX - p.startX, e.clientY - p.startY));
      if (holdTimer && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 10) cancelHold();
      if (p.held) return; // the finger rests on the open menu's anchor
      if (this.gizmoDragging) return;
      const s = useEditor.getState();
      const camMode = s.viewMode === 'camera';
      if (camMode && !s.nav.pilotCamera) return;
      if (pointers.size >= 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        // touch: lock to one gesture (pinch = zoom, rotate = twist, two-finger drag = pan) once it is clear
        let lock: TwoFingerGesture | null = null;
        if (two) {
          if (!two.lock) {
            let a0 = ang - two.ang0;
            if (a0 > Math.PI) a0 -= 2 * Math.PI;
            if (a0 < -Math.PI) a0 += 2 * Math.PI;
            two.lock = classifyTwoFinger(dist - two.dist0, a0, dist, Math.hypot(mid.x - two.mid0.x, mid.y - two.mid0.y));
          }
          lock = two.lock;
        }
        if (pinchDist > 0 && (!two || lock === 'pinch')) this.nav.dolly((dist - pinchDist) * 0.02);
        if (!two || lock === 'pan') this.nav.pan(mid.x - pinchMid.x, mid.y - pinchMid.y);
        let da = ((ang - pinchAngle) * 180) / Math.PI;
        if (da > 180) da -= 360;
        if (da < -180) da += 360;
        if (Math.abs(da) < 20 && (!two || lock === 'rotate')) this.nav.twist(-da);
        pinchDist = dist;
        pinchAngle = ang;
        pinchMid = mid;
        return;
      }
      if (p.type === 'touch') {
        this.nav.look(dx, dy);
        return;
      }
      const alt = e.altKey;
      if (p.button === 2 || (p.button === 0 && alt)) {
        if (alt && this.nav.mode !== 'orbit') {
          this.nav.mode = 'orbit';
          this.nav.look(dx, dy);
          this.nav.mode = useEditor.getState().nav.mode;
        } else this.nav.look(dx, dy);
      } else if (p.button === 1) this.nav.pan(dx, dy);
      else if (p.button === 0 && this.nav.mode === 'orbit' && p.moved && !this.activeGizmo) this.nav.look(dx, dy);
    };
    const onUp = (e: PointerEvent) => {
      const p = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      cancelHold();
      if (pointers.size < 2) pinchDist = 0;
      if (!p) return;
      if (p.held) return; // long press opened the context menu
      if (p.multi) {
        // the last finger of a two-finger touch lifts: a quick still tap = undo
        if (two && pointers.size === 0) {
          const tapped = !two.lock && e.type === 'pointerup' && isTwoFingerTap(performance.now() - two.t, two.maxMove, two.count);
          two = null;
          if (tapped && !this.gizmoDragging) {
            const st = useEditor.getState();
            if (st.history.past.length) {
              st.undo();
              navigator.vibrate?.(8);
              st.toast('Undo (two-finger tap)', 'info', 1200);
            }
          }
        }
        return; // no tap-to-select after a multi-finger touch
      }
      if (p.button === 2 && !p.moved && e.type === 'pointerup' && !this.stroke) {
        // right click without a drag (right-drag looks around) = context menu
        void this.openContextMenu(e.clientX, e.clientY);
        return;
      }
      if (this.stroke) {
        if (e.type === 'pointercancel') this.cancelStroke();
        else this.endStroke();
        return;
      }
      if (brushActive() && p.button === 0) return; // no picking while a brush is armed
      if (!p.moved && p.button === 0 && performance.now() - p.t < 500 && !this.gizmoDragging && useEditor.getState().aimPick) {
        const rect = c.getBoundingClientRect();
        void this.pickAimTarget(e.clientX - rect.left, e.clientY - rect.top);
        return;
      }
      if (!p.moved && p.button === 0 && performance.now() - p.t < 500 && !this.gizmoDragging && useEditor.getState().viewMode === 'camera' && useEditor.getState().meter.picking) {
        // spot meter: the tap position inside the camera gate
        const rect = c.getBoundingClientRect();
        const g = this.meterGate ?? { x: 0, y: 0, w: 1, h: 1 };
        const u = ((e.clientX - rect.left) / rect.width - g.x) / g.w;
        const v = ((e.clientY - rect.top) / rect.height - g.y) / g.h;
        if (u >= 0 && u <= 1 && v >= 0 && v <= 1) useEditor.getState().setMeter({ spot: [u, v], picking: false, mode: 'spot' });
        return;
      }
      if (!p.moved && p.button === 0 && performance.now() - p.t < 500 && !this.gizmoDragging && useEditor.getState().viewMode === 'camera') {
        this.touchFocus(e.clientX, e.clientY); // tap in camera view = touch focus
        return;
      }
      if (!p.moved && p.button === 0 && performance.now() - p.t < 500 && !this.gizmoDragging) {
        const rect = c.getBoundingClientRect();
        const now = performance.now();
        const dbl = isDoubleTap(lastTap, now, e.clientX, e.clientY);
        lastTap = dbl ? null : { t: now, x: e.clientX, y: e.clientY };
        const picked = this.pick(e.clientX - rect.left, e.clientY - rect.top, e.shiftKey ? 'add' : e.ctrlKey || e.metaKey ? 'toggle' : 'set');
        // double tap / double click on an object: the UI frames it and opens its inspector
        if (dbl) void picked.then((id) => id && window.dispatchEvent(new CustomEvent('vcs:double-tap', { detail: { id } })));
      }
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const s = useEditor.getState();
      if (s.viewMode === 'camera') {
        if (!s.nav.pilotCamera) {
          // wheel in camera view = zoom (focal length) within the lens's range; primes don't zoom
          const id = s.scene().activeCameraId;
          if (id) this.zoomCamera(id, e.deltaY > 0 ? -5 : 5);
          return;
        }
      }
      const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
      this.nav.dolly(-delta * 0.01); // wheel up (negative deltaY) = in
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTyping(e) || ((e.ctrlKey || e.metaKey || e.altKey) && !/^(Control|Meta|Alt|Shift)/.test(e.code))) return;
      this.nav.keyDown(e.code);
    };
    const onKeyUp = (e: KeyboardEvent) => this.nav.keyUp(e.code);
    const onBlur = () => this.nav.clearKeys();
    const onContext = (e: Event) => e.preventDefault();
    const onLeave = () => {
      if (!this.stroke) this.brushHit = null;
    };
    // any input wakes on-demand rendering (gizmo hover, touch, keys) before the frame is judged idle
    const wake = () => this.wake();
    const wakeEvents = ['pointerdown', 'pointermove', 'pointerup', 'wheel', 'touchstart', 'touchmove'] as const;
    for (const ev of wakeEvents) c.addEventListener(ev, wake, { capture: true, passive: true });
    window.addEventListener('keydown', wake, { capture: true });
    window.addEventListener('keyup', wake, { capture: true });
    this.disposers.push(() => {
      for (const ev of wakeEvents) c.removeEventListener(ev, wake, { capture: true });
      window.removeEventListener('keydown', wake, { capture: true });
      window.removeEventListener('keyup', wake, { capture: true });
    });
    c.addEventListener('pointerleave', onLeave);
    c.addEventListener('pointerdown', onDown);
    c.addEventListener('pointermove', onMove);
    c.addEventListener('pointerup', onUp);
    c.addEventListener('pointercancel', onUp);
    c.addEventListener('wheel', onWheel, { passive: false });
    c.addEventListener('contextmenu', onContext);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    this.disposers.push(() => {
      c.removeEventListener('pointerleave', onLeave);
      c.removeEventListener('pointerdown', onDown);
      c.removeEventListener('pointermove', onMove);
      c.removeEventListener('pointerup', onUp);
      c.removeEventListener('pointercancel', onUp);
      c.removeEventListener('wheel', onWheel);
      c.removeEventListener('contextmenu', onContext);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    });
  }

  // ─────────────────────────── light aim ───────────────────────────
  /** World point a light aims at: its target object's focus point or its picked point. */
  aimPointOf(d: LightData, selfId?: string): Vec3 | null {
    if (d.aimTargetId && d.aimTargetId !== selfId) {
      const v = this.views.get(d.aimTargetId);
      if (v) return v.focusPoint().clone();
    }
    if (d.aimPoint) return new Vec3(d.aimPoint[0], d.aimPoint[1], d.aimPoint[2]);
    return null;
  }

  /** Rotation (in the light's own transform space) that points it at `p`, keeping its roll. */
  private aimRotation(v: ObjectView, p: Vec3): [number, number, number] | null {
    const world = aimWorldRotation(v.root.getPosition(), p, v.root.getRotation());
    if (!world) return null;
    const q = v.obj.parentId && v.root.parent ? v.root.parent.getRotation().clone().invert().mul(world) : world;
    const e = q.getEulerAngles();
    const t = tidyEuler([e.x, e.y, e.z]);
    return [round(t[0], 2), round(t[1], 2), round(t[2], 2)];
  }

  /** Whether a light has a beam to aim (omni bulbs / lanterns / practicals don't). */
  static canAim(d: LightData) {
    const model = getFixture(d.fixtureId).model;
    return !(d.type === 'point' && (model === 'bulb' || model === 'lantern' || model === 'practical'));
  }

  /**
   * Points a light at an object (a reference — the target is never its parent) or a world point,
   * optionally keeping it aimed. One undo step.
   */
  aimLight(id: string, target: { id?: string | null; point?: Vec3T | null }, follow?: boolean) {
    const v = this.views.get(id);
    const s = useEditor.getState();
    const o = s.scene().objects[id];
    if (!(v instanceof LightView) || o?.kind !== 'light') return false;
    const d: LightData = { ...o.data, aimTargetId: target.id ?? null, aimPoint: target.id ? null : (target.point ?? null), aimFollow: follow ?? o.data.aimFollow ?? !!target.id };
    const p = this.aimPointOf(d, id);
    if (v.hasHead && o.data.head) {
      // moving head: the yoke aims (the base stays where it is rigged); following = the Follow program
      const a = p ? this.headAimAt(v, p) : null;
      s.mutateScene((sc) => {
        const ob = sc.objects[id];
        if (ob?.kind !== 'light' || !ob.data.head) return;
        ob.data.aimTargetId = d.aimTargetId;
        ob.data.aimPoint = d.aimPoint;
        ob.data.aimFollow = d.aimFollow;
        const h = { ...ob.data.head };
        if (a) {
          h.pan = round(a.pan, 1);
          h.tilt = round(a.tilt, 1);
        }
        if (d.aimFollow && (d.aimTargetId || d.aimPoint)) {
          h.program = 'follow';
          h.targetId = d.aimTargetId;
        } else if (h.program === 'follow') h.program = 'static';
        ob.data.head = h;
      });
      return !!a;
    }
    const rot = p ? this.aimRotation(v, p) : null;
    s.mutateScene((sc) => {
      const ob = sc.objects[id];
      if (ob?.kind !== 'light') return;
      ob.data.aimTargetId = d.aimTargetId;
      ob.data.aimPoint = d.aimPoint;
      ob.data.aimFollow = d.aimFollow;
      if (rot) ob.transform = { ...ob.transform, rotation: rot };
    });
    return !!rot;
  }

  private aimCommitT = 0;
  /** Keeps lights with "follow" pointed at their targets; saves the new aim now and then. */
  /**
   * LED / RGB lights: shares the quality profile's LED light budget out among strips (at least
   * one real light each, the rest proportionally) and advances animated effects. `t` is the
   * timeline time while playing or rendering (deterministic), the wall clock otherwise so
   * effects stay live in the editor.
   */
  private updateLeds(t: number) {
    const leds: LightView[] = [];
    let wanted = 0;
    let music: number | null = null;
    const vexp = this.view.autoExposure.enabled ? this.view.autoExposure.exposure : this.view.exposure.scale;
    for (const v of this.views.values()) {
      if (!(v instanceof LightView)) continue;
      v.setDisplayExposure(vexp);
      if (v.data.led) {
        leds.push(v);
        wanted += v.lightsWanted;
      }
      if (v.data.fx && v.data.fx.mode !== 'static') {
        if (v.data.fx.mode === 'music' && music === null) music = AudioManager.musicLevel(this.time);
        v.tickFx(t, music ?? 0);
      }
    }
    const budget = Math.max(1, this.renderQ.ledLights ?? 24);
    const extra = Math.max(0, budget - leds.length);
    const over = wanted > budget;
    for (const v of leds) {
      const want = v.lightsWanted;
      v.setLightBudget(over ? 1 + Math.floor(((want - 1) * extra) / Math.max(1, wanted - leds.length)) : want);
    }
  }

  /** Real light components of LED lights in use / asked for, for the inspector and stats. */
  ledLightUse(): { used: number; wanted: number; budget: number } {
    let used = 0;
    let wanted = 0;
    for (const v of this.views.values()) if (v instanceof LightView && v.data.led) {
      used += v.lightCount;
      wanted += v.lightsWanted;
    }
    return { used, wanted, budget: this.renderQ.ledLights ?? 24 };
  }

  /** Pan / tilt pointing a moving head's beam at a world point (nearest to its current pan). */
  private headAimAt(v: LightView, p: Vec3): { pan: number; tilt: number } | null {
    const spec = v.headSpec;
    if (!spec) return null;
    const pos = v.root.getPosition();
    return aimAngles(targetInBase([pos.x, pos.y, pos.z], v.root.getRotation(), spec.pivot, [p.x, p.y, p.z]), spec, v.pan);
  }

  /**
   * Moving heads: poses every yoke from its program at time `t` (the timeline time while playing
   * or rendering, so playback and renders repeat exactly; the wall clock in the editor), keeps
   * Follow heads on their targets, applies the environment's stage haze and fits the beams.
   */
  private updateHeads(t: number, scene: SceneDoc) {
    const haze = scene.environment.stageHaze ?? 0;
    for (const v of this.views.values()) {
      if (!(v instanceof LightView)) continue;
      v.setHaze(haze);
      const h = v.data.head;
      const spec = v.headSpec;
      if (v.hasHead && h && spec) {
        let follow: { pan: number; tilt: number } | null = null;
        if (h.program === 'follow') {
          const tid = h.targetId ?? v.data.aimTargetId ?? null;
          const tv = tid && tid !== v.obj.id ? this.views.get(tid) : null;
          const p = tv && tv.root.enabled ? tv.focusPoint() : v.data.aimPoint ? new Vec3(v.data.aimPoint[0], v.data.aimPoint[1], v.data.aimPoint[2]) : null;
          follow = p ? this.headAimAt(v, p) : null;
        }
        v.headDriven = true;
        const a = headAngles(h, t, spec, follow);
        if (Math.abs(a.pan - v.pan) > 1e-3 || Math.abs(a.tilt - v.tilt) > 1e-3) v.poseHead(a.pan, a.tilt);
      }
      if (haze > 0 && v.root.enabled) {
        const p = v.beamFrame.getPosition();
        v.updateBeam(this.groundBelow(p.x, p.y, p.z));
      }
    }
  }

  private updateAim(dt: number) {
    this.aimCommitT += dt;
    const pending: Array<[string, [number, number, number]]> = [];
    for (const v of this.views.values()) {
      if (!(v instanceof LightView) || v.hasHead) continue;
      const d = v.obj.data as LightData;
      if (!d.aimFollow) continue;
      const p = this.aimPointOf(d, v.obj.id);
      if (!p) continue;
      const rot = this.aimRotation(v, p);
      if (!rot) continue;
      if (v.obj.parentId) v.root.setLocalEulerAngles(rot[0], rot[1], rot[2]);
      else v.root.setEulerAngles(rot[0], rot[1], rot[2]);
      const cur = v.obj.transform.rotation;
      const diff = Math.abs(rot[0] - cur[0]) + Math.abs(((rot[1] - cur[1] + 540) % 360) - 180) + Math.abs(rot[2] - cur[2]);
      if (diff > 0.3) pending.push([v.obj.id, rot]);
    }
    if (pending.length && this.aimCommitT > 0.4 && !this.gizmoDragging) {
      this.aimCommitT = 0;
      useEditor.getState().mutateScene((sc) => {
        for (const [id, rot] of pending) {
          const ob = sc.objects[id];
          if (ob) ob.transform = { ...ob.transform, rotation: rot };
        }
      }, { record: false });
    }
  }

  /** "Aim at object": the tapped object, or the tapped surface point. */
  private async pickAimTarget(x: number, y: number) {
    const s = useEditor.getState();
    const lightId = s.aimPick;
    useEditor.setState({ aimPick: null });
    if (!lightId) return;
    const dpr = this.app.graphicsDevice.width / Math.max(1, this.canvas.clientWidth);
    const w = Math.max(1, Math.floor(this.app.graphicsDevice.width / 2));
    const h = Math.max(1, Math.floor(this.app.graphicsDevice.height / 2));
    this.picker.resize(w, h);
    this.picker.prepare(this.view.camera, this.app.scene, [this.app.scene.layers.getLayerByName('World')!]);
    const hits = await this.picker.getSelectionAsync(Math.floor((x * dpr) / 2) - 1, Math.floor((y * dpr) / 2) - 1, 3, 3);
    let id: string | null = null;
    for (const hit of hits) {
      const node = (hit as { node?: Entity }).node ?? null;
      const oid = objectIdOf(node);
      if (oid && oid !== lightId) {
        id = oid;
        break;
      }
    }
    const name = (oid: string) => s.scene().objects[oid]?.name ?? 'object';
    if (id) {
      this.aimLight(lightId, { id }, true);
      s.toast(`Aimed at ${name(id)} (follows it)`, 'success', 1800);
      return;
    }
    // a surface of the location: floor, wall, terrain
    const cam = this.view.camera;
    const from = cam.screenToWorld(x, y, cam.nearClip);
    const dir = cam.screenToWorld(x, y, 200).sub(from).normalize();
    const g = this.env.snapGrid?.raycast(from.x, from.y, from.z, dir.x, dir.y, dir.z, 300);
    let t = g ? g.t : Infinity;
    if (dir.y < -0.001) t = Math.min(t, (this.env.heightAt(from.x, from.z) - from.y) / dir.y);
    if (!Number.isFinite(t) || t <= 0) {
      s.toast('Nothing there to aim at — tap an object or a surface', 'warning', 2500);
      return;
    }
    const pt: Vec3T = [round(from.x + dir.x * t, 3), round(from.y + dir.y * t, 3), round(from.z + dir.z * t, 3)];
    this.aimLight(lightId, { point: pt }, false);
    s.toast('Aimed at the picked point', 'success', 1500);
  }

  /** Live numbers for the inspector: distance, beam diameter and illuminance at the target. */
  aimReadout(id: string): { distance: number; beam: number | null; lux: number } | null {
    const v = this.views.get(id);
    if (!(v instanceof LightView)) return null;
    const d = v.obj.data as LightData;
    const p = this.aimPointOf(d, id);
    if (!p) return null;
    const distance = v.root.getPosition().distance(p);
    const beam = d.type === 'spot' ? 2 * distance * Math.tan(((d.outerCone / 2) * Math.PI) / 180) : null;
    return { distance, beam, lux: v.illuminanceAt(p) };
  }

  // ─────────────────────────── time of day ───────────────────────────
  private todHour: number | null = null;
  private todWriteT = 0;
  /**
   * Runs the clock (Environment → Time of day ▶) or eases to a picked time, moving the sun every
   * frame and saving the time a few times a second (not as undo steps).
   */
  private stepTimeOfDay(s: EditorState, scene: SceneDoc, dt: number) {
    const t = s.tod;
    const sky = scene.environment.sky;
    if ((!t.playing && t.target == null) || this.capturing || this.sunTimeOverride !== null || sky.mode === 'color') {
      this.todHour = null;
      if (t.target != null && !this.capturing) useEditor.setState((st) => void (st.tod.target = null));
      return;
    }
    let h = this.todHour ?? (sky.useTimeOfDay ? sky.timeOfDay : 12);
    let done = false;
    if (t.target != null) {
      h = lerpHour(h, t.target, 1 - Math.exp(-dt * 4));
      const d = wrapHour(t.target - h);
      if (Math.min(d, 24 - d) < 0.004) {
        h = t.target;
        done = true;
      }
    } else h = wrapHour(h + (t.speed * dt) / 60);
    this.todHour = h;
    this.env.sync({ ...scene.environment, sky: { ...sky, useTimeOfDay: true, timeOfDay: h } }, this.renderQuality());
    this.todWriteT += dt;
    if (done || this.todWriteT > 0.125) {
      this.todWriteT = 0;
      const hh = Math.round(h * 1000) / 1000;
      s.mutateScene((sc) => {
        sc.environment.sky.useTimeOfDay = true;
        sc.environment.sky.timeOfDay = hh;
      }, { record: false });
      if (done) {
        this.todHour = null;
        useEditor.setState((st) => void (st.tod.target = null));
      }
    }
  }

  private lightKey = '';
  private lightScene = '';
  private remeterAt = 0;
  private lastRemeter = 0;
  /**
   * Cameras on manual exposure follow the light like an operator re-metering (ND, ISO,
   * compensation) when the sun or sky changes by a quarter stop, so noon isn't blown out after a
   * dusk setup. Off with Environment → Exposure → Cameras follow the light.
   */
  private followLight(s: EditorState, scene: SceneDoc) {
    const key = `${Math.round(Math.log2(this.env.sunLux + 1) * 4)}|${Math.round(Math.log2(this.env.skyLux + 1) * 4)}`;
    const now = performance.now();
    if (scene.id !== this.lightScene || !this.lightKey) {
      // a loaded / switched scene keeps the exposures it was saved with
      this.lightScene = scene.id;
      this.lightKey = key;
      return;
    }
    if (key !== this.lightKey) {
      this.lightKey = key;
      if (viewExposure(scene.environment).camerasFollow && !this.capturing && !s.playback.playing) this.remeterAt = now + (this.todHour !== null ? 0 : 350);
    }
    if (this.remeterAt && now >= this.remeterAt && now - this.lastRemeter > 250) {
      this.remeterAt = 0;
      this.lastRemeter = now;
      const ids = Object.values(scene.objects).filter((o) => o.kind === 'camera' && o.data.settings.exposureMode !== 'auto').map((o) => o.id);
      if (ids.length) this.autoExposeCameras(ids, false);
    }
  }

  // ─────────────────────────── camera pilot on its rig ───────────────────────────
  /** World pose (yaw / pitch / roll from the axes, so any parenting or euler order reads right). */
  private worldPose(e: Entity): RigPose {
    const wp = e.getPosition();
    const f = e.forward;
    const up = e.up;
    const pitch = (Math.asin(Math.max(-1, Math.min(1, f.y))) * 180) / Math.PI;
    const yaw = (Math.atan2(-f.x, -f.z) * 180) / Math.PI;
    const roll = (Math.atan2(-e.right.y, up.y) * 180) / Math.PI;
    return { position: [wp.x, wp.y, wp.z], yaw, pitch, roll };
  }

  /**
   * The pilot's starting pose: what the camera shows right now — its animation at the playhead
   * (Keyframe Edit / Preview) or its stored pose (Manual, or no animation) — re-read every frame
   * while the user isn't moving it, so keys never "lock" the camera and moves start where it is.
   */
  private pilotStart(cv: CameraView) {
    const o = cv.obj;
    if (o.kind !== 'camera') return null;
    const t = o.transform;
    const sync = JSON.stringify([t.position, t.rotation, o.data.rig, o.data.rigState ?? null, o.parentId]);
    const P = this.pilot;
    const anim = this.animApplied.has(o.id);
    const busy = this.pilotDirty || (this.resetAnim?.kind === 'camera' && this.resetAnim.id === o.id);
    if (P && P.id === o.id && P.rig === o.data.rig && (busy || (!anim && P.src === 'stored' && P.sync === sync))) return P;
    const pose: RigPose = anim || o.parentId ? this.worldPose(cv.root) : { position: [...t.position], pitch: t.rotation[0], yaw: t.rotation[1], roll: t.rotation[2] };
    const state = settleArm(o.data.rig, rigState(o.data.rig, o.data.rigState), pose.position[1], this.groundBelow(pose.position[0], pose.position[1], pose.position[2]), pose.yaw);
    this.pilot = { id: o.id, rig: o.data.rig, pose, shown: { ...pose, position: [...pose.position] }, state, sync, src: anim ? 'anim' : 'stored' };
    return this.pilot;
  }

  /** Drives the active camera from navigation input, within what its support (rig) can move. */
  /**
   * Publishes how much height the support has left, and says so once per press when ▲ / ▼ (or
   * E / Q) push against the support's height limit, so a blocked button never looks broken.
   */
  private notePilotHeight(rig: CameraData['rig'], pos: [number, number, number], up: number) {
    const room = heightRoom(rig, pos[1], this.groundBelow(pos[0], pos[1], pos[2]));
    this.pilotHeight = room ? { ...room, rig } : null;
    const dir = up > 0.05 ? 'up' : up < -0.05 ? 'down' : null;
    if (!dir) {
      this.pilotLimitTold = null;
      return;
    }
    if (!room || room[dir] || this.pilotLimitTold === dir) return;
    this.pilotLimitTold = dir;
    const name = RIG_LABELS[rig];
    const msg =
      dir === 'up'
        ? `${name}: highest head height reached (${room.hi} m above the ground; camera at ${room.above.toFixed(2)} m). For higher shots set Support to Jib, Crane or Drone, or stop piloting.`
        : `${name}: lowest head height reached (${room.lo} m above the ground). Set another Support to go lower.`;
    useEditor.getState().toast(msg, 'info', 5000);
  }

  private pilotCamera(cv: CameraView, dt: number) {
    const P = this.pilotStart(cv);
    if (!P) return;
    const raw = this.nav.consume(dt);
    const s = useEditor.getState();
    if (this.resetAnim?.kind === 'camera' && this.resetAnim.id === cv.obj.id) {
      // a reset is easing the camera home; touching the controls stops it where it is
      if (!this.nav.active) return;
      this.resetAnim = null;
      this.pilotDirty = true;
    }
    // moving the camera on a paused preview starts editing at this frame (never a dead control)
    if (this.nav.active && s.camControl.mode === 'preview') s.setCamControl({ mode: 'keyframe' });
    const y = P.pose.position[1];
    const ground = (x: number, z: number) => this.groundBelow(x, y, z);
    const next = stepRig(P.rig, P.pose, P.state, { ...raw, dt }, ground);
    P.pose = next.pose;
    P.state = next.state;
    this.notePilotHeight(P.rig, P.pose.position, raw.up);
    cv.liveRig = P.state;
    // stabilisation: the shown pose eases toward the target (gimbal / steadicam smoother)
    const a = 1 - Math.exp(-dt / Math.max(0.01, RIG_SPECS[P.rig].smooth * (0.4 + s.nav.smoothing)));
    const sh = P.shown;
    for (let i = 0; i < 3; i++) sh.position[i] += (P.pose.position[i] - sh.position[i]) * a;
    sh.yaw = math.lerpAngle(sh.yaw, P.pose.yaw, a);
    sh.pitch += (P.pose.pitch - sh.pitch) * a;
    sh.roll += (P.pose.roll - sh.roll) * a;
    cv.root.setPosition(sh.position[0], sh.position[1], sh.position[2]);
    cv.root.setEulerAngles(sh.pitch, sh.yaw, sh.roll);
    if (raw.zoom) this.zoomCamera(cv.obj.id, raw.zoom);
    const settled =
      Math.abs(sh.position[0] - P.pose.position[0]) + Math.abs(sh.position[1] - P.pose.position[1]) + Math.abs(sh.position[2] - P.pose.position[2]) < 0.002 &&
      Math.abs(((sh.yaw - P.pose.yaw + 540) % 360) - 180) + Math.abs(sh.pitch - P.pose.pitch) + Math.abs(sh.roll - P.pose.roll) < 0.05;
    if (this.nav.active) {
      this.pilotDirty = true;
      this.pilotIdle = 0;
    } else if (this.pilotDirty) {
      this.pilotIdle += dt;
      if (this.pilotIdle > 0.25 && settled) this.commitPilot(cv);
    }
  }

  /**
   * Saves the piloted pose to the camera. With an animation it is held over the keys at this
   * playhead (Keyframe Edit) until Add / Update Keyframe writes it, or keyed right away with
   * Auto key; in Manual mode it is simply the camera's pose.
   */
  private commitPilot(cv: CameraView) {
    const P = this.pilot;
    if (!P) return;
    this.pilotDirty = false;
    cv.root.setPosition(P.pose.position[0], P.pose.position[1], P.pose.position[2]);
    cv.root.setEulerAngles(P.pose.pitch, P.pose.yaw, P.pose.roll);
    const o = cv.obj;
    let position: [number, number, number] = [round(P.pose.position[0]), round(P.pose.position[1]), round(P.pose.position[2])];
    let rotation: [number, number, number] = [round(P.pose.pitch, 2), round(P.pose.yaw, 2), round(P.pose.roll, 2)];
    if (o.parentId) {
      const lp = cv.root.getLocalPosition();
      const lr = cv.root.getLocalEulerAngles();
      position = [round(lp.x), round(lp.y), round(lp.z)];
      rotation = [round(lr.x, 2), round(lr.y, 2), round(lr.z, 2)];
    }
    const st = P.state;
    const rs = { ...st, travel: round(st.travel), truck: round(st.truck), boom: round(st.boom, 2), swing: st.swing == null ? null : round(st.swing, 2), axis: st.axis == null ? null : round(st.axis, 2) };
    const ed = useEditor.getState();
    ed.mutateScene(
      (sc) => {
        const ob = sc.objects[o.id];
        if (!ob || ob.kind !== 'camera') return;
        ob.transform = { position, rotation, scale: [...ob.transform.scale] };
        ob.data.rigState = rs;
      },
      { key: `pilot:${o.id}` }
    );
    cv.liveRig = null;
    P.src = 'stored';
    const after = useEditor.getState().scene().objects[o.id];
    if (after?.kind === 'camera') {
      P.sync = JSON.stringify([after.transform.position, after.transform.rotation, after.data.rig, after.data.rigState ?? null, after.parentId]);
      if (ed.camControl.autoKey && !ed.playback.playing) {
        ed.setKey(o.id, 'transform', Math.round(ed.playback.frame), [...after.transform.position, ...after.transform.rotation, ...after.transform.scale]);
        this.clearHold(o.id);
      }
    }
  }

  /** Commits a camera move still settling (or a reset still easing) right now. */
  flushPilot() {
    const r = this.resetAnim;
    if (r?.kind === 'camera') {
      r.t = r.dur;
      this.stepReset(0);
    }
    if (this.pilotDirty && this.pilot) {
      const v = this.views.get(this.pilot.id);
      if (v instanceof CameraView) this.commitPilot(v);
      else this.pilotDirty = false;
    }
  }

  /** Zooms a camera's lens within its focal range (primes don't zoom). steps > 0 = longer. */
  zoomCamera(id: string, steps: number) {
    const s = useEditor.getState();
    const o = s.scene().objects[id];
    if (o?.kind !== 'camera') return;
    const lens = getLens(o.data.lensId);
    if (lens.focalMinMm === lens.focalMaxMm) return;
    const f = o.data.settings.focalLengthMm;
    const nf = Math.min(lens.focalMaxMm, Math.max(lens.focalMinMm, Math.round(f * Math.pow(1.01, steps) * 10) / 10));
    if (nf === f) return;
    s.updateObject(id, (d) => {
      if (d.kind === 'camera') d.data.settings.focalLengthMm = nf;
    }, `zoom-${id}`);
  }

  /** Returns the piloted (or active) camera's head and support to rest: level, centred on the track. */
  resetActiveCameraRig() {
    const cv = this.activeCameraView();
    if (!cv || cv.obj.kind !== 'camera') return;
    this.flushPilot();
    const P = this.pilotStart(cv);
    if (!P) return;
    const y = P.pose.position[1];
    const r = resetRig(P.rig, P.pose, P.state, (x, z) => this.groundBelow(x, y, z));
    P.pose = r.pose;
    P.state = r.state;
    P.shown = { ...r.pose, position: [...r.pose.position] };
    this.commitPilot(cv);
  }

  /** Current pilot rig state for the UI (null when not piloting). */
  pilotInfo(): { rig: CameraData['rig']; state: RigState } | null {
    return this.pilot ? { rig: this.pilot.rig, state: this.pilot.state } : null;
  }

  // ─────────────────────────── camera reset ───────────────────────────
  /** World home pose of a camera: its saved home, else the pose it had when loaded. */
  private cameraHome(cv: CameraView): { position: [number, number, number]; rotation: [number, number, number] } {
    const d = cv.data;
    const h = d.home ?? cv.initialPose;
    const parent = cv.obj.parentId ? cv.root.parent : null;
    if (!parent) return { position: [...h.position], rotation: [...h.rotation] };
    const e = new Entity();
    parent.addChild(e);
    e.setLocalPosition(h.position[0], h.position[1], h.position[2]);
    e.setLocalEulerAngles(h.rotation[0], h.rotation[1], h.rotation[2]);
    const w = this.worldPose(e);
    e.destroy();
    return { position: w.position, rotation: [w.pitch, w.yaw, w.roll] };
  }

  /**
   * Reset Camera Position: in camera view the active camera eases back to its home pose the way
   * its rig allows (tripod: column + head only; slider / dolly: carriage to the track centre;
   * jib / crane: arm level; free supports: home position), else the editor view returns to its
   * default pose. Speed and other settings are untouched. Duration 0 = instant.
   */
  resetCameraPose(opts: { instant?: boolean; duration?: number } = {}): 'camera' | 'view' {
    const s = useEditor.getState();
    const cc = s.camControl;
    const dur = (opts.instant ?? cc.resetInstant) ? 0 : Math.max(0, opts.duration ?? cc.resetDuration);
    const cv = s.viewMode === 'camera' ? this.activeCameraView() : null;
    if (cv && cv.obj.kind === 'camera') {
      this.flushPilot();
      const P = this.pilotStart(cv)!;
      const y = P.pose.position[1];
      const to = homeRig(P.rig, P.pose, P.state, this.cameraHome(cv), (x, z) => this.groundBelow(x, y, z));
      this.resetAnim = { kind: 'camera', id: cv.obj.id, from: { ...P.pose, position: [...P.pose.position] }, to: to.pose, fromSt: { ...P.state }, toSt: to.state, t: 0, dur };
      this.stepReset(0);
      return 'camera';
    }
    const n = this.nav;
    const h = NavigationController.HOME;
    this.resetAnim = { kind: 'view', from: { p: n.position.clone(), yaw: n.yaw, pitch: n.pitch, roll: n.roll }, to: { p: new Vec3(h.position[0], h.position[1], h.position[2]), yaw: h.yaw, pitch: h.pitch, roll: h.roll }, t: 0, dur };
    this.stepReset(0);
    return 'view';
  }

  /** True while a reset is still easing. */
  get resetting() {
    return !!this.resetAnim;
  }

  private stepReset(dt: number) {
    const r = this.resetAnim;
    if (!r) return;
    if (r.kind === 'view' && this.nav.active && r.t > 0) {
      this.resetAnim = null; // the user took over
      return;
    }
    r.t = Math.min(r.dur, r.t + dt);
    const u = r.dur > 0 ? r.t / r.dur : 1;
    const e = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
    const lerp = (a: number, b: number) => a + (b - a) * e;
    if (r.kind === 'view') {
      const p = new Vec3().lerp(r.from.p, r.to.p, e);
      this.nav.setPose(p, math.lerpAngle(r.from.yaw, r.to.yaw, e), lerp(r.from.pitch, r.to.pitch), lerp(r.from.roll, r.to.roll));
      if (u >= 1) this.resetAnim = null;
      return;
    }
    const cv = this.views.get(r.id);
    const P = this.pilot;
    if (!(cv instanceof CameraView) || !P || P.id !== r.id) {
      this.resetAnim = null;
      return;
    }
    const pose: RigPose = {
      position: [lerp(r.from.position[0], r.to.position[0]), lerp(r.from.position[1], r.to.position[1]), lerp(r.from.position[2], r.to.position[2])],
      yaw: math.lerpAngle(r.from.yaw, r.to.yaw, e),
      pitch: lerp(r.from.pitch, r.to.pitch),
      roll: lerp(r.from.roll, r.to.roll)
    };
    const a = r.fromSt;
    const b = r.toSt;
    const ang = (x: number | null, y: number | null) => (x == null || y == null ? y : math.lerpAngle(x, y, e));
    P.state = { ...b, travel: lerp(a.travel, b.travel), truck: lerp(a.truck, b.truck), boom: lerp(a.boom, b.boom), swing: ang(a.swing, b.swing), axis: u >= 1 ? b.axis : a.axis };
    P.pose = pose;
    P.shown = { ...pose, position: [...pose.position] };
    cv.liveRig = P.state;
    cv.root.setPosition(pose.position[0], pose.position[1], pose.position[2]);
    cv.root.setEulerAngles(pose.pitch, pose.yaw, pose.roll);
    if (u >= 1) {
      this.resetAnim = null;
      P.pose = { ...r.to, position: [...r.to.position] };
      P.shown = { ...r.to, position: [...r.to.position] };
      P.state = { ...b };
      this.commitPilot(cv);
    }
  }

  // ─────────────────────────── animation vs. manual control ───────────────────────────
  /**
   * Whether the animation must leave a property alone this frame: held manual edits (Keyframe
   * Edit), and the active camera in Manual mode. Playback and renders always follow the keys.
   */
  private overrideBlocked(s: EditorState, id: string, prop: TrackProperty): boolean {
    if (s.playback.playing || this.capturing) return false;
    if (this.held.get(id)?.has(prop)) return true;
    return s.camControl.mode === 'manual' && id === s.scene().activeCameraId && CAMERA_PROPS.has(prop);
  }

  /** A manual change to an animated object: hold it over its keys at this playhead. */
  private holdManualEdit(scene: SceneDoc, before: SceneObject, after: SceneObject) {
    const s = useEditor.getState();
    if (s.playback.playing || this.capturing) return;
    const props: TrackProperty[] = [];
    for (const t of scene.timeline.tracks) {
      if (t.targetId !== after.id || t.muted) continue;
      if (t.property === 'transform' && before.transform !== after.transform) props.push('transform');
      if (before.kind === 'camera' && after.kind === 'camera') {
        const a = before.data.settings;
        const b = after.data.settings;
        if (t.property === 'focalLength' && a.focalLengthMm !== b.focalLengthMm) props.push('focalLength');
        if (t.property === 'focusDistance' && a.focusDistanceM !== b.focusDistanceM) props.push('focusDistance');
        if (t.property === 'aperture' && a.aperture !== b.aperture) props.push('aperture');
      }
    }
    if (!props.length) return;
    let h = this.held.get(after.id);
    if (!h) this.held.set(after.id, (h = new Set()));
    for (const p of props) h.add(p);
    this.publishUnkeyed();
  }

  /** Forget held edits of one object (its keys were just written). */
  clearHold(id: string) {
    if (this.held.delete(id)) this.publishUnkeyed();
  }

  private clearHolds() {
    if (!this.held.size) return;
    this.held.clear();
    this.publishUnkeyed();
  }

  private publishUnkeyed() {
    const ids = [...this.held.keys()];
    queueMicrotask(() => {
      const cur = useEditor.getState().unkeyed;
      if (cur.length !== ids.length || cur.some((x, i) => x !== ids[i])) useEditor.setState({ unkeyed: ids });
    });
  }

  /**
   * What a camera shows right now, for Add / Update Keyframe: its pose (pending moves committed;
   * the animation at the playhead unless a manual edit is held or Manual mode is on) and its
   * lens values including live autofocus.
   */
  cameraKeyState(id: string): { transform: Transform; focal: number; focus: number; aperture: number } | null {
    const v = this.views.get(id);
    if (!(v instanceof CameraView)) return null;
    this.flushPilot();
    const s = useEditor.getState();
    const o = s.scene().objects[id];
    if (o?.kind !== 'camera') return null;
    let transform: Transform = o.transform;
    const frame = s.playback.playing ? this.playFrame : s.playback.frame;
    const tr = evaluateTimeline(s.scene().timeline, frame).get(id)?.get('transform');
    if (tr && !this.overrideBlocked(s, id, 'transform')) {
      transform = { position: [round(tr[0]), round(tr[1]), round(tr[2])], rotation: [round(tr[3], 2), round(tr[4], 2), round(tr[5], 2)], scale: [tr[6] ?? 1, tr[7] ?? 1, tr[8] ?? 1] };
    }
    const d = this.animatedCameraData(v);
    return { transform, focal: d.settings.focalLengthMm, focus: round(d.settings.focusDistanceM, 3), aperture: d.settings.aperture };
  }

  // ─────────────────────────── autofocus ───────────────────────────
  /** Lens focus distance driven live (focus pull preview or autofocus), or null. */
  private liveFocus(s: EditorState, v: CameraView): number | null {
    const id = v.obj.id;
    if (this.pullAnim?.id === id) {
      const p = this.pullAnim;
      // t < 0 = the hold before the pull; blended in dioptres like animated focus keys
      const u = p.dur > 0 ? Math.min(1, Math.max(0, p.t) / p.dur) : 1;
      const e = easeFor(p.interp, u, p.ease) ?? u * u * (3 - 2 * u);
      const D = 1 / p.from + (1 / p.to - 1 / p.from) * e;
      return 1 / Math.max(1e-5, D);
    }
    const k = this.keyedFocus(s, v);
    if (k.src === 'keys') return k.ev!.distance;
    if (k.src === 'lens') return null;
    return this.focusServos.get(id)?.distance ?? null;
  }

  /**
   * Animated focus of a camera at the evaluated frame (see camera/FocusAnimation) and which source
   * sets the lens: the keys, the live autofocus or the hand-set distance (focus priority setting,
   * held manual edits, Manual control mode). Target keys are measured from where the camera head
   * and the target are this frame. Cached until the timeline is evaluated again.
   */
  private keyedFocus(s: EditorState, v: CameraView): { ev: FocusEval | null; src: 'keys' | 'af' | 'lens' } {
    const id = v.obj.id;
    const hit = this.focusEvalCache.get(id);
    if (hit) return hit;
    const f = focusSettings(v.data.focus);
    const own = f.mode === 'manual' ? 'lens' : 'af';
    const track = s.scene().timeline.tracks.find((t) => t.targetId === id && t.property === 'focusDistance' && !t.muted && t.keys.length);
    let out: { ev: FocusEval | null; src: 'keys' | 'af' | 'lens' } = { ev: null, src: own };
    if (track) {
      const head = v.head;
      const ev = evaluateFocusTrack(track, this.evalFrame, {
        fps: s.scene().timeline.fps,
        measure: (tid) => {
          const tv = this.views.get(tid);
          if (!tv || !tv.root.enabled || tid === id) return null;
          const c = head.getPosition();
          const fwd = head.forward;
          const p = tv.focusPoint();
          // signed: a target at or behind the lens holds at minimum focus (continuous), only a
          // missing or hidden target falls back to the key's stored distance
          return focalPlaneDistance([c.x, c.y, c.z], [fwd.x, fwd.y, fwd.z], [p.x, p.y, p.z]);
        }
      });
      // the lens cannot focus closer than its minimum focus distance (MOD): a key or a target closer
      // than that holds at the MOD, as on a real lens (no breathing beyond the ring's end stop). The
      // database lists a MOD only where confirmed; otherwise the autofocus floor (0.1 m) applies.
      const mod = getLens(v.data.lensId).minFocusM ?? 0.1;
      if (ev && ev.distance < mod) ev.distance = mod;
      if (ev) {
        // Animated priority: the keys win over the camera control mode too (Manual control moves
        // the camera by hand; focus keys still pull, measured from where it is); a held manual
        // focus edit at this playhead still wins until it is keyed or the playhead moves
        const pr = f.keyPriority ?? 'animated';
        const playing = s.playback.playing || this.capturing;
        const blocked = (!playing && !!this.held.get(id)?.has('focusDistance')) || (pr !== 'animated' && this.overrideBlocked(s, id, 'focusDistance'));
        const src = focusSource({ priority: pr, cameraMode: f.mode, playing, inRange: ev.inRange, blocked });
        out = { ev, src };
      }
    }
    this.focusEvalCache.set(id, out);
    return out;
  }

  /** Animated-focus state of a camera for the UI (null without focus keys). */
  focusAnimState(id: string): { distance: number; source: 'keys' | 'af' | 'lens'; inRange: boolean; transitioning: boolean; targetId: string | null; fallback: boolean } | null {
    const v = this.views.get(id);
    if (!(v instanceof CameraView)) return null;
    const k = this.keyedFocus(useEditor.getState(), v);
    if (!k.ev) return null;
    return { distance: k.ev.distance, source: k.src, inRange: k.ev.inRange, transitioning: k.ev.transitioning, targetId: k.ev.targetId, fallback: k.ev.fallback };
  }

  private focusModes = new Map<string, FocusSettings['mode']>();

  private stepFocus(s: EditorState, dt: number, cv: CameraView | null) {
    if (this.pullAnim) {
      const p = this.pullAnim;
      p.t += dt;
      if (p.t >= p.dur) {
        this.pullAnim = null;
        // a pull is a manual focus move: it ends in MF at the end distance
        s.updateObject(p.id, (o) => {
          if (o.kind !== 'camera') return;
          o.data.settings.focusDistanceM = round(p.to, 3);
          o.data.focus = { ...(o.data.focus ?? {}), mode: 'manual' };
        });
      }
    }
    if (!cv || cv.obj.kind !== 'camera') {
      this.publishFocus(null);
      return;
    }
    const id = cv.obj.id;
    const d = cv.data;
    const f = focusSettings(d.focus);
    const prevMode = this.focusModes.get(id);
    this.focusModes.set(id, f.mode);
    if (f.mode === 'manual' || this.pullAnim?.id === id) {
      this.publishFocus(this.focusUiFor(cv, f, this.pullAnim?.id === id ? 'focusing' : 'idle', this.liveFocus(s, cv) ?? this.animatedCameraData(cv).settings.focusDistanceM));
      return;
    }
    let servo = this.focusServos.get(id);
    const keyed = this.keyedFocus(s, cv);
    const base = () => (keyed.ev && keyed.src !== 'af' ? keyed.ev.distance : d.settings.focusDistanceM);
    if (!servo) {
      servo = new FocusServo(base());
      this.focusServos.set(id, servo);
    }
    if (prevMode !== f.mode) {
      // entering AF from MF starts from where the lens is; AF-S focuses once more
      if (!prevMode || prevMode === 'manual') servo.snap(base());
      servo.trigger();
      this.afTimer = 0;
    }
    if (keyed.src === 'keys') {
      // the keys drive the lens: the servo follows them, so autofocus resumes from the keyed
      // distance when the keyed range ends (the camera's own mode comes back)
      servo.snap(keyed.ev!.distance);
      this.publishFocus(this.focusUiFor(cv, f, 'idle', servo.distance));
      return;
    }
    this.afTimer -= dt;
    if (this.afTimer <= 0) {
      this.afTimer = 1 / 15;
      if ((!f.locked && servo.state !== 'locked') || f.mode !== 'af-s') this.afMeasure = this.measureFocus(cv, f, s);
    }
    const lens = getLens(d.lensId);
    servo.step(this.afMeasure.d, dt, f, { min: lens.minFocusM ?? 0.1, max: 1000 });
    this.publishFocus(this.focusUiFor(cv, f, servo.state, servo.distance));
  }

  /** Optical axes and gate tangents of a camera's head (render pose, shake included). */
  private cameraRays(cv: CameraView) {
    const opt = this.currentOptics && this.activeCameraView() === cv ? this.currentOptics : resolveOptics(this.animatedCameraData(cv), 1000);
    const h = cv.head;
    const c = h.getPosition().clone();
    const fwd = h.forward.clone();
    const right = h.right.clone();
    const up = h.up.clone();
    const tanH = Math.tan(((opt.fov.horizontal * Math.PI) / 180) / 2);
    const tanV = Math.tan(((opt.fov.vertical * Math.PI) / 180) / 2);
    return { c, fwd, right, up, tanH, tanV };
  }

  /** Is `id` the object `top` or one of its descendants? */
  private within(id: string | null, top: string): boolean {
    const objects = useEditor.getState().scene().objects;
    for (let p: string | null = id; p; p = objects[p]?.parentId ?? null) if (p === top) return true;
    return false;
  }

  /** The point tracking follows on a target: the tapped spot on a prop / model, else its focus point. */
  private trackPointOf(tv: ObjectView, f: FocusSettings): Vec3 {
    const character = tv instanceof CharacterView || (tv instanceof ModelView && tv.skinned);
    if (f.trackPoint && !character) return tv.root.getWorldTransform().transformPoint(new Vec3(f.trackPoint[0], f.trackPoint[1], f.trackPoint[2]));
    return tv.focusPoint();
  }

  /**
   * Accept filter for focus rays: a skinned character's bounds are much bigger than its body, so a
   * ray inside them must also pass within a limb (bone segment) to hit it; its distance is then the
   * body's, not the box face's. `out.t` receives the refined distance along the ray.
   */
  private bodyHit(o: Vec3, d: Vec3, cache: Map<string, { segs: Array<[[number, number, number], [number, number, number]]>; r: number }>, out: { t: number | null }) {
    return (h: SceneHit) => {
      out.t = null;
      if (!h.approx || !h.key.startsWith('obj:')) return true;
      const id = h.key.slice(4, h.key.lastIndexOf(':'));
      const v = this.views.get(id);
      if (!(v instanceof ModelView) || !v.skinned) return true;
      let body = cache.get(id);
      if (!body) {
        const segs = v.boneSegments();
        let lo = Infinity;
        let hi = -Infinity;
        for (const [a, b] of segs) (lo = Math.min(lo, a[1], b[1])), (hi = Math.max(hi, a[1], b[1]));
        body = { segs, r: Math.max(0.04, Math.min(0.3, (Number.isFinite(hi - lo) ? hi - lo : 1.7) * 0.075)) };
        cache.set(id, body);
      }
      if (!body.segs.length) return true;
      const t = rayBonesHit([o.x, o.y, o.z], [d.x, d.y, d.z], body.segs, body.r);
      if (t === null) return false;
      out.t = t;
      return true;
    };
  }

  /**
   * One autofocus measurement: the subject distance (focal plane) for the focus area or target.
   * Rays are triangle-accurate (BVH per mesh); skinned characters are hit on their limbs. A target
   * (tracking, the Selected object area, or AF-S with a target) is measured directly and is lost when
   * it leaves the frame, is hidden behind something, or is gone, so focus holds instead of jumping.
   */
  private measureFocus(cv: CameraView, f: FocusSettings, s: EditorState): FocusMeasure {
    const { c, fwd, right, up, tanH, tanV } = this.cameraRays(cv);
    const camId = cv.obj.id;
    const selected = s.selection.find((x) => x !== camId) ?? null;
    const target = f.track && f.targetId ? f.targetId : f.area === 'object' ? f.targetId ?? selected : null;
    const bodies = new Map<string, { segs: Array<[[number, number, number], [number, number, number]]>; r: number }>();
    if (target || (f.area === 'object' && !selected)) {
      const tv = target ? this.views.get(target) : null;
      if (!tv || !tv.root.enabled) return { d: null, subject: target, marker: null, lost: !!target, reason: target ? 'missing' : null, point: null };
      const p = this.trackPointOf(tv, f);
      const d = focalPlaneDistance([c.x, c.y, c.z], [fwd.x, fwd.y, fwd.z], [p.x, p.y, p.z]);
      if (d <= 0.05) return { d: null, subject: target, marker: null, lost: true, reason: 'frame', point: null };
      const rel = p.clone().sub(c);
      const marker: [number, number] = [rel.dot(right) / (d * tanH), rel.dot(up) / (d * tanV)];
      // a target that has left the frame is lost: hold focus instead of chasing it off-screen
      if (Math.abs(marker[0]) > 1.05 || Math.abs(marker[1]) > 1.05) return { d: null, subject: target, marker: null, lost: true, reason: 'frame', point: null };
      // hidden behind a wall or another actor: hold (the hold time bridges a brief pass)
      const dist = rel.length();
      const dir = rel.clone().mulScalar(1 / dist);
      const out = { t: null as number | null };
      const accept = this.bodyHit(c, dir, bodies, out);
      this.focusRay.prepare([camId]);
      const hit = this.focusRay.cast([c.x, c.y, c.z], [dir.x, dir.y, dir.z], dist, { accept: (h) => !h.pending && !this.within(h.objectId, target!) && !(h.key.startsWith('obj:') && this.within(h.key.slice(4, h.key.lastIndexOf(':')), target!)) && accept(h) });
      this.focusRay.release();
      const ht = hit ? out.t ?? hit.t : Infinity;
      if (ht < dist - Math.max(0.15, dist * 0.04)) return { d: null, subject: target, marker, lost: true, reason: 'occluded', point: null };
      return { d, subject: target, marker, lost: false, reason: null, point: [p.x, p.y, p.z] };
    }
    const pts = samplePattern(f.area, f.areaSize, f.point, tanH / tanV);
    this.focusRay.prepare([camId]);
    const points: Array<[number, number, number] | null> = [];
    const parts: Array<string | null> = [];
    // rays that passed a mesh whose triangles are still being prepared (worker build): the true
    // surface on them is no nearer than this bound (focal-plane distance), but may be anywhere past it
    let unsure = Infinity;
    let unsureRays = 0;
    const samples: FocusSample[] = pts.map(([gx, gy]) => {
      const dir = fwd.clone().add(right.clone().mulScalar(gx * tanH)).add(up.clone().mulScalar(gy * tanV)).normalize();
      const out = { t: null as number | null };
      const body = this.bodyHit(c, dir, bodies, out);
      // a pending mesh's box face is not a surface: look past it (and remember it was there)
      const hit = this.focusRay.cast([c.x, c.y, c.z], [dir.x, dir.y, dir.z], 1000, { accept: (h) => !h.pending && body(h) });
      const t = hit ? out.t ?? hit.t : null;
      const cos = dir.dot(fwd);
      if (this.focusRay.pendingT < (t ?? Infinity) - 1e-3) {
        unsure = Math.min(unsure, this.focusRay.pendingT * cos);
        unsureRays++;
      }
      points.push(t === null ? null : [c.x + dir.x * t, c.y + dir.y * t, c.z + dir.z * t]);
      parts.push(hit?.node ?? null);
      return { d: t === null ? Infinity : t * cos, objectId: hit?.objectId ?? null, gx, gy };
    });
    this.focusRay.release();
    const centre: [number, number] = f.area === 'zone' || f.area === 'touch' ? f.point : [0, 0];
    const subj = chooseSubject(samples, f.priority, f.targetId, centre);
    // the choice stands only if no pending surface could change it: the focus target itself, or for
    // "nearest" a subject closer than every pending bound; otherwise hold until the meshes are ready
    const certain = subj && ((f.priority === 'target' && f.targetId && subj.objectId === f.targetId) || (f.priority === 'nearest' && subj.d <= unsure));
    if (unsureRays && !certain) {
      return { d: null, subject: null, marker: null, lost: false, reason: null, point: null, preparing: true };
    }
    const part = subj ? parts[samples.indexOf(subj)] : null;
    return { d: subj ? subj.d : null, subject: subj?.objectId ?? null, marker: subj ? [subj.gx, subj.gy] : null, lost: false, reason: null, point: subj ? points[samples.indexOf(subj)] : null, part };
  }

  private focusUiFor(cv: CameraView, f: FocusSettings, state: FocusUi['state'], distance: number): FocusUi {
    const m = this.afMeasure;
    const auto = f.mode !== 'manual';
    const tracking = trackingActive(f);
    const asp = this.currentOptics ? this.currentOptics.gate.aspect : 1.78;
    // the drawn area is the sampled area (same shape)
    const area: FocusUi['area'] = auto && !tracking && f.area !== 'object' ? focusAreaShape(f.area, f.areaSize, f.point, asp) : null;
    const subj = auto ? m.subject : null;
    const subjObj = subj ? useEditor.getState().scene().objects[subj] ?? null : null;
    // an imported model is one object made of many parts: name the part focused on (Hall › Seat_12)
    const partName = subjObj && subjObj.kind === 'model' && m.part && m.part !== subjObj.name && !/^(root|scene|rootnode|gltf|sketchfab_model|node_?\d*|mesh_?\d*|object_?\d*|primitive_?\d*)$/i.test(m.part) ? m.part : null;
    return {
      cameraId: cv.obj.id,
      mode: f.mode,
      state,
      distance,
      area,
      marker: auto ? m.marker : null,
      subject: subjObj ? (partName ? `${subjObj.name} › ${partName}` : subjObj.name) : null,
      preparing: auto && !!m.preparing,
      locked: auto && (f.locked || (f.mode === 'af-s' && state === 'locked')),
      tracking,
      lost: auto && m.lost,
      lostReason: auto && m.lost ? m.reason : null,
      ...(() => {
        const k = this.keyedFocus(useEditor.getState(), cv);
        if (k.src !== 'keys' || !k.ev) return {};
        const t = k.ev.targetId ? useEditor.getState().scene().objects[k.ev.targetId]?.name ?? null : null;
        return { animated: { target: t, transitioning: k.ev.transitioning, fallback: k.ev.fallback } };
      })()
    };
  }

  private publishFocus(ui: FocusUi | null) {
    const now = performance.now();
    const key = ui ? `${ui.cameraId}|${ui.mode}|${ui.state}|${ui.locked}|${ui.tracking}|${ui.lost}|${ui.preparing}|${ui.subject}|${JSON.stringify(ui.area)}|${JSON.stringify(ui.animated ?? null)}` : 'none';
    if (key === this.focusUiKey && now - this.focusUiAt < 120) return;
    if (key === this.focusUiKey && ui && Math.abs(ui.distance - (useEditor.getState().focusUi?.distance ?? 0)) < 0.005 && (ui.marker?.join() ?? '') === (useEditor.getState().focusUi?.marker?.map((x) => x).join() ?? '')) return;
    this.focusUiKey = key;
    this.focusUiAt = now;
    useEditor.setState({ focusUi: ui });
  }

  /** Background builds of exact ray-cast data for big meshes: jobs and triangles in flight. */
  surfaceDataStatus() {
    return bvhBuildStatus();
  }

  /** Resolves when the big meshes' ray-cast data is built. */
  surfaceDataReady() {
    return bvhIdle();
  }

  /** AF button / re-trigger: AF-S focuses again; other AF modes re-acquire now. */
  triggerAutofocus() {
    const cv = this.activeCameraView();
    if (!cv) return;
    this.focusServos.get(cv.obj.id)?.trigger();
    this.afTimer = 0;
  }

  /** Focus distance an autofocus would read for the active camera right now (one measurement). */
  measureActiveFocus(): number | null {
    const cv = this.activeCameraView();
    if (!cv) return null;
    return this.measureFocus(cv, focusSettings(cv.data.focus), useEditor.getState()).d;
  }

  /** Lens focus distance the active (or given) camera uses right now, AF included. */
  liveFocusDistance(id: string): number | null {
    const v = this.views.get(id);
    return v instanceof CameraView ? this.animatedCameraData(v).settings.focusDistanceM : null;
  }

  /**
   * Tap in camera view (touch focus). With autofocus on, the focus point moves there (AF-C also
   * tracks the object tapped); in MF it is a one-shot "push AF": the lens pulls to what is there
   * and stays manual. Returns false when the tap is outside the frame.
   */
  touchFocus(clientX: number, clientY: number): boolean {
    const s = useEditor.getState();
    const cv = this.activeCameraView();
    const g = this.gateRect;
    if (s.viewMode !== 'camera' || !cv || cv.obj.kind !== 'camera' || !g) return false;
    const rect = this.canvas.getBoundingClientRect();
    const fx = (clientX - rect.left) / Math.max(1, rect.width);
    const fy = (clientY - rect.top) / Math.max(1, rect.height);
    const gx = ((fx - g.x) / g.w) * 2 - 1;
    const gy = -(((fy - g.y) / g.h) * 2 - 1);
    if (Math.abs(gx) > 1 || Math.abs(gy) > 1) return false;
    const f = focusSettings(cv.data.focus);
    const probe = this.measureFocus(cv, { ...f, area: 'touch', point: [gx, gy], track: false }, s);
    const id = cv.obj.id;
    if (f.mode === 'manual') {
      if (probe.d === null) {
        s.toast('Nothing to focus on there', 'warning', 1500);
        return true;
      }
      const lens = getLens(cv.data.lensId);
      const to = Math.max(lens.minFocusM ?? 0.1, Math.max(f.minM, Math.min(f.maxM || Infinity, probe.d)));
      const from = this.animatedCameraData(cv).settings.focusDistanceM;
      this.pullAnim = { id, from, to, dur: Math.min(1.2, 0.25 + Math.abs(1 / from - 1 / to) * 0.15), interp: 'ease-in-out', t: 0 };
      return true;
    }
    // AF-C tracking follows the spot tapped on a prop or model (in its own space, so it moves with
    // it); a character is tracked at its eyes / head, like eye AF
    let trackPoint: [number, number, number] | null = null;
    const tv = probe.subject ? this.views.get(probe.subject) : null;
    if (tv && probe.point && !(tv instanceof CharacterView) && !(tv instanceof ModelView && tv.skinned)) {
      const lp = new Mat4().copy(tv.root.getWorldTransform()).invert().transformPoint(new Vec3(...probe.point));
      trackPoint = [round(lp.x, 4), round(lp.y, 4), round(lp.z, 4)];
    }
    s.updateObject(
      id,
      (o) => {
        if (o.kind !== 'camera') return;
        const tracks = f.mode === 'af-c' && !!probe.subject;
        o.data.focus = { ...(o.data.focus ?? {}), area: 'touch', point: [round(gx, 3), round(gy, 3)], locked: false, track: tracks, targetId: tracks ? probe.subject : (o.data.focus?.targetId ?? null), trackPoint: tracks ? trackPoint : (o.data.focus?.trackPoint ?? null) };
      },
      `focus-touch-${id}`
    );
    this.afMeasure = probe;
    this.triggerAutofocus();
    return true;
  }

  /** Live focus pull on the active camera (preview), ending in MF at `to`. */
  previewFocusPull(id: string, from: number, to: number, seconds: number, interp: Interpolation, ease?: [number, number, number, number], holdS = 0) {
    this.pullAnim = { id, from, to, dur: Math.max(0.05, seconds), interp, t: -Math.max(0, holdS), ease };
  }

  /**
   * Focal-plane distance from a camera to an object at a frame: the camera's (and the object's)
   * animated pose at that frame when they are keyed, else where they are now.
   */
  focusDistanceTo(camId: string, targetId: string, frame?: number): number | null {
    const cv = this.views.get(camId);
    const tv = this.views.get(targetId);
    if (!(cv instanceof CameraView) || !tv) return null;
    const tl = useEditor.getState().scene().timeline;
    const f = frame ?? useEditor.getState().playback.frame;
    const posed = (v: ObjectView) => {
      const tr = tl.tracks.find((t) => t.targetId === v.obj.id && t.property === 'transform' && !t.muted);
      const val = tr ? evaluateTrack(tr, f) : null;
      const e = new Entity();
      (v.root.parent ?? this.app.root).addChild(e);
      if (val) {
        e.setLocalPosition(val[0], val[1], val[2]);
        e.setLocalEulerAngles(val[3], val[4], val[5]);
      } else {
        e.setPosition(v.root.getPosition());
        e.setRotation(v.root.getRotation());
      }
      return e;
    };
    const ce = posed(cv);
    const te = posed(tv);
    // the target's focus point keeps its offset from the object's origin
    const off = tv.focusPoint().clone().sub(tv.root.getPosition());
    const p = te.getPosition().clone().add(off);
    const c = ce.getPosition();
    const fwd = ce.forward;
    const d = focalPlaneDistance([c.x, c.y, c.z], [fwd.x, fwd.y, fwd.z], [p.x, p.y, p.z]);
    ce.destroy();
    te.destroy();
    return d > 0.05 ? d : null;
  }

  // ─────────────────────────── snapping ───────────────────────────
  /** Recent snaps, drawn as contact markers for a moment (visual feedback). */
  private snapMarks: SnapMark[] = [];
  /** Live preview while dragging with surface snap on. */
  private snapPreview: SnapMark | null = null;
  private raycaster = new SurfaceRaycaster(() => this.raycastWorld());
  private live: LiveSnap | null = null;

  private standRay = new SurfaceRaycaster(() => this.raycastWorld());
  private standCache = new Map<string, { key: string; objects: unknown; y: number }>();

  /**
   * Where a light stand's feet go: the location floor, or the top of a table / desk / platform
   * under the light (a lamp snapped onto a desk stands on it). Recomputed only when the light
   * moves or the scene changes.
   */
  private standGround(id: string, x: number, y: number, z: number): number {
    const objects = useEditor.getState().scene().objects;
    const key = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`;
    const c = this.standCache.get(id);
    if (c && c.key === key && c.objects === objects) return c.y;
    const g = this.groundBelow(x, y, z);
    let out = g;
    if (y > g + 0.05) {
      this.standRay.prepare([id]);
      const h = this.standRay.cast([x, y, z], [0, -1, 0], y - g, {
        location: false,
        accept: (h) => h.orient === 'up' && h.source.type === 'object' && h.source.custom !== 'none' && !['light', 'camera', 'character'].includes(h.source.kind ?? '')
      });
      this.standRay.release();
      if (h) out = Math.max(g, h.point[1]);
    }
    this.standCache.set(id, { key, objects, y: out });
    return out;
  }

  /** Height of the location's surface under (x, z) at or below y: floors, stages, terrain. */
  groundBelow(x: number, y: number, z: number): number {
    const g = this.env.heightAt(x, z);
    const h = this.env.snapGrid?.raycast(x, y + 0.01, z, 0, -1, 0, 200);
    if (h && h.ny > 0.5) return Math.max(g > y ? -Infinity : g, y + 0.01 - h.t);
    return g;
  }

  private raycastWorld(): RaycastWorld {
    const objects = useEditor.getState().scene().objects;
    const list: RaycastWorld['objects'] = [];
    for (const v of this.views.values()) {
      let top = v.obj.id;
      while (objects[top]?.parentId && objects[objects[top].parentId!]?.kind === 'group') top = objects[top].parentId!;
      list.push({ id: v.obj.id, root: v.root, obj: v.obj, top });
    }
    return {
      grid: this.env.snapGrid,
      heightAt: this.env.heightAt,
      terrain: this.env.sculptable,
      propRoot: this.env.propRoot,
      objects: list,
      layers: new Set([this.app.scene.layers.getLayerByName('World')!.id, this.bodyLayer.id])
    };
  }

  /**
   * The frame an object snaps in: its world position and heading (yaw) only. Tilt (a light's
   * pitch, a leaning prop) stays inside the object, so standing upright never strips it.
   */
  private snapFrame(root: Entity) {
    const p = root.getPosition();
    const r = root.getRotation();
    const R0: Q = [r.x, r.y, r.z, r.w];
    const F0 = qYaw(yawOf(R0));
    return { pos: [p.x, p.y, p.z] as V3, R0, F0, tilt: qMul(qConj(F0), R0) };
  }

  /** Bounds of an object's real geometry (body meshes, stand included) in its snap frame. */
  private frameBounds(root: Entity, pos: V3, F0: Q): Bounds | null {
    const allowed = new Set([this.app.scene.layers.getLayerByName('World')!.id, this.bodyLayer.id]);
    const inv = qConj(F0);
    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];
    const addPoint = (w: Vec3) => {
      const l = qRotate(inv, [w.x - pos[0], w.y - pos[1], w.z - pos[2]]);
      for (let a = 0; a < 3; a++) {
        if (l[a] < min[a]) min[a] = l[a];
        if (l[a] > max[a]) max[a] = l[a];
      }
    };
    const c = new Vec3();
    const w = new Vec3();
    for (const r of root.findComponents('render') as unknown as Array<{ entity: Entity; enabled: boolean; layers: number[]; meshInstances: readonly MeshInstance[] }>) {
      if (!r.entity.enabled || !r.enabled || !r.layers.some((l) => allowed.has(l))) continue;
      for (const mi of r.meshInstances) {
        const lb = mi.mesh?.aabb;
        if (!lb || mi.skinInstance) {
          const b = mi.aabb;
          for (let k = 0; k < 8; k++) addPoint(c.set(k & 1 ? b.getMax().x : b.getMin().x, k & 2 ? b.getMax().y : b.getMin().y, k & 4 ? b.getMax().z : b.getMin().z));
          continue;
        }
        const W = mi.node.getWorldTransform();
        const lo = lb.getMin();
        const hi = lb.getMax();
        for (let k = 0; k < 8; k++) {
          c.set(k & 1 ? hi.x : lo.x, k & 2 ? hi.y : lo.y, k & 4 ? hi.z : lo.z);
          addPoint(W.transformPoint(c, w));
        }
      }
    }
    if (min[0] === Infinity) {
      // splats and other non-mesh content: their world bounds
      const b = entityBounds(root, new BoundingBox());
      if (!b) return null;
      for (let k = 0; k < 8; k++) addPoint(c.set(k & 1 ? b.getMax().x : b.getMin().x, k & 2 ? b.getMax().y : b.getMin().y, k & 4 ? b.getMax().z : b.getMin().z));
    }
    return { min, max };
  }

  /** Contact settings of an object (Inspector → Snap), with per-kind defaults. */
  private contactInput(o: SceneObject, bounds: Bounds, orient: Orientation): ContactInput {
    const sn = o.snap;
    const contact: ContactKind = sn?.contact ?? (sn?.ref === 'pivot' ? 'pivot' : sn?.ref === 'custom' ? 'custom' : 'auto');
    const custom = sn?.point ? { point: sn.point as V3, axis: (sn.axis ?? [0, -1, 0]) as V3 } : sn?.ref === 'custom' ? { point: [0, -(sn.offset ?? 0), 0] as V3, axis: [0, -1, 0] as V3 } : null;
    const cx = (bounds.min[0] + bounds.max[0]) / 2;
    const cz = (bounds.min[2] + bounds.max[2]) / 2;
    // mounting point: the bracket / yoke on top of a light, the base plate of everything else
    const mount = o.kind === 'light' ? { point: [cx, bounds.max[1], cz] as V3, axis: [0, 1, 0] as V3 } : { point: [cx, bounds.min[1], cz] as V3, axis: [0, -1, 0] as V3 };
    return { orient, bounds, contact, facesMinusZ: o.kind === 'light' || o.kind === 'camera', custom, mount: contact === 'mount' ? mount : null };
  }

  private snapAlign(): AlignMode {
    const st = useEditor.getState().snap;
    if (!st.alignRotation) return 'none';
    return st.alignNormal || st.modes.includes('surface') ? 'normal' : 'auto';
  }

  /** Whether a hit is a surface the current snap modes allow. */
  private snapAccepts(h: SceneHit): boolean {
    if (h.source.custom === 'none') return false;
    return acceptsSurface(useEditor.getState().snap.modes, h.kind, h.source.type === 'object');
  }

  /**
   * Feet / base on an upward surface: the contact face's footprint rests on the highest support
   * a small step above the contact (a rug, a stage lip), so nothing sinks into it. Bigger steps
   * are left to the user (that's a different surface).
   */
  private footprintLift(p: Placement, bounds: Bounds, orient: Orientation): number {
    if (orient !== 'up' || p.align === 'normal' || p.contact.axis[1] > -0.7) return 0;
    const height = bounds.max[1] - bounds.min[1];
    const step = Math.min(0.25, height * 0.5);
    let lift = 0;
    for (const q of contactFootprint(bounds, p.contact, p.position, p.rotation)) {
      const from: V3 = [q[0], q[1] + step, q[2]];
      const h = this.raycaster.cast(from, [0, -1, 0], step + 0.002, { accept: (x) => x.orient === 'up' && this.snapAccepts(x) });
      if (h) lift = Math.max(lift, step - h.t);
    }
    return lift > 0.001 ? lift : 0;
  }

  /** Stand-mounted light whose stand grows / shrinks with its height (it can be shortened to fit). */
  private adjustableStand(o: SceneObject) {
    return o.kind === 'light' && o.data.showFixture && o.data.type !== 'directional' && !o.parentId && getFixture(o.data.fixtureId).stand;
  }

  /**
   * Headroom on an upward surface: how far the object must come down so its top stays under a
   * ceiling / shelf above it. Stand lights shorten their stand (down to 0.6 m); anything else
   * that would poke through returns null (no fit).
   */
  private headroomFit(o: SceneObject, p: Placement, b: Bounds, orient: Orientation): number | null {
    if (orient !== 'up' || p.align === 'normal') return 0;
    const height = b.max[1] - b.min[1];
    const from: V3 = [p.contactWorld[0], p.contactWorld[1] + 0.02, p.contactWorld[2]];
    const h = this.raycaster.cast(from, [0, 1, 0], height + 0.05, { accept: (x) => x.orient === 'down' && x.source.custom !== 'none' });
    if (!h) return 0;
    const top = p.position[1] + b.max[1];
    const over = top - (h.point[1] - 0.02);
    if (over <= 0) return 0;
    if (this.adjustableStand(o) && p.position[1] - over >= p.contactWorld[1] + 0.6) return over;
    return null;
  }

  private beginLiveSnap() {
    const s = useEditor.getState();
    this.live = null;
    this.snapPreview = null;
    if (!s.snap.surface || !this.activeGizmo) return;
    const nodes = this.activeGizmo.nodes as Entity[];
    const ids = nodes.map((n) => objectIdOf(n)).filter((x): x is string => !!x);
    const primaryNode = nodes[0];
    const primaryId = ids[0];
    const o = primaryId ? s.scene().objects[primaryId] : null;
    if (!o || !primaryNode) return;
    const f = this.snapFrame(primaryNode);
    const bounds = this.frameBounds(primaryNode, f.pos, f.F0);
    if (!bounds) return;
    this.raycaster.prepare(ids);
    this.live = {
      obj: o,
      root: primaryNode,
      frame: f,
      bounds,
      others: nodes.slice(1).map((n) => {
        const p = n.getPosition();
        const r = n.getRotation();
        return { root: n, pos: [p.x, p.y, p.z] as V3, rot: [r.x, r.y, r.z, r.w] as Q };
      }),
      stab: new SnapStabilizer(stickiness(s.snap.sensitivity)),
      lastHit: null,
      applied: false
    };
  }

  private liveSnapMove(x: number, y: number) {
    const L = this.live!;
    const s = useEditor.getState();
    const st = s.snap;
    const cam = this.view.camera;
    const a = cam.screenToWorld(x, y, cam.nearClip);
    const b = cam.screenToWorld(x, y, Math.min(cam.farClip, 2000));
    const dir = b.clone().sub(a).normalize();
    const o: V3 = [a.x, a.y, a.z];
    const d: V3 = [dir.x, dir.y, dir.z];
    const raw = this.raycaster.cast(o, d, 1000, { accept: (h) => this.snapAccepts(h) });
    L.stab.margin = stickiness(st.sensitivity);
    const held = L.stab.update(o, d, raw ? { key: raw.key, point: raw.point, normal: raw.normal, t: raw.t, part: raw.part } : null);
    let hit: SceneHit | null = raw;
    if (held && raw && held.key !== raw.key && L.lastHit && L.lastHit.key === held.key) hit = { ...L.lastHit, point: held.point, t: held.t };
    if (hit) L.lastHit = hit;
    const free = L.root.getPosition();
    const freePos: V3 = [free.x, free.y, free.z];
    if (!hit) {
      L.applied = false;
      this.snapPreview = { corners: this.boxCorners(L.bounds, freePos, L.frame.F0), contact: freePos, normal: [0, 1, 0], from: freePos, valid: false, until: Infinity };
      this.setSnapHint({ kind: 'No surface', contact: '', valid: false });
      return;
    }
    // point refinements: vertex > edge > centre > grid (on the surface plane)
    let point = hit.point;
    const radius = 0.06 + 0.24 * st.sensitivity;
    let feature = '';
    for (const m of ['vertex', 'edge', 'center'] as const) {
      if (!st.modes.includes(m)) continue;
      const f = featurePoint(m, point, hit.normal, hit.tri, hit.part, radius);
      if (f) {
        point = f;
        feature = m;
        break;
      }
    }
    if (!feature && st.modes.includes('grid')) point = gridOnSurface(point, hit.normal, st.gridSize);
    const ci = this.contactInput(L.obj, L.bounds, hit.orient);
    const place = solvePlacement({ ...ci, point, normal: hit.normal, rotation: L.frame.F0, align: this.snapAlign(), offset: st.offset });
    const lift = this.footprintLift(place, L.bounds, hit.orient);
    if (lift) {
      place.position[1] += lift;
      place.contactWorld[1] += lift;
    }
    const fit = this.headroomFit(L.obj, place, L.bounds, hit.orient);
    if (fit) place.position[1] -= fit;
    const valid = fit !== null && Math.hypot(place.position[0] - freePos[0], place.position[1] - freePos[1], place.position[2] - freePos[2]) <= st.distance;
    this.snapPreview = { corners: this.boxCorners(L.bounds, place.position, place.rotation), contact: place.contactWorld, normal: hit.normal, from: hit.point, valid, until: Infinity };
    this.setSnapHint({ kind: (fit === null ? 'No headroom on ' : '') + SURFACE_LABELS[hit.kind] + (feature ? ` · ${feature}` : '') + (hit.approx ? ' (bounds)' : ''), contact: CONTACT_LABELS[ci.contact === 'auto' ? (hit.orient === 'up' ? 'bottom' : hit.orient === 'side' ? 'back' : 'top') : ci.contact].split(' (')[0], valid });
    L.applied = valid;
    if (!valid) return; // too far from where the gizmo puts it: leave the free move, show red
    // primary: frame rotation from the solver, tilt kept
    const Rw = qMul(place.rotation, L.frame.tilt);
    L.root.setPosition(place.position[0], place.position[1], place.position[2]);
    L.root.setRotation(new Quat(Rw[0], Rw[1], Rw[2], Rw[3]));
    // the rest of the selection moves rigidly with it
    const D = qMul(place.rotation, qConj(L.frame.F0));
    for (const other of L.others) {
      const off = qRotate(D, v3sub(other.pos, L.frame.pos));
      const p = v3add(place.position, off);
      const r = qMul(D, other.rot);
      other.root.setPosition(p[0], p[1], p[2]);
      other.root.setRotation(new Quat(r[0], r[1], r[2], r[3]));
    }
    const g = this.activeGizmo as unknown as { _updatePosition?: () => void; _updateRotation?: () => void } | null;
    g?._updatePosition?.();
    g?._updateRotation?.();
  }

  private endLiveSnap() {
    const L = this.live;
    this.live = null;
    this.raycaster.release();
    if (L && this.snapPreview?.valid && L.applied) this.snapMarks.push({ ...this.snapPreview, until: performance.now() + 1200 });
    this.snapPreview = null;
    this.setSnapHint(null);
  }

  private setSnapHint(h: EditorState['snapHint']) {
    const cur = useEditor.getState().snapHint;
    if (cur === h || (cur && h && cur.kind === h.kind && cur.contact === h.contact && cur.valid === h.valid)) return;
    useEditor.setState({ snapHint: h });
  }

  private boxCorners(b: Bounds, pos: V3, R: Q): V3[] {
    const out: V3[] = [];
    for (let k = 0; k < 8; k++) out.push(v3add(pos, qRotate(R, [k & 1 ? b.max[0] : b.min[0], k & 2 ? b.max[1] : b.min[1], k & 4 ? b.max[2] : b.min[2]])));
    return out;
  }

  /**
   * Snaps objects from the menu / shortcuts by their real shape, against real triangles.
   * floor (location floor / terrain), surface (the top of whatever is below: floor, table,
   * shelf…), object (the top of another object), ceiling (hung by its top / mount), wall (back
   * against the nearest wall within the snap distance, turned to face out), grid (pivot X/Z).
   * Contact point and alignment follow the object's snap settings (Inspector → Snap).
   */
  snapObjects(ids: string[], mode: SnapMode | 'grid'): number {
    const s = useEditor.getState();
    const st = s.snap;
    const scene = s.scene();
    const entries: Array<[string, Transform]> = [];
    const exclude = new Set(ids);
    let failed = 0;
    this.raycaster.prepare(ids);
    try {
      for (const id of ids) {
        const o = scene.objects[id];
        const v = this.views.get(id);
        if (!o || !v || o.locked) continue;
        // a child of another snapped object moves with its parent
        if (o.parentId && exclude.has(o.parentId)) continue;
        const t = o.transform;
        if (mode === 'grid') {
          const g = st.gridSize;
          entries.push([id, { ...t, position: [round(Math.round(t.position[0] / g) * g), t.position[1], round(Math.round(t.position[2] / g) * g)] }]);
          continue;
        }
        const f = this.snapFrame(v.root);
        const bounds = this.frameBounds(v.root, f.pos, f.F0);
        if (!bounds) continue;
        const target = this.menuTarget(mode, f.pos, f.F0, bounds, Math.max(8, st.distance));
        if (!target) {
          failed++;
          continue;
        }
        const ci = this.contactInput(o, bounds, target.orient);
        const place = solvePlacement({ ...ci, point: target.point, normal: target.normal, rotation: f.F0, align: this.snapAlign(), offset: st.offset });
        const lift = mode === 'ceiling' || mode === 'wall' ? 0 : this.footprintLift(place, bounds, 'up');
        if (lift) {
          place.position[1] += lift;
          place.contactWorld[1] += lift;
        }
        const fit = mode === 'ceiling' || mode === 'wall' ? 0 : this.headroomFit(o, place, bounds, 'up');
        if (fit) place.position[1] -= fit;
        const Rw = qMul(place.rotation, f.tilt);
        // into the parent's space
        const parent = o.parentId ? this.views.get(o.parentId)?.root : null;
        const world = new Vec3(...place.position);
        const local = world.clone();
        const q = new Quat(Rw[0], Rw[1], Rw[2], Rw[3]);
        if (parent) {
          parent.getWorldTransform().clone().invert().transformPoint(world, local);
          q.copy(parent.getRotation().clone().invert().mul(q));
        }
        const e = q.getEulerAngles();
        entries.push([id, { position: [round(local.x), round(local.y, 4), round(local.z)], rotation: [round(e.x, 2), round(e.y, 2), round(e.z, 2)], scale: t.scale }]);
        this.snapMarks.push({ corners: this.boxCorners(bounds, place.position, place.rotation), contact: place.contactWorld, normal: target.normal, from: f.pos, valid: true, until: performance.now() + 1600 });
      }
    } finally {
      this.raycaster.release();
    }
    if (entries.length) {
      s.setTransforms(entries);
      // keep animation in step: objects with a transform track get a key here
      const sc = useEditor.getState().scene();
      for (const [id, tr] of entries)
        if (sc.timeline.tracks.some((k) => k.targetId === id && k.property === 'transform')) useEditor.getState().setKey(id, 'transform', Math.round(useEditor.getState().playback.frame), [...tr.position, ...tr.rotation, ...tr.scale]);
    }
    if (failed)
      s.toast(
        mode === 'ceiling' ? 'No ceiling above the selection.' : mode === 'wall' ? `No wall within ${Math.max(8, st.distance)} m of the selection.` : mode === 'object' ? 'No object below the selection.' : 'Nothing to snap to below the selection.',
        'warning'
      );
    return entries.length;
  }

  /** The surface point a menu snap puts an object on (rays from its own footprint / centre). */
  private menuTarget(mode: SnapMode, pos: V3, F0: Q, b: Bounds, reach: number): { point: V3; normal: V3; orient: Orientation } | null {
    const world = (l: V3) => v3add(pos, qRotate(F0, l));
    const cy = (b.min[1] + b.max[1]) / 2;
    const centre = world([(b.min[0] + b.max[0]) / 2, cy, (b.min[2] + b.max[2]) / 2]);
    if (mode === 'wall') {
      let best: SceneHit | null = null;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const h = this.raycaster.cast(centre, [Math.sin(a), 0, Math.cos(a)], Math.max(0.5, reach), { accept: (x) => x.orient === 'side' && x.source.custom !== 'none' && (x.kind === 'wall' || x.source.type !== 'object') });
        if (h && (!best || h.t < best.t)) best = h;
      }
      if (!best) return null;
      const nl = Math.hypot(best.normal[0], best.normal[2]) || 1;
      const n: V3 = [best.normal[0] / nl, 0, best.normal[2] / nl];
      // the object keeps its place along the wall: the centre projected onto the wall plane
      const dist = (centre[0] - best.point[0]) * n[0] + (centre[2] - best.point[2]) * n[2];
      return { point: [centre[0] - n[0] * dist, centre[1], centre[2] - n[2] * dist], normal: n, orient: 'side' };
    }
    const up = mode === 'ceiling';
    const accept = (h: SceneHit) => {
      if (h.source.custom === 'none' || h.orient !== (up ? 'down' : 'up')) return false;
      if (mode === 'floor') return h.source.type !== 'object' || h.kind === 'floor';
      if (mode === 'object') return h.source.type === 'object';
      return true;
    };
    let found: { y: number; n: V3 } | null = null;
    for (const sx of [0.08, 0.5, 0.92])
      for (const sz of [0.08, 0.5, 0.92]) {
        const p = world([b.min[0] + (b.max[0] - b.min[0]) * sx, cy, b.min[2] + (b.max[2] - b.min[2]) * sz]);
        const h = this.raycaster.cast(p, [0, up ? 1 : -1, 0], up ? 60 : 300, { accept, location: mode !== 'object' });
        if (!h) continue;
        const y = h.point[1];
        if (!found || (up ? y < found.y : y > found.y)) found = { y, n: h.normal };
      }
    if (!found) return null;
    const c = world([(b.min[0] + b.max[0]) / 2, up ? b.max[1] : b.min[1], (b.min[2] + b.max[2]) / 2]);
    return { point: [c[0], found.y, c[2]], normal: this.snapAlign() === 'normal' ? found.n : [0, up ? -1 : 1, 0], orient: up ? 'down' : 'up' };
  }

  // ─────────────────────────── character drive ───────────────────────────
  private updateDrive(s: EditorState, dt: number) {
    const want = this.capturing ? null : s.drive;
    // start / stop
    if (this.drive && (!want || want.id !== this.drive.id)) this.endDrive();
    if (!this.drive && want) {
      const o = s.scene().objects[want.id];
      if (o?.kind !== 'character' || !(this.views.get(want.id) instanceof CharacterView)) {
        useEditor.setState({ drive: null });
        return;
      }
      const v = this.views.get(want.id)!;
      const p = v.root.getLocalPosition();
      this.drive = { id: want.id, st: newCharacterState(p.x, p.y, p.z, v.root.getLocalEulerAngles().y), recording: false, keys: [], gaitKeys: [], lastFrame: -1 };
      this.nav.captureMove = true;
    }
    const d = this.drive;
    if (!d || !want) return;
    // recording follows the timeline: it starts the playback and ends when playback stops
    if (want.recording && !d.recording) {
      d.recording = true;
      d.keys = [];
      d.gaitKeys = [];
      d.lastFrame = -1;
      d.st.dist = 0;
      if (!s.playback.playing) {
        this.playFrame = s.playback.frame;
        s.setPlaying(true);
      }
    } else if (d.recording && (!want.recording || !s.playback.playing || Math.round(this.playFrame) < d.lastFrame)) {
      // stopped by the user, by the end of the timeline, or by a loop wrapping around
      this.commitDriveRecording();
      if (s.playback.playing) s.setPlaying(false);
      if (want.recording) useEditor.setState((st) => void (st.drive = st.drive ? { ...st.drive, recording: false } : null));
    }
    const v = this.views.get(d.id);
    const o = s.scene().objects[d.id];
    if (!(v instanceof CharacterView) || o?.kind !== 'character') {
      useEditor.setState({ drive: null });
      return;
    }
    // move relative to the view: the editor camera, or the active camera in camera view
    let fx: number;
    let fz: number;
    const cam = s.viewMode === 'camera' ? this.activeCameraView() : null;
    if (cam) {
      const f = cam.head.forward;
      fx = f.x;
      fz = f.z;
    } else {
      const f = this.nav.forward();
      fx = f.x;
      fz = f.z;
    }
    const fl = Math.hypot(fx, fz) || 1;
    fx /= fl;
    fz /= fl;
    const it = this.nav.intent;
    const intent = { dx: fx * it.f - fz * it.r, dz: fz * it.f + fx * it.r, run: it.fast, slow: it.slow };
    const boxes: CtrlBox[] = [...this.nav.colliders];
    for (const ov of this.views.values()) {
      if (ov === v || !(ov instanceof CharacterView) || !ov.root.enabled) continue;
      const b = entityBounds(ov.root, tmpBox);
      if (b) boxes.push({ min: [b.getMin().x, b.getMin().y, b.getMin().z], max: [b.getMax().x, b.getMax().y, b.getMax().z] });
    }
    const prev = d.st;
    d.st = stepCharacter(prev, intent, Math.min(dt, 0.05), this.env.heightAt, boxes, o.data.heightM);
    if (!cam) {
      // chase camera: the editor view travels with the character
      const delta = new Vec3(d.st.x - prev.x, d.st.y - prev.y, d.st.z - prev.z);
      this.nav.position.add(delta);
      this.nav.pivot.add(delta);
    }
    v.root.setLocalPosition(d.st.x, d.st.y, d.st.z);
    v.root.setLocalEulerAngles(0, d.st.yaw, 0);
    v.gait = [d.st.speed, d.st.dist];
    if (d.recording && s.playback.playing) {
      const frame = Math.round(this.playFrame);
      if (frame !== d.lastFrame) {
        d.lastFrame = frame;
        const r4 = (x: number) => Math.round(x * 10000) / 10000;
        const sc = o.transform.scale;
        d.keys.push({ frame, value: [r4(d.st.x), r4(d.st.y), r4(d.st.z), 0, r4(d.st.yaw), 0, sc[0], sc[1], sc[2]], interp: 'linear' });
        d.gaitKeys.push({ frame, value: [r4(d.st.speed), r4(d.st.dist)], interp: 'linear' });
      }
    }
  }

  private commitDriveRecording() {
    const d = this.drive;
    if (!d) return;
    d.recording = false;
    // playback wraps on loop: keep the frames in recording order up to the first wrap
    let n = 1;
    while (n < d.keys.length && d.keys[n].frame > d.keys[n - 1].frame) n++;
    const keys = d.keys.slice(0, n);
    const gait = d.gaitKeys.slice(0, n);
    if (keys.length < 2) return;
    const a = keys[0].frame;
    const b = keys[keys.length - 1].frame;
    const id = d.id;
    useEditor.getState().mutateScene((sc) => {
      for (const [prop, ks] of [['transform', thinKeys(unwrapYaw(keys))], ['gait', thinKeys(gait)]] as const) {
        let track = sc.timeline.tracks.find((t) => t.targetId === id && t.property === prop);
        if (!track) {
          track = { id: `trk_${Math.random().toString(36).slice(2, 10)}`, targetId: id, property: prop, keys: [], muted: false };
          sc.timeline.tracks.push(track);
        }
        track.keys = [...track.keys.filter((k) => k.frame < a || k.frame > b), ...ks].sort((x, y) => x.frame - y.frame);
      }
    });
    useEditor.getState().toast(`Recorded ${((b - a) / useEditor.getState().scene().timeline.fps).toFixed(1)} s of character drive (frames ${a}–${b}).`, 'success');
  }

  private endDrive() {
    const d = this.drive;
    if (!d) return;
    if (d.recording) this.commitDriveRecording();
    this.drive = null;
    this.nav.captureMove = false;
    this.nav.intent = { f: 0, r: 0, fast: false, slow: false };
    const s = useEditor.getState();
    const o = s.scene().objects[d.id];
    const v = this.views.get(d.id);
    if (v instanceof CharacterView) v.gait = null;
    // without animation the character stays where it was driven to
    if (o && !s.scene().timeline.tracks.some((t) => t.targetId === d.id && t.property === 'transform')) {
      s.setTransform(d.id, { position: [round(d.st.x), round(d.st.y, 3), round(d.st.z)], rotation: [0, round(d.st.yaw, 2), 0], scale: o.transform.scale });
    }
  }

  // ─────────────────────────── terrain brush ───────────────────────────
  /** Ground hit under a canvas CSS-pixel position, marching the view ray against the terrain. */
  private terrainRay(x: number, y: number): Vec3 | null {
    const rect = this.canvas.getBoundingClientRect();
    const { from, dir } = this.view.screenRay(x / rect.width, y / rect.height, rect.width, rect.height);
    const h = this.env.heightAt;
    const above = (t: number) => from.y + dir.y * t - h(from.x + dir.x * t, from.z + dir.z * t);
    if (above(0) < 0) return null;
    let t0 = 0;
    let step = 0.25;
    for (let t = step; t < 600; t += step) {
      if (above(t) <= 0) {
        let a = t0;
        let b = t;
        for (let i = 0; i < 24; i++) {
          const m = (a + b) / 2;
          if (above(m) > 0) a = m;
          else b = m;
        }
        const px = from.x + dir.x * b;
        const pz = from.z + dir.z * b;
        return new Vec3(px, h(px, pz), pz);
      }
      t0 = t;
      step = Math.min(2, step * 1.05);
    }
    return null;
  }

  private beginStroke(cx: number, cy: number) {
    const s = useEditor.getState();
    const b = s.terrainBrush!;
    const env = s.scene().environment;
    const rect = this.canvas.getBoundingClientRect();
    const hit = this.terrainRay(cx - rect.left, cy - rect.top);
    this.brushHit = hit;
    if (!hit) return;
    const sculpt = b.mode !== 'plant' && b.mode !== 'erase';
    if (sculpt && !this.env.sculptable) {
      s.toast('This location has no sculptable terrain. Choose "Open Terrain (sculptable)" or another landscape.', 'warning');
      return;
    }
    this.stroke = {
      grid: sculpt ? decodeGrid(env.terrainEdit) ?? emptyGrid() : null,
      veg: sculpt ? null : [...(env.vegetation ?? [])],
      target: hit.y,
      last: null,
      dirty: false,
      lastPreview: 0
    };
    this.dab(hit);
  }

  private continueStroke() {
    const st = this.stroke;
    const b = useEditor.getState().terrainBrush;
    if (!st || !b || !this.brushHit) return;
    const spacing = b.radius * (st.grid ? 0.25 : 0.6);
    if (st.last && Math.hypot(this.brushHit.x - st.last.x, this.brushHit.z - st.last.z) < spacing) return;
    this.dab(this.brushHit);
  }

  private dab(p: Vec3) {
    const st = this.stroke!;
    const b = useEditor.getState().terrainBrush!;
    if (st.grid) applyBrush(st.grid, b.mode as 'raise', p.x, p.z, b.radius, b.strength, this.env.baseHeightAt, st.target);
    else if (b.mode === 'plant') st.veg = paintVegetation(st.veg!, b.plant, p.x, p.z, b.radius, b.density);
    else st.veg = eraseVegetation(st.veg!, p.x, p.z, b.radius);
    st.last = p.clone();
    st.dirty = true;
    // live preview, throttled: rebuilding the location costs a few milliseconds to tens of them
    const now = performance.now();
    if (now - st.lastPreview > Math.max(120, this.previewCost * 4)) {
      this.previewStroke();
      st.lastPreview = performance.now();
      this.previewCost = st.lastPreview - now;
    }
  }

  private previewStroke() {
    const st = this.stroke;
    if (!st?.dirty) return;
    const env = useEditor.getState().scene().environment;
    this.env.sync(st.grid ? { ...env, terrainEdit: encodeGrid(st.grid) } : { ...env, vegetation: st.veg! }, this.renderQuality());
    this.envColliders = this.env.colliders;
    this.nav.groundHeight = this.env.heightAt;
    st.dirty = false;
  }

  private endStroke() {
    const st = this.stroke;
    this.stroke = null;
    if (!st || !st.last) return;
    const s = useEditor.getState();
    s.mutateScene(
      (sc) => {
        if (st.grid) sc.environment.terrainEdit = encodeGrid(st.grid);
        else sc.environment.vegetation = st.veg!;
      } // no key: every stroke is its own undo step
    );
  }

  private cancelStroke() {
    this.stroke = null;
    this.env.sync({ ...useEditor.getState().scene().environment }, this.renderQuality());
    this.envColliders = this.env.colliders;
    this.nav.groundHeight = this.env.heightAt;
  }

  /**
   * Context menu at a client (page) position: picks the object there (selecting it), then asks
   * the UI to show the menu (`vcs:context-menu` with the object id, or null for empty space).
   */
  async openContextMenu(clientX: number, clientY: number) {
    const rect = this.canvas.getBoundingClientRect();
    const id = await this.pick(clientX - rect.left, clientY - rect.top, 'set', true);
    window.dispatchEvent(new CustomEvent('vcs:context-menu', { detail: { x: clientX, y: clientY, id } }));
  }

  /** Pick the object under a canvas CSS-pixel position. */
  async pick(x: number, y: number, mode: 'set' | 'add' | 'toggle', keepSelection = false): Promise<string | null> {
    const s = useEditor.getState();
    if (s.viewMode === 'camera') return null;
    const dpr = this.app.graphicsDevice.width / Math.max(1, this.canvas.clientWidth);
    const w = Math.max(1, Math.floor(this.app.graphicsDevice.width / 2));
    const h = Math.max(1, Math.floor(this.app.graphicsDevice.height / 2));
    this.picker.resize(w, h);
    const world = this.app.scene.layers.getLayerByName('World')!;
    this.picker.prepare(this.view.camera, this.app.scene, [world, this.helperLayer]);
    const px = Math.floor((x * dpr) / 2);
    const py = Math.floor((y * dpr) / 2);
    const hits = await this.picker.getSelectionAsync(px - 1, py - 1, 3, 3);
    let id: string | null = null;
    for (const h2 of hits) {
      const node = (h2 as { node?: Entity; entity?: Entity }).node ?? (h2 as { entity?: Entity }).entity ?? null;
      id = objectIdOf(node);
      if (id) break;
    }
    if (id) {
      // groups: select the top-most group ancestor unless already selected
      const scene = s.scene();
      let top = id;
      while (scene.objects[top]?.parentId && scene.objects[scene.objects[top].parentId!]?.kind === 'group' && !s.selection.includes(top)) top = scene.objects[top].parentId!;
      if (scene.objects[top]?.locked) return null;
      // a context menu on an object that is already part of the selection keeps the selection
      if (!(keepSelection && s.selection.includes(top))) s.select([top], mode);
      return top;
    } else if (mode === 'set') s.select([]);
    return null;
  }

  // ─────────────────────────── public helpers ───────────────────────────
  /** A good point in front of the editor camera on the ground for placing new objects. */
  placementPoint(): [number, number, number] {
    const p = this.nav.position;
    const f = this.nav.forward();
    let t = 5;
    if (f.y < -0.05) t = Math.min(15, Math.max(2, (p.y - this.env.heightAt(p.x, p.z)) / -f.y));
    const x = p.x + f.x * t;
    const z = p.z + f.z * t;
    return [round(x, 2), round(this.env.heightAt(x, z), 3), round(z, 2)];
  }

  /** Ground point under a viewport CSS-pixel position (drag & drop placement). */
  groundPointAt(x: number, y: number): [number, number, number] | null {
    const cam = this.view.camera;
    const from = cam.screenToWorld(x, y, cam.nearClip);
    const to = cam.screenToWorld(x, y, 200);
    const dir = to.sub(from).normalize();
    if (dir.y > -0.001) return null;
    let t = -from.y / dir.y;
    for (let i = 0; i < 4; i++) {
      const px = from.x + dir.x * t;
      const pz = from.z + dir.z * t;
      t = (this.env.heightAt(px, pz) - from.y) / dir.y;
    }
    return [round(from.x + dir.x * t, 2), round(from.y + dir.y * t, 3), round(from.z + dir.z * t, 2)];
  }

  focusSelection() {
    const s = useEditor.getState();
    const box = new BoundingBox();
    let any = false;
    for (const id of s.selection) {
      const v = this.views.get(id);
      const b = v ? entityBounds(v.root, tmpBox) : null;
      if (!b) continue;
      if (!any) box.copy(b);
      else box.add(b);
      any = true;
    }
    if (!any) return;
    this.nav.focusOn(box.center, box.halfExtents.length());
  }

  /** Editor camera pose (for "create camera from view" / bookmarks). */
  editorPose() {
    return { position: this.nav.position.clone(), yaw: this.nav.yaw, pitch: this.nav.pitch };
  }

  setEditorPose(p: { position: [number, number, number]; yaw: number; pitch: number }) {
    this.nav.position.set(p.position[0], p.position[1], p.position[2]);
    this.nav.yaw = p.yaw;
    this.nav.pitch = p.pitch;
    this.nav.setFromEntity(this.poseEntity(p));
  }

  private poseEntity(p: { position: [number, number, number]; yaw: number; pitch: number }) {
    const e = new Entity();
    e.setPosition(p.position[0], p.position[1], p.position[2]);
    e.setEulerAngles(p.pitch, p.yaw, 0);
    return e;
  }

  /** Position / forward of the camera currently rendered in the main view (audio listener). */
  listenerPose(): { position: [number, number, number]; forward: [number, number, number] } | null {
    const e = this.view?.entity;
    if (!e) return null;
    const p = e.getPosition();
    const f = e.forward;
    return { position: [p.x, p.y, p.z], forward: [f.x, f.y, f.z] };
  }

  /** World transform of an object (for snapshots / continuity). */
  worldPosition(id: string) {
    return this.views.get(id)?.root.getPosition().clone() ?? null;
  }

  setQuality(q: QualitySettings) {
    this.quality = q;
    saveQuality(q);
    this.device.maxPixelRatio = Math.min(window.devicePixelRatio || 1, q.maxPixelRatio);
    this.governor.reset(0);
    this.effCache = null;
    this.resize();
    this.applyAnisotropy();
    this.applyShadowCap(true);
  }

  // ─────────────────────────── capture ───────────────────────────
  /** Rendered 3D thumbnail of a library item (JPEG data URL), see ThumbnailRenderer. */
  libraryThumbnail(kind: ThumbKind, id: string, size = 192): Promise<string> {
    if (!this.thumbRenderer) this.thumbRenderer = new ThumbnailRenderer(this.app, () => this.viewContext(), () => this.waitFrameEnd());
    return this.thumbRenderer.render(kind, id, size);
  }

  private waitFrameEnd(): Promise<void> {
    return new Promise((resolve) => this.frameEndCallbacks.push(resolve));
  }

  /**
   * Renders the scene from the active cine camera at a fixed resolution with helpers hidden and
   * calls `grab` right after each rendered frame (the drawing buffer is still valid then).
   */
  /**
   * Renders frames from a scene camera. `motionBlur` = sub-frame samples per frame (≥ 2 turns it
   * on): each frame is the average of that many renders spread over the camera's exposure time
   * (shutter angle / fps, or the shutter speed), centred on the frame. `quality: 'final'` renders
   * with the Ultra Cinematic settings for the duration of the render, then restores the editor's.
   */
  async renderSequence(opts: { width: number; height: number; frames: number[]; cameraId?: string | null; onFrame: (canvas: HTMLCanvasElement, index: number, frame: number) => Promise<void> | void; warmup?: number; signal?: AbortSignal; motionBlur?: number; quality?: 'preview' | 'final'; nativeResolution?: boolean }) {
    // one capture at a time: a second request waits (concurrent captures would fight over the
    // canvas size, the frame and the quality settings)
    const prev = this.renderLock;
    let release!: () => void;
    this.renderLock = new Promise<void>((r) => (release = r));
    await prev;
    try {
      await this.renderSequenceNow(opts);
    } finally {
      release();
    }
  }

  private renderLock: Promise<void> = Promise.resolve();

  private async renderSequenceNow(opts: Parameters<Engine['renderSequence']>[0]) {
    const samples = Math.max(1, Math.min(32, Math.round(opts.motionBlur ?? 1)));
    // finish any pending global-illumination bake first (with the editor's quality: the bake does
    // not depend on it), so every frame has the same lighting; a cancelled render stops waiting
    await this.waitForGi(opts.signal);
    if (opts.signal?.aborted) return;
    const editorQuality = this.quality;
    if (opts.quality === 'final') {
      this.quality = { ...QUALITY_PRESETS.cinematic, preset: 'cinematic', renderScale: 1, adaptive: false, fpsLimit: 0 };
      this.applyAnisotropy();
      this.applyShadowCap(true);
    }
    // frames handed to the native MetalFX upscaler are rendered at their own size (render scale
    // 100 %), so the image is upscaled once, by MetalFX, never by the browser first
    if (opts.nativeResolution) this.quality = { ...this.quality, upscaler: 'native' };
    try {
      if (samples <= 1) return await this.renderFrames(opts);
      const acc = document.createElement('canvas');
      acc.width = opts.width;
      acc.height = opts.height;
      const g = acc.getContext('2d')!;
      const tlFps = useEditor.getState().scene().timeline.fps;
      const sub: number[] = [];
      for (const f of opts.frames) {
        const open = this.shutterFrames(f, opts.cameraId ?? null, tlFps);
        for (let k = 0; k < samples; k++) sub.push(Math.max(0, f + ((k + 0.5) / samples - 0.5) * open));
      }
      await this.renderFrames({
        ...opts,
        frames: sub,
        onFrame: (canvas, i) => {
          const k = i % samples;
          // running average: after sample k the canvas holds the mean of samples 0..k
          g.globalAlpha = 1 / (k + 1);
          g.drawImage(canvas, 0, 0, opts.width, opts.height);
          g.globalAlpha = 1;
          if (k === samples - 1) {
            const n = (i - k) / samples;
            return opts.onFrame(acc, n, opts.frames[n]);
          }
        }
      });
    } finally {
      if (opts.quality === 'final' || opts.nativeResolution) this.quality = editorQuality;
      if (opts.quality === 'final') {
        this.applyAnisotropy();
        this.applyShadowCap(true);
      }
    }
  }

  /** Waits for a pending GI bake (at most 2 min), or until the render is cancelled. */
  private async waitForGi(signal?: AbortSignal) {
    this.giForce = true;
    try {
      await Promise.race([
        this.gi.whenReady(),
        new Promise((r) => setTimeout(r, 120_000)),
        new Promise<void>((r) => {
          if (!signal) return;
          if (signal.aborted) r();
          else signal.addEventListener('abort', () => r(), { once: true });
        })
      ]);
    } finally {
      this.giForce = false;
    }
  }

  /** Exposure time of the camera that renders `frame`, in timeline frames. */
  private shutterFrames(frame: number, cameraId: string | null, tlFps: number): number {
    const scene = useEditor.getState().scene();
    const id = cameraId ?? (scene.timeline.useCameraCuts ? cameraAtFrame(scene.timeline, frame) : null) ?? scene.activeCameraId;
    const v = id ? this.views.get(id) : null;
    if (!(v instanceof CameraView)) return 0.5;
    const st = v.data.settings;
    const seconds = st.shutterBySpeed ? st.shutterSpeed : st.shutterAngle / 360 / Math.max(1, st.fps);
    return Math.min(1, seconds * tlFps);
  }

  private async renderFrames(opts: { width: number; height: number; frames: number[]; cameraId?: string | null; onFrame: (canvas: HTMLCanvasElement, index: number, frame: number) => Promise<void> | void; warmup?: number; signal?: AbortSignal }) {
    const s = useEditor.getState();
    const prevMode = s.viewMode;
    const prevFrame = s.playback.frame;
    const wasPlaying = s.playback.playing;
    if (wasPlaying) s.setPlaying(false);
    await this.waitForGi(opts.signal);
    if (opts.signal?.aborted) return;
    this.capturing = true;
    this.applyShadowCap(); // full-size shadow maps while capturing
    this.capturingHideHelpers = true;
    this.renderCameraId = opts.cameraId ?? null;
    const prevSel = s.selection;
    s.select([]);
    s.setViewMode('camera');
    this.app.setCanvasResolution(RESOLUTION_FIXED, opts.width, opts.height);
    this.app.resizeCanvas(opts.width, opts.height);
    try {
      for (let i = 0; i < opts.frames.length; i++) {
        if (opts.signal?.aborted) break;
        const f = opts.frames[i];
        useEditor.getState().setFrame(f);
        this.playFrame = f;
        const warm = i === 0 ? (opts.warmup ?? 3) : this.quality.taa ? 2 : 0;
        for (let k = 0; k < warm; k++) await this.waitFrameEnd();
        await new Promise<void>((resolve, reject) => {
          this.frameEndCallbacks.push(() => {
            try {
              const r = opts.onFrame(this.canvas, i, f);
              if (r instanceof Promise) r.then(resolve, reject);
              else resolve();
            } catch (e) {
              reject(e);
            }
          });
        });
      }
    } finally {
      this.capturing = false;
      this.applyShadowCap();
      this.capturingHideHelpers = false;
      this.renderCameraId = null;
      this.app.setCanvasResolution(RESOLUTION_AUTO); // resize() below re-applies supersampling
      useEditor.getState().setViewMode(prevMode);
      useEditor.getState().setFrame(prevFrame);
      useEditor.getState().select(prevSel);
      this.resize();
    }
  }

  /** Still frame from the active camera at the given size → PNG/JPEG blob. */
  async screenshot(width: number, height: number, type: 'image/png' | 'image/jpeg' = 'image/png', quality = 0.92, cameraId?: string | null, render: { motionBlur?: number; quality?: 'preview' | 'final'; signal?: AbortSignal; nativeResolution?: boolean } = {}): Promise<Blob> {
    let out: Blob | null = null;
    await this.renderSequence({
      width,
      height,
      frames: [useEditor.getState().playback.frame],
      cameraId,
      warmup: 4,
      ...render,
      onFrame: (canvas) => {
        const copy = document.createElement('canvas');
        copy.width = canvas.width;
        copy.height = canvas.height;
        copy.getContext('2d')!.drawImage(canvas, 0, 0);
        return new Promise<void>((resolve) => copy.toBlob((b) => ((out = b), resolve()), type, quality));
      }
    });
    if (render.signal?.aborted) throw new DOMException('Render cancelled', 'AbortError');
    if (!out) throw new Error('Screenshot failed');
    return out;
  }

  // ─────────────────────────── import support ───────────────────────────
  /**
   * Loads a model's container (meshes, materials, textures, skins, animations) and reports what
   * the engine created. The container stays cached for the grace period, so placing it right
   * after does not load it twice.
   */
  async preloadModel(assetId: string): Promise<{ meshes: number; materials: number; textures: number; skins: number; animations: string[] }> {
    const { resource } = await this.containers.acquire(assetId);
    try {
      const r = resource as unknown as { renders?: Asset[]; materials?: Asset[]; textures?: Asset[]; animations?: Asset[]; data?: { skins?: unknown[] } };
      return { meshes: r.renders?.length ?? 0, materials: r.materials?.length ?? 0, textures: r.textures?.length ?? 0, skins: r.data?.skins?.length ?? 0, animations: (r.animations ?? []).map((a, i) => (a.resource as { name?: string } | null)?.name || `animation_${i}`) };
    } finally {
      this.containers.release(assetId);
    }
  }

  /** Drops a cached container right away (its asset was removed by a failed import). */
  forgetContainer(assetId: string) {
    this.containers.forget(assetId);
  }

  /** Resolves once the scene object's view exists and (for models) its model is shown; rejects if it failed. */
  waitObjectReady(objectId: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const check = () => {
        if (this.destroyed) return reject(new Error('Renderer closed'));
        const v = this.views.get(objectId);
        if (v instanceof ModelView) {
          if (v.loadState === 'ready') return resolve();
          if (v.loadState === 'error') return reject(new Error(v.loadError ?? 'The model failed to load'));
        } else if (v) return resolve();
        if (!useEditor.getState().scene().objects[objectId]) return reject(new Error('The object was removed'));
        setTimeout(check, 50);
      };
      check();
    });
  }

  /** Loaded clips and bones of an imported model (Character inspector). */
  modelRuntime(objectId: string): { state: ModelView['loadState']; clips: Array<{ name: string; duration: number }>; bones: string[]; tree: Array<{ name: string; depth: number }>; time: number } | null {
    const v = this.views.get(objectId);
    if (!(v instanceof ModelView)) return null;
    return { state: v.loadState, clips: v.clips(), bones: v.boneNames(), tree: v.boneTree(), time: v.clipTimeNow() };
  }

  /** Small thumbnail (data URL) of the active camera, for storyboard cards. */
  async thumbnail(cameraId?: string | null, width = 480): Promise<string> {
    const s = useEditor.getState();
    const id = cameraId ?? s.scene().activeCameraId;
    const v = id ? this.views.get(id) : null;
    const aspect = v instanceof CameraView ? resolveOptics(v.data).gate.aspect : 16 / 9;
    const h = Math.round(width / aspect / 2) * 2;
    const blob = await this.screenshot(width, h, 'image/jpeg', 0.8, id);
    return await new Promise((resolve) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result as string);
      r.readAsDataURL(blob);
    });
  }
}

function round(v: number, d = 4) {
  const k = Math.pow(10, d);
  return Math.round(v * k) / k;
}

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}

export type { SceneObject };

/** Unwraps yaw (rotation Y, value index 4) so consecutive keys never jump by a full turn. */
function unwrapYaw(keys: Keyframe[]): Keyframe[] {
  let prev: number | null = null;
  return keys.map((k) => {
    let y = k.value[4];
    if (prev !== null) y += Math.round((prev - y) / 360) * 360;
    prev = y;
    return { ...k, value: [...k.value.slice(0, 4), y, ...k.value.slice(5)] };
  });
}
