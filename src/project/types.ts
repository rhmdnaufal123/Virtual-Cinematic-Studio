import type { CharacterInfo } from '@/assets/CharacterAnalysis';
import type { CaptureSettings } from '@/camera/types';

export type Vec3T = [number, number, number];

export interface Transform {
  position: Vec3T;
  /** Euler angles in degrees (XYZ). */
  rotation: Vec3T;
  scale: Vec3T;
}

export type ObjectKind = 'character' | 'prop' | 'light' | 'camera' | 'model' | 'group' | 'splat';

export interface MaterialOverride {
  baseColor: string;
  metalness: number;
  roughness: number;
  emissive: string;
  emissiveIntensity: number;
  opacity: number;
  alphaCutoff: number;
  clearcoat: number;
  clearcoatRoughness: number;
  /** Library material preset id (PBR preset or imported texture material) */
  presetId: string | null;
  /** Asset id of texture maps imported by the user. */
  maps: { baseColor?: string; normal?: string; roughness?: string; metalness?: string; ao?: string; emissive?: string; opacity?: string; height?: string };
  tiling: [number, number];
  offset: [number, number];
  rotation: number;
  normalStrength: number;
  heightScale: number;
  ior: number;
  transmission: number;
  thickness: number;
}

export interface CharacterData {
  preset: string;
  heightM: number;
  build: number;
  skinTone: string;
  colors: { top: string; bottom: string; shoes: string; hair: string; accent: string };
  clip: string;
  clipSpeed: number;
  clipOffset: number;
  /** Root motion for locomotion clips (else animates in place). */
  rootMotion: boolean;
  /** Manual joint rotation offsets in degrees, applied on top of the clip. */
  pose: Record<string, Vec3T>;
  headYaw: number;
  headPitch: number;
  expression: 'neutral' | 'happy' | 'sad' | 'angry' | 'surprised' | 'talking';
  /** Optional object id to look at. */
  lookAtId: string | null;
}

/** Rigid-body settings used by Simulate physics (Ammo.js / Bullet). All optional: defaults apply. */
export interface PhysicsBody {
  /** kg; null = estimated from the bounding box volume at 400 kg/m³. */
  mass?: number | null;
  /** Coulomb friction coefficient (0 ice … 1 rubber). Default 0.6. */
  friction?: number;
  /** Restitution 0 … 0.95. Default 0.25. */
  bounciness?: number;
  /** Initial velocity m/s in world space (throw / push). */
  velocity?: Vec3T;
  /** Initial spin rad/s in world space. */
  spin?: Vec3T;
  /**
   * 'hang' = ball joint at the top centre (pendulum, hanging lamp); 'hinge' = vertical hinge on
   * the object's left edge (door); 'link' = ball joint to `jointTo` at the point midway between
   * the two objects' centres (chains, trailers); 'weld' = rigidly fixed to `jointTo`.
   */
  joint?: 'none' | 'hang' | 'hinge' | 'link' | 'weld';
  /** Other object for 'link' / 'weld' (dynamic or static; anything else is treated as a fixed anchor). */
  jointTo?: string | null;
  /** Collision shape fitted to the object's unrotated bounds; 'hull' = convex hull of its mesh vertices. Default box. */
  shape?: PhysicsShape;
}

export type PhysicsShape = 'box' | 'sphere' | 'cylinder' | 'capsule' | 'hull';
/** none; static collider; dynamic rigid body; trigger = invisible-to-physics zone that drops a timeline marker when a dynamic body first enters it. */
export type PhysicsMode = 'none' | 'static' | 'dynamic' | 'trigger';

export interface PropData {
  preset: string;
  color: string | null;
  material: MaterialOverride | null;
  physics: PhysicsMode;
  body?: PhysicsBody;
}

export type LightType = 'directional' | 'point' | 'spot' | 'area';

