import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGlb } from '../src/assets/GlbWriter';
import { analyseEnvironment, type EnvGltf } from '../src/assets/EnvironmentAnalysis';
import { architectureMaterials, buildEnvironmentObjects, defaultSetup, environmentBakedReport } from '../src/assets/EnvironmentImport';
import { bakedReport, classifyMaterials, defaultEnvLighting, materialPlan, relightPresetEnv, type EnvLighting, type RelightGltf } from '../src/lighting/EnvironmentRelight';
import { defaultEnvironment } from '../src/project/defaults';
import type { AssetMeta } from '../src/project/types';

const studio = parseGlb(new Uint8Array(readFileSync(new URL('./fixtures/env-studio.glb', import.meta.url)))).json as unknown as EnvGltf & RelightGltf;

/** The studio fixture with baked lighting like a Sketchfab download: unlit floor, wall lightmap, a glowing vase, a lamp light. */
function bakedStudio(): EnvGltf & RelightGltf {
  const j = structuredClone(studio) as EnvGltf & RelightGltf & { extensionsUsed?: string[] };
  j.materials![0].extensions = { KHR_materials_unlit: {} };
  j.materials![1].emissiveTexture = { index: 0 };
  j.materials![1].emissiveFactor = [0.8, 0.8, 0.8];
  j.materials![4].emissiveFactor = [1, 0.6, 0.2];
  j.extensionsUsed = ['KHR_materials_unlit', 'KHR_lights_punctual'];
  j.extensions = { KHR_lights_punctual: { lights: [{ type: 'point', intensity: 20 }] } };
  return j;
}

describe('baked lighting detection', () => {
  it('finds nothing baked in plain PBR materials', () => {
    const r = bakedReport(studio);
    expect(r.verdict).toBe('none');
    expect(r.counts.lit).toBe(5);
  });

  it('classifies unlit, lightmap-in-emissive (on architecture), emitters and file lights', () => {
    const j = bakedStudio();
    const a = analyseEnvironment(j);
    const arch = architectureMaterials(j as never, a);
    expect(arch.has(0)).toBe(true); // floor
    expect(arch.has(1)).toBe(true); // walls / ceiling
    const c = classifyMaterials(j, arch);
    expect(c[0]).toBe('unlit-baked');
    expect(c[1]).toBe('emissive-baked');
    expect(c[2]).toBe('lit');
    expect(c[4]).toBe('emitter');
    const r = environmentBakedReport(j, a);
    expect(r.verdict).toBe('baked');
    expect(r.punctualLights).toBe(1);
    expect(r.notes.join(' ')).toMatch(/unlit/);
  });

  it('an emissive map off the architecture is a lamp, unless named as a bake or shared with the colour', () => {
    const j: RelightGltf = {
      materials: [
        { name: 'Screen', emissiveTexture: { index: 0 }, emissiveFactor: [1, 1, 1] },
        { name: 'Room_LM', emissiveTexture: { index: 1 }, emissiveFactor: [1, 1, 1] },
        { name: 'Prop', emissiveTexture: { index: 2 }, emissiveFactor: [1, 1, 1], pbrMetallicRoughness: { baseColorTexture: { index: 2 } } },
        { name: 'AO', occlusionTexture: { index: 3, texCoord: 1 } },
        { name: 'Wall', pbrMetallicRoughness: { baseColorTexture: { index: 4 } } },
        { name: 'Wood' },
        { name: 'Metal' }
      ],
      textures: [{ source: 0 }, { source: 1 }, { source: 2 }, { source: 3 }, { source: 4 }],
      images: [{ name: 'screen' }, { name: 'room' }, { name: 'prop' }, { name: 'ao' }, { name: 'wall_baked' }]
    };
    expect(classifyMaterials(j)).toEqual(['emitter', 'emissive-baked', 'emissive-baked', 'ao-lightmap', 'color-baked', 'lit', 'lit']);
  });

  it('most materials with emissive maps = a baked scene', () => {
    const m = { emissiveTexture: { index: 0 }, emissiveFactor: [1, 1, 1] };
    expect(classifyMaterials({ materials: [m, m, m, {}] })).toEqual(['emissive-baked', 'emissive-baked', 'emissive-baked', 'lit']);
  });
});

