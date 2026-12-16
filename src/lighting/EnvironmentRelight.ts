/**
 * Scene-aware relighting of imported environments (Sketchfab rooms, streets, sets).
 *
 * Many downloadable environments carry their lighting baked in: unlit materials
 * (KHR_materials_unlit: the shading is painted into the colour), lightmaps in the emissive slot,
 * baked ambient occlusion on a second UV set, or punctual lights of the original scene. Lit again
 * by this app's sun, sky and lights, they get double lighting and double shadows.
 *
 * Three modes, chosen per environment (nothing is ever deleted: textures stay on the materials,
 * the source file is untouched, and switching mode restores the original material):
 * - **Use Scene Lighting** (default for new imports): baked light is switched off (unlit
 *   materials become lit with their colour texture as albedo; baked emissive at 0), the model's
 *   own lights are off; the scene's sun, sky, GI and lights light it and cast its shadows.
 * - **Preserve Original**: the baked look as authored; lit materials whose lighting is baked into
 *   the emissive slot show that light only (scene lights and shadows do not add to it); the
 *   model's own lights stay on.
 * - **Hybrid**: baked light at a chosen strength plus scene lighting at the rest
 *   (albedo × (1 − s) lit, baked × s), so the sum stays at one lighting, not two.
 *
 * Detection is from the glTF JSON only (pure).
 */
import type { EnvironmentSettings } from '@/project/types';

export type RelightMode = 'scene' | 'preserve' | 'hybrid';
export type RelightPreset = 'match' | 'daylight' | 'golden' | 'sunset' | 'night' | 'studio' | 'hdri' | 'custom';

export interface RelightCustom {
  hour: number;
  sunLux: number;
  ambient: number;
  whiteBalanceK: number;
  compensation: number;
}

export interface EnvLighting {
  mode: RelightMode;
  /** last preset applied to the scene for this environment (display) */
  preset: RelightPreset;
  /** Hybrid: share of the baked light, 0..1 */
  bakedStrength: number;
  /** environment surfaces receive the scene's shadows (Scene / Hybrid) */
  sceneShadows: boolean;
  /** the model's own punctual lights (KHR_lights_punctual): on in Preserve, else off by default */
  ownLights: boolean;
  custom?: RelightCustom;
}

export const RELIGHT_MODE_LABELS: Record<RelightMode, string> = { scene: 'Use Scene Lighting', preserve: 'Preserve Original', hybrid: 'Hybrid' };
export const RELIGHT_PRESET_LABELS: Record<RelightPreset, string> = { match: 'Match Scene', daylight: 'Daylight', golden: 'Golden Hour', sunset: 'Sunset', night: 'Night', studio: 'Studio', hdri: 'HDRI', custom: 'Custom' };
export const DEFAULT_RELIGHT_CUSTOM: RelightCustom = { hour: 10, sunLux: 80000, ambient: 1, whiteBalanceK: 6500, compensation: 0 };

export function defaultEnvLighting(mode: RelightMode = 'scene'): EnvLighting {
  return { mode, preset: 'match', bakedStrength: 0.5, sceneShadows: true, ownLights: mode === 'preserve' };
}

// ───────────────────────────── detection ─────────────────────────────

export type BakedClass = 'lit' | 'unlit-baked' | 'emissive-baked' | 'emitter' | 'ao-lightmap' | 'color-baked';

export const BAKED_CLASS_LABELS: Record<BakedClass, string> = {
  lit: 'PBR (lit)',
  'unlit-baked': 'Unlit — lighting in the colour',
  'emissive-baked': 'Lightmap in emissive',
  emitter: 'Light source (emissive)',
  'ao-lightmap': 'Baked AO (2nd UV)',
  'color-baked': 'Colour texture named baked'
};

interface TexRef {
  index: number;
  texCoord?: number;
}
export interface RelightGltf {
  materials?: Array<{
    name?: string;
    emissiveFactor?: number[];
    emissiveTexture?: TexRef;
    occlusionTexture?: TexRef;
    pbrMetallicRoughness?: { baseColorTexture?: TexRef };
    extensions?: Record<string, unknown>;
  }>;
  textures?: Array<{ source?: number; name?: string }>;
  images?: Array<{ name?: string; uri?: string }>;
  extensionsUsed?: string[];
  extensions?: { KHR_lights_punctual?: { lights?: unknown[] } };
}

const BAKE_RE = /bake|lightmap|light_map|lightmapped|(^|[^a-z])lm([^a-z]|$)|_lm|lm_|combined|lit_?map|lighting/i;

export interface BakedReport {
  materials: number;
  counts: Record<BakedClass, number>;
  punctualLights: number;
  /** none: nothing found; possible: only name hints; baked: unlit / lightmaps found */
  verdict: 'none' | 'possible' | 'baked';
  notes: string[];
}