export interface LightData {
  type: LightType;
  fixtureId: string;
  /** Output: candela for punctual/spot/area, lux for directional. */
  output: number;
  /** Dimmer 0..1. */
  dimmer: number;
  useKelvin: boolean;
  kelvin: number;
  color: string;
  range: number;
  innerCone: number;
  outerCone: number;
  castShadows: boolean;
  shadowResolution: number;
  shadowBias: number;
  softness: number;
  falloff: 'inverse-squared' | 'linear';
  /** Physical emitter size in metres (drives soft shadows and the helper model). */
  sizeM: number;
  diffusion: number;
  showFixture: boolean;
  /** Aim: an object the light points at (a reference, not a parent) … */
  aimTargetId?: string | null;
  /** … or a fixed world point (picked on a surface). */
  aimPoint?: Vec3T | null;
  /** Keep pointing at the target while it or the light moves. */
  aimFollow?: boolean;
  /** Rotation locked: the rotate tool leaves this light alone. */
  aimLock?: boolean;
  /** Shaped emitter of LED strips, tubes, neon (null / absent for compact fixtures). */
  led?: LedShape | null;
  /** Animated effect (breathing, rainbow, strobe, music…); absent = static. */
  fx?: LedFx | null;
  /** Motorised yoke of moving-head stage fixtures (pan / tilt, movement program); absent = fixed. */
  head?: MovingHead | null;
  /** Group name for the stage console ("Back truss", "Floor"…); absent = ungrouped. */
  stageGroup?: string;
}

export type HeadProgram = 'static' | 'circle' | 'figure8' | 'pan-sweep' | 'tilt-wave' | 'ballyhoo' | 'fan' | 'random' | 'follow';

/**
 * Pan / tilt of a moving head. The base sits in the light object's local XZ plane with the yoke
 * along +Y (stand it on the floor, or turn the object upside down to hang it from a truss). Tilt 0
 * points the beam straight out of the base (+Y), tilt +90 toward the base's front (−Z); pan turns
 * the yoke about +Y. The program moves the head around `pan` / `tilt` as a function of time, so
 * the viewport, playback and renders show the same movement.
 */
export interface MovingHead {
  /** Home pan, degrees (limited by the fixture's pan range). */
  pan: number;
  /** Home tilt, degrees from the base axis (limited by the fixture's tilt range). */
  tilt: number;
  program: HeadProgram;
  /** Cycles per second of the program. */
  speed: number;
  /** Pan amplitude, degrees. */
  size: number;
  /** Tilt amplitude, degrees. */
  tiltSize: number;
  /** Offset in the cycle (0..1): different phases across fixtures make waves and chases. */
  phase: number;
  /** Position in a fan (−1..1): fan opens and closes the beams around the centre. */
  fan: number;
  /** Object the head follows (program "follow"). */
  targetId?: string | null;
}

export type LedShapeKind = 'line' | 'corner' | 'rect' | 'circle';

/**
 * Geometry of a strip / tube / neon emitter in the light's local frame. The strip lies in the
 * local XY plane (a line runs along X, or along Y when `vertical`) and emits toward −Z, the
 * light's beam axis.
 */
export interface LedShape {
  shape: LedShapeKind;
  /** Metres: line length, corner leg along X, rectangle width or circle diameter. */
  length: number;
  /** Metres: corner leg along Y or rectangle height. */
  height: number;
  vertical?: boolean;
  /** Individually addressable segments (RGBIC); 1 = the whole strip shows one colour. */
  pixels: number;
  /** Real light components spread along the strip (the rest of the glow is emissive only). */
  lights: number;
  profile: 'tape' | 'neon' | 'tube' | 'bar';
  /** Cross-section width in metres. */
  width: number;
}

export type LedFxMode = 'static' | 'breathing' | 'pulse' | 'rainbow' | 'cycle' | 'flash' | 'strobe' | 'gradient' | 'music';