describe('relighting plan per mode (no double lighting, nothing deleted)', () => {
  const L = (mode: EnvLighting['mode'], extra: Partial<EnvLighting> = {}) => ({ ...defaultEnvLighting(mode), ...extra });
  it('Use Scene Lighting: unlit becomes lit with its colour as albedo, baked emissive off', () => {
    expect(materialPlan('unlit-baked', L('scene'))).toEqual({ lit: true, albedoFromEmissive: true, diffuseScale: 1, emissiveScale: 0, receiveShadows: true });
    expect(materialPlan('emissive-baked', L('scene'))).toMatchObject({ lit: true, emissiveScale: 0, diffuseScale: 1 });
    expect(materialPlan('emitter', L('scene'))).toBeNull(); // lamps keep glowing
    expect(materialPlan('lit', L('scene'))).toBeNull();
  });
  it('Preserve Original: as authored; lightmapped lit surfaces show only their baked light, no scene shadows', () => {
    expect(materialPlan('unlit-baked', L('preserve'))).toBeNull();
    expect(materialPlan('emissive-baked', L('preserve'))).toEqual({ lit: false, albedoFromEmissive: false, diffuseScale: 1, emissiveScale: 1, receiveShadows: false });
    expect(materialPlan('lit', L('preserve', { sceneShadows: false }))).toBeNull();
  });
  it('Hybrid: baked × s + lit albedo × (1 − s): one lighting in total', () => {
    for (const s of [0, 0.25, 0.5, 1]) {
      for (const cls of ['unlit-baked', 'emissive-baked'] as const) {
        const p = materialPlan(cls, L('hybrid', { bakedStrength: s }))!;
        expect(p.lit).toBe(true);
        expect(p.diffuseScale + p.emissiveScale).toBeCloseTo(1, 9);
        expect(p.emissiveScale).toBeCloseTo(s, 9);
      }
    }
  });
  it('scene shadows off applies to every material outside Preserve', () => {
    expect(materialPlan('lit', L('scene', { sceneShadows: false }))!.receiveShadows).toBe(false);
    expect(materialPlan('unlit-baked', L('hybrid', { sceneShadows: false }))!.receiveShadows).toBe(false);
  });
  it('the file’s own lights are on only in Preserve by default', () => {
    expect(defaultEnvLighting('scene').ownLights).toBe(false);
    expect(defaultEnvLighting('hybrid').ownLights).toBe(false);
    expect(defaultEnvLighting('preserve').ownLights).toBe(true);
  });
});

describe('relight presets drive the scene lighting', () => {
  const env = defaultEnvironment('studio-white');
  it('Match Scene changes nothing', () => {
    const r = relightPresetEnv('match', env);
    expect(r.env).toEqual(env);
    expect(r.hour).toBeNull();
  });
  it('Daylight / Golden Hour / Sunset / Night set a dynamic sky and the time of day', () => {
    const hours = (['daylight', 'golden', 'sunset', 'night'] as const).map((p) => {
      const r = relightPresetEnv(p, env);
      expect(r.env.sky.mode).toBe('dynamic');
      expect(r.env.sky.useTimeOfDay).toBe(true);
      return r.hour!;
    });
    expect(hours[0]).toBeLessThan(hours[1]);
    expect(hours[1]).toBeLessThan(hours[2]);
    expect(hours[2]).toBeLessThan(hours[3]);
    expect(relightPresetEnv('night', env).env.exposure!.whiteBalanceK).toBeLessThan(5000);
  });
  it('Studio adds a softbox setup of real lights; HDRI needs an HDRI', () => {
    expect(relightPresetEnv('studio', env).template).toBe('studio-softbox');
    expect(relightPresetEnv('hdri', { ...env, sky: { ...env.sky, hdriAssetId: null } }).error).toBeTruthy();
    expect(relightPresetEnv('hdri', { ...env, sky: { ...env.sky, hdriAssetId: 'hdr1' } }).env.sky.mode).toBe('hdri');
  });
  it('Custom uses the custom values', () => {
    const r = relightPresetEnv('custom', env, { hour: 7.5, sunLux: 42000, ambient: 0.4, whiteBalanceK: 5000, compensation: -1 });
    expect(r.hour).toBe(7.5);
    expect(r.env.sky.sunLux).toBe(42000);
    expect(r.env.exposure).toMatchObject({ ambient: 0.4, whiteBalanceK: 5000, compensation: -1 });
  });
});

describe('import stores the lighting mode and the report', () => {
  it('new imports default to Use Scene Lighting, with the baked report on the environment group', () => {
    const j = bakedStudio();
    const a = analyseEnvironment(j);
    const meta = { id: 'asset1', name: 'Baked studio' } as AssetMeta;
    const setup = defaultSetup(a);
    expect(setup.lighting).toBe('scene');
    const objs = buildEnvironmentObjects(meta, a, setup, [0, 0, 0], environmentBakedReport(j, a));
    const env = (objs[0].data as { env: { lighting: EnvLighting; baked: { verdict: string } } }).env;
    expect(env.lighting.mode).toBe('scene');
    expect(env.lighting.ownLights).toBe(false);
    expect(env.baked.verdict).toBe('baked');
    const p = buildEnvironmentObjects(meta, a, { ...setup, lighting: 'preserve' })[0].data as { env: { lighting: EnvLighting } };
    expect(p.env.lighting.ownLights).toBe(true);
  });
});
