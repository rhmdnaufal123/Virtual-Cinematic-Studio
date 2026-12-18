import type { CaptureSettings } from '@/camera/types';
import { getCamera } from '@/camera/CameraDatabase';
import { getLens, lensMaxAperture } from '@/camera/LensDatabase';
import { getFixture } from '@/lighting/Fixtures';
import { defaultHead } from '@/lighting/MovingHead';
import { DEFAULT_POST } from '@/rendering/Looks';
import type {
  CameraData,
  CharacterData,
  EnvironmentSettings,
  LightData,
  MaterialOverride,
  ObjectKind,
  ProjectDoc,
  SceneDoc,
  SceneObject,
  Timeline,
  Transform,
  Vec3T
} from './types';
import { DEFAULT_BOKEH, DEFAULT_GI } from './types';

let counter = 0;
export function createId(prefix = 'obj'): string {
  counter = (counter + 1) % 1e6;
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${rnd}`;
}

export function transform(position: Vec3T = [0, 0, 0], rotation: Vec3T = [0, 0, 0], scale: Vec3T = [1, 1, 1]): Transform {
  return { position: [...position], rotation: [...rotation], scale: [...scale] };
}

export function defaultCapture(bodyId: string, lensId: string): CaptureSettings {
  const body = getCamera(bodyId);
  const lens = getLens(lensId);
  const m = body.sensorModes[0];
  const aspect = body.supportedAspectRatios.includes('2.39:1') ? '2.39:1' : body.supportedAspectRatios[0] ?? '16:9';
  return {
    iso: body.baseIso?.[0] ?? 800,
    shutterAngle: 180,
    shutterBySpeed: false,
    shutterSpeed: 1 / 48,
    fps: 24,
    whiteBalanceK: 5600,
    tint: 0,
    exposureCompensation: 0,
    aperture: Math.max(2.8, lensMaxAperture(lens)),
    focalLengthMm: lens.focalMinMm === lens.focalMaxMm ? lens.focalMinMm : Math.min(lens.focalMaxMm, Math.max(lens.focalMinMm, 35)),
    focusDistanceM: 3,
    aspectRatio: aspect,
    sensorModeId: m.id,
    anamorphicSqueeze: lens.anamorphicSqueeze,
    ndStops: 0,
    exposureMode: 'manual'
  };
}

export function defaultCameraData(bodyId = 'arri-alexa-mini-lf', lensId = 'zeiss-supreme-35'): CameraData {
  return {
    bodyId,
    lensId,
    settings: defaultCapture(bodyId, lensId),
    rig: 'tripod',
    showBody: true,
    accessories: { matteBox: true, followFocus: true, rails: true, topHandle: true, monitor: true, battery: true },
    optics: { dof: true, bokehQuality: 'high', dofQuality: 'auto', bokeh: { ...DEFAULT_BOKEH }, breathing: 0.25, distortion: 0, vignetting: 0.2, chromaticAberration: 0, lensFlare: false, anamorphicStreaks: 0 },
    post: { ...DEFAULT_POST },
    targetId: null,
    shake: 0,
    color: '#f5a524'
  };
}

export function defaultLightData(fixtureId = 'aputure-ls600d'): LightData {
  const f = getFixture(fixtureId);
  // outerCone / innerCone are full angles (the inspector's "Beam angle" and the fixture's beam)
  const outer = Math.min(170, f.beamAngle || 1);
  return {
    type: f.lightType,
    fixtureId,
    output: f.classOutputCd,
    dimmer: 1,
    useKelvin: !f.color,
    kelvin: f.defaultKelvin,
    color: f.color ?? '#ffffff',
    range: f.lightType === 'directional' ? 0 : f.category === 'studio' ? 30 : f.category === 'stage' ? 60 : 12,
    innerCone: Math.min(f.innerAngle, outer),
    outerCone: outer,
    // practicals and LED strips: shadow maps are costly for many small lights; switch on per light
    castShadows: f.category === 'studio',
    shadowResolution: 1024,
    shadowBias: 0.2,
    softness: f.softness,
    falloff: 'inverse-squared',
    sizeM: f.sizeM,
    diffusion: 0,
    showFixture: true,
    ...(f.led ? { led: { ...f.led } } : {}),
    ...(f.fx ? { fx: { ...f.fx, palette: [...f.fx.palette] } } : {}),
    ...(f.head ? { head: defaultHead(f.head.pan === 0 ? { size: 0 } : {}) } : {})
  };
}

export const SKIN_TONES = ['#f3d2bd', '#e7b99a', '#d29f7c', '#b07c58', '#8d5a3b', '#5f3a24', '#3f261a'];

export function defaultCharacterData(preset = 'male-adult'): CharacterData {
  return {
    preset,
    heightM: 1.78,
    build: 1,
    skinTone: SKIN_TONES[2],
    colors: { top: '#3d5a80', bottom: '#2b2d42', shoes: '#1d1d1f', hair: '#2a1b12', accent: '#e0e0e0' },
    clip: 'idle',
    clipSpeed: 1,
    clipOffset: 0,
    rootMotion: false,
    pose: {},
    headYaw: 0,
    headPitch: 0,
    expression: 'neutral',
    lookAtId: null
  };
}

export function defaultMaterial(baseColor = '#bfbfbf'): MaterialOverride {
  return {
    baseColor,
    metalness: 0,
    roughness: 0.6,
    emissive: '#000000',
    emissiveIntensity: 0,
    opacity: 1,
    alphaCutoff: 0,
    clearcoat: 0,
    clearcoatRoughness: 0.1,
    presetId: null,
    maps: {},
    tiling: [1, 1],
    offset: [0, 0],
    rotation: 0,
    normalStrength: 1,
    heightScale: 0.02,
    ior: 1.5,
    transmission: 0,
    thickness: 0
  };
}

export function defaultEnvironment(presetId = 'studio'): EnvironmentSettings {
  return {
    presetId,
    seed: 1,
    params: {},
    sky: {
      mode: 'dynamic',
      timeOfDay: 15,
      useTimeOfDay: false,
      azimuth: 135,
      elevation: 35,
      turbidity: 2,
      clouds: 'flat',
      cloudCoverage: 0.35,
      sunLux: 100000,
      skyBrightness: 1,
      hdriAssetId: null,
      hdriRotation: 0,
      hdriIntensity: 1,
      color: '#1a1d22',
      castShadows: true
    },
    weather: { rain: 0, snow: 0, dust: 0, wind: 0.2, fogDensity: 0, fogColor: '#b8c4d0', volumetricFog: false },
    groundColor: null,
    ambientSound: null,
    ambientVolume: 0.5,
    gi: { ...DEFAULT_GI }
  };
}

export function defaultTimeline(): Timeline {
  return { fps: 24, durationFrames: 240, tracks: [], markers: [], audio: [], loop: true, useCameraCuts: true };
}

export function newScene(name = 'Scene 1'): SceneDoc {
  return {
    id: createId('scene'),
    name,
    objects: {},
    order: [],
    environment: defaultEnvironment(),
    timeline: defaultTimeline(),
    shots: [],
    activeCameraId: null,
    bookmarks: []
  };
}

export function newProject(name = 'Untitled Project'): ProjectDoc {
  const scene = newScene();
  return {
    format: 'vcs-project',
    formatVersion: 1,
    id: createId('proj'),
    name,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    scenes: [scene],
    activeSceneId: scene.id,
    assets: [],
    thumbnail: null
  };
}

const KIND_NAMES: Record<ObjectKind, string> = {
  character: 'Character',
  prop: 'Prop',
  light: 'Light',
  camera: 'Camera',
  model: 'Model',
  group: 'Group',
  splat: 'Splat'
};

export function makeObject<K extends ObjectKind>(kind: K, data: Extract<SceneObject, { kind: K }>['data'], opts: Partial<Pick<SceneObject, 'name' | 'transform' | 'parentId'>> = {}): Extract<SceneObject, { kind: K }> {
  return {
    id: createId(kind),
    name: opts.name ?? KIND_NAMES[kind],
    kind,
    parentId: opts.parentId ?? null,
    transform: opts.transform ?? transform(),
    visible: true,
    locked: false,
    tags: [],
    data
  } as unknown as Extract<SceneObject, { kind: K }>;
}

/** Unique, human-friendly name within a scene ("Camera A", "Camera B"...). */
export function uniqueName(scene: SceneDoc, base: string): string {
  const names = new Set(Object.values(scene.objects).map((o) => o.name));
  if (!names.has(base)) return base;
  for (let i = 2; i < 1000; i++) {
    const n = `${base} ${i}`;
    if (!names.has(n)) return n;
  }
  return `${base} ${Date.now()}`;
}