export interface LedFx {
  mode: LedFxMode;
  /** Cycles per second. */
  speed: number;
  /** How far the level drops at the bottom of breathing / pulse / strobe / music (0..1). */
  depth: number;
  /** Colours for cycle, flash and gradient. */
  palette: string[];
  /** Repeats of rainbow / gradient along a strip (addressable pixels only). */
  spread: number;
  /** Offset in the effect's cycle (0..1): chases across several fixtures (stage console). */
  phase?: number;
}

export type BokehShape = 'circular' | 'hexagonal' | 'octagonal' | 'oval' | 'anamorphic' | 'custom';
export type DofQualityLevel = 'performance' | 'balanced' | 'cinematic' | 'ultra';

/** Bokeh of the lens' depth of field (see rendering/CinematicDof). */
export interface BokehSettings {
  /** Off = smooth blur without hard-edged bokeh discs and highlight boost. */
  enabled: boolean;
  shape: BokehShape;
  /** Aperture blades for the custom shape (3..16, 0 = round). */
  blades: number;
  /** Rotation of the aperture shape (degrees). */
  rotation: number;
  /** Multiplier on the physical blur (1 = what the lens gives). */
  intensity: number;
  /** Display-referred luminance above which highlights bloom into bright discs. */
  highlightThreshold: number;
  /** Extra weight of highlights in the blur (0 = none). */
  highlightBoost: number;
  /** Cat-eye (mechanical vignetting) towards the frame edge, 0..1. */
  catEye: number;
}

export const DEFAULT_BOKEH: BokehSettings = { enabled: true, shape: 'circular', blades: 9, rotation: 0, intensity: 1, highlightThreshold: 1, highlightBoost: 0.6, catEye: 0.25 };

export interface OpticalFx {
  dof: boolean;
  /** Legacy: 'high' maps to a quality at least Cinematic when dofQuality is auto. */
  bokehQuality: 'low' | 'high';
  /** Depth-of-field quality for this camera; 'auto' (absent) follows the graphics settings. */
  dofQuality?: 'auto' | DofQualityLevel;
  bokeh?: BokehSettings;
  breathing: number;
  distortion: number;
  vignetting: number;
  chromaticAberration: number;
  lensFlare: boolean;
  anamorphicStreaks: number;
}

export interface PostFxSettings {
  lookId: string;
  toneMapping: 'aces' | 'aces2' | 'filmic' | 'neutral' | 'agx' | 'linear';
  bloom: number;
  bloomThreshold: number;
  vignette: number;
  grain: number;
  sharpen: number;
  saturation: number;
  contrast: number;
  brightness: number;
  tint: string;
  shadows: number;
  highlights: number;
  vibrance: number;
  motionBlur: number;
  lutAssetId: string | null;
  lutIntensity: number;
}

import type { RigState } from '@/camera/RigConstraints';

export type RigType = 'tripod' | 'dolly' | 'slider' | 'jib' | 'crane' | 'steadicam' | 'gimbal' | 'drone' | 'vehicle' | 'shoulder' | 'handheld';

export interface CameraData {
  bodyId: string;
  lensId: string;
  settings: CaptureSettings;
  rig: RigType;
  showBody: boolean;
  accessories: { matteBox: boolean; followFocus: boolean; rails: boolean; topHandle: boolean; monitor: boolean; battery: boolean };
  optics: OpticalFx;
  post: PostFxSettings;
  /** Object id to keep framed (camera target tracking). */
  targetId: string | null;
  /** Procedural handheld / steadicam shake amount 0..1. */
  shake: number;
  color: string;
  /** Support state for piloting on the rig (track travel, crane arm angles, roll lock); see RigConstraints. */
  rigState?: Partial<RigState>;
  /** Focus system (manual / autofocus, area, tracking); see camera/Autofocus. Absent = manual. */
  focus?: Partial<FocusSettings>;
  /** Saved home pose for Reset Camera Position (absent = the pose the camera had when loaded). */
  home?: { position: Vec3T; rotation: Vec3T } | null;
}