function texName(json: RelightGltf, t?: TexRef): string {
  if (!t) return '';
  const tex = json.textures?.[t.index];
  const img = tex?.source !== undefined ? json.images?.[tex.source] : undefined;
  return `${tex?.name ?? ''} ${img?.name ?? ''} ${img?.uri ?? ''}`;
}

function sameImage(json: RelightGltf, a?: TexRef, b?: TexRef): boolean {
  if (!a || !b) return false;
  if (a.index === b.index) return true;
  const sa = json.textures?.[a.index]?.source;
  const sb = json.textures?.[b.index]?.source;
  return sa !== undefined && sa === sb;
}

/**
 * Class of every material of a glTF. `architecture`: material indices used by floors, walls and
 * ceilings (from the environment analysis) — an emissive texture there is a lightmap, not a lamp.
 */
export function classifyMaterials(json: RelightGltf, architecture: Set<number> = new Set()): BakedClass[] {
  const mats = json.materials ?? [];
  const emissiveTextured = mats.filter((m) => m.emissiveTexture && Math.max(...(m.emissiveFactor ?? [0, 0, 0])) > 0).length;
  // most materials carrying an emissive map = a baked scene (a few lamps / screens do not)
  const mostlyEmissive = mats.length >= 3 && emissiveTextured / mats.length >= 0.5;
  return mats.map((m, i) => {
    if (m.extensions && 'KHR_materials_unlit' in m.extensions) return 'unlit-baked';
    const ef = Math.max(...(m.emissiveFactor ?? [0, 0, 0]));
    const base = m.pbrMetallicRoughness?.baseColorTexture;
    if (m.emissiveTexture && ef > 0) {
      const named = BAKE_RE.test(`${m.name ?? ''} ${texName(json, m.emissiveTexture)}`);
      if (named || sameImage(json, m.emissiveTexture, base) || mostlyEmissive || (architecture.has(i) && ef > 0.1)) return 'emissive-baked';
      return 'emitter';
    }
    if (ef > 0) return 'emitter';
    if (m.occlusionTexture && ((m.occlusionTexture.texCoord ?? 0) >= 1 || BAKE_RE.test(texName(json, m.occlusionTexture)))) return 'ao-lightmap';
    if (base && BAKE_RE.test(`${m.name ?? ''} ${texName(json, base)}`)) return 'color-baked';
    return 'lit';
  });
}

export function bakedReport(json: RelightGltf, architecture?: Set<number>): BakedReport {
  const classes = classifyMaterials(json, architecture);
  const counts: Record<BakedClass, number> = { lit: 0, 'unlit-baked': 0, 'emissive-baked': 0, emitter: 0, 'ao-lightmap': 0, 'color-baked': 0 };
  for (const c of classes) counts[c]++;
  const punctualLights = json.extensions?.KHR_lights_punctual?.lights?.length ?? 0;
  const notes: string[] = [];
  if (counts['unlit-baked']) notes.push(`${counts['unlit-baked']} unlit material(s): their lighting is painted into the colour texture.`);
  if (counts['emissive-baked']) notes.push(`${counts['emissive-baked']} material(s) with a lightmap in the emissive slot.`);
  if (counts['ao-lightmap']) notes.push(`${counts['ao-lightmap']} material(s) with baked ambient occlusion — kept in every mode.`);
  if (counts['color-baked']) notes.push(`${counts['color-baked']} colour texture(s) named "baked": shading in them cannot be separated; scene shadows may double there.`);
  if (counts.emitter) notes.push(`${counts.emitter} emissive light source(s) (lamps, screens) — kept glowing in every mode.`);
  if (punctualLights) notes.push(`${punctualLights} light(s) from the original scene.`);
  const verdict = counts['unlit-baked'] || counts['emissive-baked'] ? 'baked' : counts['color-baked'] || counts['ao-lightmap'] || punctualLights ? 'possible' : 'none';
  return { materials: classes.length, counts, punctualLights, verdict, notes };
}

// ───────────────────────────── material plan ─────────────────────────────

/**
 * What to do with one material. null = leave the original material untouched.
 * - lit: material uses scene lighting;
 * - albedoFromEmissive: an unlit material's colour (moved to emissive by the glTF loader) goes
 *   back to albedo;
 * - diffuseScale / emissiveScale: multipliers on albedo and on the baked emissive light;
 * - receiveShadows: scene shadows on it.
 */
export interface MaterialPlan {
  lit: boolean;
  albedoFromEmissive: boolean;
  diffuseScale: number;
  emissiveScale: number;
  receiveShadows: boolean;
}