export type FocusMode = 'manual' | 'af' | 'af-c' | 'af-s';
export type FocusArea = 'center' | 'wide' | 'zone' | 'spot' | 'object' | 'touch';
export type FocusSpeed = 'slow' | 'normal' | 'fast' | 'custom';
export type FocusTransition = 'smooth' | 'linear' | 'ease';
export type FocusPriority = 'nearest' | 'center' | 'target';

export interface FocusSettings {
  /** manual = MF (focusDistanceM), af = automatic with hold / hysteresis, af-c = continuous, af-s = single then lock. */
  mode: FocusMode;
  area: FocusArea;
  /** Zone / wide area size as a fraction of the frame height (0.1..1). */
  areaSize: number;
  /** Zone / touch point in gate coordinates, −1..1 (x right, y up). */
  point: [number, number];
  /** Focus target object (Track Selected Object / Selected Object area). */
  targetId: string | null;
  /** Keep the target in focus wherever it moves (AF and AF-C; AF-S focuses on it once). */
  track: boolean;
  /**
   * Point on the target that tracking follows, in the target's own space (set by tapping a prop or
   * model in AF-C). Null = the target's focus point (a character's eyes / head, an object's centre).
   */
  trackPoint?: [number, number, number] | null;
  /** Focus locked: autofocus stops changing the distance. */
  locked: boolean;
  speed: FocusSpeed;
  /** Transition time in seconds for speed = custom. */
  customSeconds: number;
  transition: FocusTransition;
  /** 0..1: how small a change in subject distance makes the lens refocus. */
  sensitivity: number;
  /** Seconds a new subject (or a lost one) must persist before focus moves. */
  hold: number;
  priority: FocusPriority;
  /**
   * Which focus source wins where focus keys exist: 'animated' (default) = the keys, playing or
   * paused, so the focus depends on the playhead only; 'af' = live autofocus when the camera is in
   * an AF mode (keys only in MF); 'manual' = the lens as set by hand while paused, the keys while
   * the timeline plays or renders. Outside the keyed range the camera's own mode applies again.
   */
  keyPriority?: 'animated' | 'af' | 'manual';
  /** Focus limiter, m (the lens' minimum focus distance still applies). */
  minM: number;
  maxM: number;
}

export interface ModelData {
  assetId: string;
  material: MaterialOverride | null;
  /** Animation clip name inside the imported asset, if any. */
  clip: string | null;
  /** Show only this glTF node of the asset (an environment part); the object's transform places it. */
  node?: number;
  /** with node: include the node's children */
  subtree?: boolean;
  /** with node: what the part is (floor, wall, ceiling, door, window, stairs, architecture, furniture, prop) */
  role?: string;
  physics: PhysicsMode;
  body?: PhysicsBody;
  /** imported animation: playback speed (absent = 1) */
  clipSpeed?: number;
  /** loop the clip (absent = true); off holds the last frame */
  clipLoop?: boolean;
  /** false = paused at clipOffset */
  clipPlaying?: boolean;
  /** seconds added to the clip time (start offset; the shown frame while paused) */
  clipOffset?: number;
  /** pose: per-bone rotation offsets in degrees, on top of the animation or the rest pose */
  pose?: Record<string, [number, number, number]>;
  /** per material group tint (multiplies the base colour), roughness and visibility */
  materialGroups?: Partial<Record<'skin' | 'hair' | 'eye' | 'clothing' | 'other', { tint?: string; roughness?: number; visible?: boolean }>>;
}

/** An imported environment (set on the group that holds its parts). */
import type { BakedReport, EnvLighting } from '@/lighting/EnvironmentRelight';

export interface EnvironmentInfo {
  assetId: string;
  preset: 'full' | 'static' | 'editable' | 'architecture' | 'props';
  /** glTF units → metres applied on the group's scale */
  unitScale: number;
  /** glTF-space ground level and centre the group's position cancels */
  ground: number;
  center: [number, number];
  /** floor area relative to the group (metres): where people / cameras can walk */
  navBounds: { min: [number, number]; max: [number, number] } | null;
  counts: Record<string, number>;
  /** parts get static collision (snap surfaces and walk / fly collision) */
  collision: boolean;
  /** Scene-aware relighting (absent in older projects = materials exactly as imported). */
  lighting?: EnvLighting;
  /** Baked lighting found in the file at import (glTF materials and lights). */
  baked?: BakedReport;
}

export interface GroupData {
  env?: EnvironmentInfo;
}

export interface SplatData {
  assetId: string;
  quality: 'low' | 'medium' | 'high';
}

export type SnapContactKind = 'auto' | 'bottom' | 'back' | 'top' | 'mount' | 'pivot' | 'custom';
export type SnapSurfaceKind = 'floor' | 'wall' | 'ceiling' | 'table' | 'desk' | 'shelf' | 'cabinet' | 'furniture' | 'prop' | 'object' | 'terrain' | 'custom';

export interface ObjectSnap {
  /** legacy (≤ v0.9): bounds = auto contact, pivot, custom = pivot with a vertical offset */
  ref?: 'bounds' | 'pivot' | 'custom';
  offset?: number;
  /** which part of the object touches the surface */
  contact?: SnapContactKind;
  /** custom snap point, metres, in the object's frame (heading only, before tilt) */
  point?: [number, number, number];
  /** outward direction of the custom point's face (e.g. [0,-1,0] = it rests on it) */
  axis?: [number, number, number];
  /** what kind of surface this object offers to others ('none' = never a snap target) */
  surface?: SnapSurfaceKind | 'auto' | 'none';
}

export interface SceneObjectBase {
  id: string;
  name: string;
  parentId: string | null;
  transform: Transform;
  visible: boolean;
  locked: boolean;
  tags: string[];
  /** How this object snaps (Inspector → Snap). */
  snap?: ObjectSnap;
}

export type SceneObject =
  | (SceneObjectBase & { kind: 'character'; data: CharacterData })
  | (SceneObjectBase & { kind: 'prop'; data: PropData })
  | (SceneObjectBase & { kind: 'light'; data: LightData })
  | (SceneObjectBase & { kind: 'camera'; data: CameraData })
  | (SceneObjectBase & { kind: 'model'; data: ModelData })
  | (SceneObjectBase & { kind: 'splat'; data: SplatData })
  | (SceneObjectBase & { kind: 'group'; data: GroupData });

export type ObjectOfKind<K extends ObjectKind> = Extract<SceneObject, { kind: K }>;

export interface SkySettings {
  mode: 'dynamic' | 'hdri' | 'color';
  /** Hour 0..24 when `useTimeOfDay`; drives sun elevation/azimuth. */
  timeOfDay: number;
  useTimeOfDay: boolean;
  azimuth: number;
  elevation: number;
  turbidity: number;
  clouds: 'none' | 'flat' | 'volumetric';
  cloudCoverage: number;
  sunLux: number;
  skyBrightness: number;
  hdriAssetId: string | null;
  hdriRotation: number;
  hdriIntensity: number;
  color: string;
  castShadows: boolean;
}

export interface WeatherSettings {
  rain: number;
  snow: number;
  dust: number;
  wind: number;
  fogDensity: number;
  fogColor: string;
  /** Height fog via engine volumetric fog when supported. */
  volumetricFog: boolean;
}

export type GiQuality = 'low' | 'medium' | 'high';

/** Probe-based global illumination (engine/gi). */
export interface GiSettings {
  enabled: boolean;
  quality: GiQuality;
  /** Light bounces between surfaces (1–3). */
  bounces: number;
  /** Multiplier on bounce light (1 = physically based). */
  intensity: number;
}

export const DEFAULT_GI: GiSettings = { enabled: true, quality: 'medium', bounces: 2, intensity: 1 };