export function materialPlan(cls: BakedClass, l: EnvLighting): MaterialPlan | null {
  const s = Math.min(1, Math.max(0, l.bakedStrength));
  const shadows = l.sceneShadows;
  if (cls === 'unlit-baked') {
    if (l.mode === 'preserve') return null;
    if (l.mode === 'scene') return { lit: true, albedoFromEmissive: true, diffuseScale: 1, emissiveScale: 0, receiveShadows: shadows };
    return { lit: true, albedoFromEmissive: true, diffuseScale: 1 - s, emissiveScale: s, receiveShadows: shadows };
  }
  if (cls === 'emissive-baked') {
    if (l.mode === 'preserve') return { lit: false, albedoFromEmissive: false, diffuseScale: 1, emissiveScale: 1, receiveShadows: false };
    if (l.mode === 'scene') return { lit: true, albedoFromEmissive: false, diffuseScale: 1, emissiveScale: 0, receiveShadows: shadows };
    return { lit: true, albedoFromEmissive: false, diffuseScale: 1 - s, emissiveScale: s, receiveShadows: shadows };
  }
  // PBR, emitters, baked AO, colour-baked: lit as authored; only the shadow setting applies
  if (l.mode !== 'preserve' && !shadows) return { lit: true, albedoFromEmissive: false, diffuseScale: 1, emissiveScale: 1, receiveShadows: false };
  return null;
}

// ───────────────────────────── presets ─────────────────────────────

export interface RelightPresetResult {
  env: EnvironmentSettings;
  /** hour to ease the time of day to, or null */
  hour: number | null;
  /** lighting template to add (Studio), or null */
  template: string | null;
  error?: string;
}

/**
 * Scene lighting for a relight preset: sky, sun, exposure and time of day of the scene's
 * environment (the same settings the Environment panel edits). Match Scene changes nothing.
 */
export function relightPresetEnv(p: RelightPreset, env: EnvironmentSettings, custom: RelightCustom = DEFAULT_RELIGHT_CUSTOM): RelightPresetResult {
  const e: EnvironmentSettings = structuredClone(env);
  const ex = (patch: Partial<NonNullable<EnvironmentSettings['exposure']>>) => (e.exposure = { mode: 'auto', ev: 12, compensation: 0, whiteBalanceK: 6500, ambient: 1, camerasFollow: true, ...(e.exposure ?? {}), ...patch });
  const dyn = (patch: Partial<EnvironmentSettings['sky']>) => (e.sky = { ...e.sky, mode: 'dynamic', useTimeOfDay: true, castShadows: true, ...patch });
  switch (p) {
    case 'match':
      return { env: e, hour: null, template: null };
    case 'daylight':
      dyn({ sunLux: 100000, skyBrightness: 1, turbidity: 2.5 });
      ex({ mode: 'auto', compensation: 0, whiteBalanceK: 6500, ambient: 1 });
      return { env: e, hour: 11, template: null };
    case 'golden':
      dyn({ sunLux: 60000, skyBrightness: 0.85, turbidity: 4 });
      ex({ mode: 'auto', compensation: -0.3, whiteBalanceK: 6000, ambient: 0.8 });
      return { env: e, hour: 17.6, template: null };
    case 'sunset':
      dyn({ sunLux: 30000, skyBrightness: 0.7, turbidity: 5 });
      ex({ mode: 'auto', compensation: -0.3, whiteBalanceK: 5600, ambient: 0.7 });
      return { env: e, hour: 18.6, template: null };
    case 'night':
      dyn({ sunLux: 20000, skyBrightness: 0.5, turbidity: 2 });
      ex({ mode: 'auto', compensation: 0.3, whiteBalanceK: 4300, ambient: 0.35 });
      return { env: e, hour: 22.5, template: null };
    case 'studio':
      e.sky = { ...e.sky, mode: 'color', color: '#16181c', skyBrightness: 0.6 };
      e.weather = { ...e.weather, rain: 0, snow: 0, dust: 0, fogDensity: 0, volumetricFog: false };
      ex({ mode: 'auto', compensation: 0, whiteBalanceK: 5600, ambient: 0.6 });
      return { env: e, hour: null, template: 'studio-softbox' };
    case 'hdri':
      if (!e.sky.hdriAssetId) return { env: e, hour: null, template: null, error: 'Choose an HDRI first (Assets → HDRI), then apply HDRI again.' };
      e.sky = { ...e.sky, mode: 'hdri' };
      ex({ mode: 'auto', compensation: 0 });
      return { env: e, hour: null, template: null };
    case 'custom':
      dyn({ sunLux: custom.sunLux });
      ex({ mode: 'auto', compensation: custom.compensation, whiteBalanceK: custom.whiteBalanceK, ambient: custom.ambient });
      return { env: e, hour: custom.hour, template: null };
  }
}