/** Sculpted height offsets over the location's own terrain (metres, Int16 millimetres in base64). */
export interface TerrainEdit {
  /** Side of the square edit area centred on the origin, metres. */
  size: number;
  /** Samples per side. */
  res: number;
  /** base64 of an Int16Array (res × res, row-major in z then x) of millimetre offsets. */
  heights: string;
}

export type VegetationKind = 'round' | 'pine' | 'palm' | 'bush' | 'grass' | 'rock';

/** One painted plant / rock: position on the ground plane, uniform scale, yaw in degrees. */
export interface VegetationItem {
  k: VegetationKind;
  x: number;
  z: number;
  s: number;
  r: number;
}

/** Viewport (editor view) exposure and light balance; cine cameras keep their own exposure. */
export interface ViewExposure {
  mode: 'auto' | 'manual';
  /** Manual exposure, EV100. */
  ev: number;
  /** Exposure compensation in stops (auto and manual). */
  compensation: number;
  /** Viewport white balance (K): 6500 = neutral daylight. */
  whiteBalanceK: number;
  /** Ambient / sky-fill multiplier (environment lighting, flat ambient). */
  ambient: number;
  /** Re-meter cameras on manual exposure (ND, ISO, compensation) when the sky or sun changes. */
  camerasFollow: boolean;
}

export interface EnvironmentSettings {
  presetId: string;
  seed: number;
  /** Generic generator parameters (density, size, building height…). */
  params: Record<string, number>;
  sky: SkySettings;
  weather: WeatherSettings;
  groundColor: string | null;
  ambientSound: string | null;
  ambientVolume: number;
  /** Global illumination; missing in projects saved before it existed (→ DEFAULT_GI). */
  gi?: GiSettings;
  /** Terrain sculpting (locations with natural terrain). */
  terrainEdit?: TerrainEdit | null;
  /** Painted vegetation and rocks (any location). */
  vegetation?: VegetationItem[];
  /** Viewport exposure (missing in older projects → DEFAULT_VIEW_EXPOSURE). */
  exposure?: ViewExposure;
  /** Stage haze 0..1: how visible the beams of stage fixtures are in the air (0 / absent = clean air). */
  stageHaze?: number;
}

/**
 * Key interpolation for the segment leaving a key. ease-in / ease-out / ease-in-out are fixed
 * cubic-bezier curves; bezier uses the key's own handles; smooth is Catmull-Rom through the
 * neighbouring keys; step holds the value.
 */
export type Interpolation = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'smooth' | 'bezier' | 'step';

export interface Keyframe {
  frame: number;
  value: number[];
  interp: Interpolation;
  /** Bezier ease handles (0..1) for the outgoing segment: [x1,y1,x2,y2]. */
  ease?: [number, number, number, number];
  /** Focus keys (focusDistance tracks) only: what the key focuses on, see camera/FocusAnimation. */
  focus?: FocusKeyMeta;
}

/**
 * Extra data of a focus key. With a target, the key's distance is not a number stored in the
 * key: it is measured at every evaluated frame, from the camera to the target where both are at
 * that frame (+ offset), so a pull lands on a moving subject. `value[0]` keeps the distance
 * measured when the key was set (used when the target no longer exists).
 */
export interface FocusKeyMeta {
  targetId?: string | null;
  /** added to the measured target distance, m (front focus < 0 < back focus) */
  offsetM?: number;
  /** focus mode of the camera when keyed (shown while the keys drive the focus) */
  mode?: FocusMode;
  /**
   * Seconds the change into this key takes, ending at the key; before that the previous key
   * holds. Absent or 0 = the change takes the whole segment.
   */
  transitionS?: number;
}

export type TrackProperty =
  | 'transform'
  | 'focalLength'
  | 'focusDistance'
  | 'aperture'
  | 'lightOutput'
  | 'lightKelvin'
  | 'opacity'
  | 'sunTime'
  /** Characters: [speed m/s, distance travelled m] — drives the idle / walk / run blend (character drive recording). */
  | 'gait';

export interface Track {
  id: string;
  targetId: string;
  property: TrackProperty;
  keys: Keyframe[];
  muted: boolean;
}

export interface Marker {
  id: string;
  frame: number;
  label: string;
  color: string;
  /** If set, marker switches the active camera at this frame (shot cut). */
  cameraId: string | null;
}

export interface AudioClip {
  id: string;
  assetId: string;
  startFrame: number;
  volume: number;
  /** If set, the sound is positional, attached to this object. */
  attachToId: string | null;
  kind: 'music' | 'ambience' | 'dialogue' | 'sfx';
}

export interface Timeline {
  fps: number;
  durationFrames: number;
  tracks: Track[];
  markers: Marker[];
  audio: AudioClip[];
  loop: boolean;
  /** When true, markers with cameraId cut between cameras during playback. */
  useCameraCuts: boolean;
}

export type ShotType =
  | 'EWS'
  | 'WS'
  | 'FS'
  | 'MWS'
  | 'MS'
  | 'MCU'
  | 'CU'
  | 'ECU'
  | 'OTS'
  | 'TWO'
  | 'POV'
  | 'INSERT'
  | 'ESTABLISHING';

export interface Shot {
  id: string;
  number: string;
  sceneName: string;
  title: string;
  description: string;
  shotType: ShotType;
  cameraObjectId: string | null;
  /** Snapshot of the camera at capture time (body, lens, settings, transform). */
  camera: { data: CameraData; transform: Transform } | null;
  movement: string;
  /** Transforms of every object at capture time (continuity / blocking). */
  blocking: Record<string, Transform>;
  lighting: string;
  durationSec: number;
  fps: number;
  startFrame: number;
  endFrame: number;
  thumbnail: string | null;
  notes: string;
}

export interface SceneDoc {
  id: string;
  name: string;
  objects: Record<string, SceneObject>;
  /** Draw / hierarchy order of all object ids. */
  order: string[];
  environment: EnvironmentSettings;
  timeline: Timeline;
  shots: Shot[];
  activeCameraId: string | null;
  bookmarks: Array<{ id: string; name: string; position: Vec3T; yaw: number; pitch: number }>;
}

export type AssetType = 'model' | 'texture' | 'hdri' | 'audio' | 'splat' | 'lut' | 'animation' | 'scene';

export interface AssetLicense {
  name: string;
  url: string | null;
  attributionRequired: boolean;
  commercialUse: boolean | null;
  author: string | null;
  sourceUrl: string | null;
}

export interface AssetMeta {
  id: string;
  name: string;
  type: AssetType;
  fileName: string;
  mime: string;
  size: number;
  /** 'local' = blob stored in IndexedDB; 'remote' = loaded from `remoteUrl`. */
  storage: 'local' | 'remote';
  remoteUrl: string | null;
  /** For multi-file glTF from online providers: rewritten glTF JSON stored as blob. */
  provider: string | null;
  providerAssetId: string | null;
  license: AssetLicense;
  thumbnail: string | null;
  tags: string[];
  folder: string;
  description: string;
  favorite: boolean;
  createdAt: number;
  lastUsedAt: number;
  stats: { triangles?: number; meshes?: number; materials?: number; textures?: number; animations?: string[]; bounds?: [number, number, number]; character?: CharacterInfo } | null;
}

/**
 * A reusable set of objects saved from a scene. Root objects are stored relative to the prefab
 * pivot (centre of the roots at floor level); children keep their local transforms. Objects keep
 * their asset references, so a prefab belongs to the project that holds those assets.
 */
export interface Prefab {
  id: string;
  name: string;
  createdAt: number;
  /** Ids (inside `objects`) of the top-level objects. */
  rootIds: string[];
  objects: SceneObject[];
  thumbnail: string | null;
}

export interface ProjectDoc {
  format: 'vcs-project';
  formatVersion: 1;
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  scenes: SceneDoc[];
  activeSceneId: string;
  assets: AssetMeta[];
  prefabs?: Prefab[];
  thumbnail: string | null;
}
