import { useMemo } from 'react';
import { useEditor, useScene } from '@/app/store';
import { getEnvironment, SCULPTABLE_ENVIRONMENTS } from '@/environments/EnvironmentLibrary';
import type { TerrainBrush } from '@/app/store';
import { keySunTime } from '@/app/actions';
import { AMBIENT_SOUNDS } from '@/audio/AmbientSounds';
import { Button, ColorField, KeyButton, NumberField, Row, Section, Select, Slider, Toggle } from '../components/ui';
import { DEFAULT_GI, type EnvironmentSettings, type GiQuality } from '@/project/types';
import { engine } from '@/app/engineRef';
import type { Draft } from 'immer';

function useEnvMutate() {
  return (recipe: (e: Draft<EnvironmentSettings>) => void, key = 'env') => useEditor.getState().mutateScene((s) => recipe(s.environment), { key });
}

/** Sky, sun, weather, fog, generator parameters and ambience of the active scene. */
export function EnvironmentEditor() {
  const scene = useScene();
  const env = scene.environment;
  const preset = getEnvironment(env.presetId);
  const allAssets = useEditor((s) => s.project.assets);
  const hdris = useMemo(() => allAssets.filter((a) => a.type === 'hdri'), [allAssets]);
  const m = useEnvMutate();
  const sky = env.sky;
  return (
    <>
      <Section title={`Layout · ${preset.name}`}>
        <Row label="Seed" hint="Random seed of the procedural layout">
          <div className="flex gap-1">
            <NumberField value={env.seed} step={1} precision={0} onChange={(v) => m((e) => void (e.seed = Math.round(v)), 'env-seed')} />
            <Button size="sm" title="New random seed" onClick={() => m((e) => void (e.seed = Math.floor(Math.random() * 99999)), 'env-seed-r')}>
              Random
            </Button>
          </div>
        </Row>
        {preset.params.map((p) => (
          <Row key={p.key} label={p.label}>
            <Slider value={env.params[p.key] ?? p.default} min={p.min} max={p.max} step={p.step} onChange={(v) => m((e) => void (e.params[p.key] = v), `env-p-${p.key}`)} />
          </Row>
        ))}
        <Row label="Clear area" hint="Keeps a circular area around the origin free of generated set dressing">
          <Slider value={env.params.__clear ?? 0} min={0} max={10} step={0.1} unit="m" onChange={(v) => m((e) => void (e.params.__clear = v), 'env-clear')} />
        </Row>
        <Row label="Ground tint">
          <div className="flex items-center gap-1">
            <Toggle checked={env.groundColor !== null} onChange={(v) => m((e) => void (e.groundColor = v ? '#6b6b63' : null))} />
            {env.groundColor && <ColorField value={env.groundColor} onChange={(v) => m((e) => void (e.groundColor = v), 'env-ground')} />}
          </div>
        </Row>
      </Section>

      <TerrainSection />

      <Section title="Sky & sun">
        <Row label="Sky">
          <Select
            value={sky.mode}
            onChange={(v) => m((e) => void (e.sky.mode = v))}
            options={[
              { value: 'dynamic', label: 'Physical sky (dynamic)' },
              { value: 'hdri', label: 'HDRI environment' },
              { value: 'color', label: 'Solid colour (studio)' }
            ]}
          />
        </Row>
        {sky.mode === 'color' && (
          <Row label="Colour">
            <ColorField value={sky.color} onChange={(v) => m((e) => void (e.sky.color = v), 'env-skycol')} />
          </Row>
        )}
        {sky.mode === 'hdri' && (
          <>
            <Row label="HDRI">
              <Select value={sky.hdriAssetId ?? ''} onChange={(v) => m((e) => void (e.sky.hdriAssetId = v || null))} options={[{ value: '', label: hdris.length ? '— choose —' : 'Import or download an HDRI first' }, ...hdris.map((h) => ({ value: h.id, label: h.name }))]} />
            </Row>
            <Row label="Rotation">
              <Slider value={sky.hdriRotation} min={0} max={360} step={1} unit="°" onChange={(v) => m((e) => void (e.sky.hdriRotation = v), 'env-hdrirot')} />
            </Row>
            <Row label="Intensity">
              <Slider value={sky.hdriIntensity} min={0} max={4} step={0.01} onChange={(v) => m((e) => void (e.sky.hdriIntensity = v), 'env-hdriint')} />
            </Row>
          </>
        )}
        {sky.mode !== 'color' && (
          <>
            <Row label="Time of day" hint="Drives sun elevation/azimuth (simplified solar path, not geolocated)">
              <div className="flex items-center gap-1">
                <Toggle checked={sky.useTimeOfDay} onChange={(v) => m((e) => void (e.sky.useTimeOfDay = v))} />
                {sky.useTimeOfDay && <KeyButton onClick={() => keySunTime(sky.timeOfDay)} title="Key time of day at current frame" />}
              </div>
            </Row>
            {sky.useTimeOfDay ? (
              <Row label="Hour">
                <Slider value={sky.timeOfDay} min={0} max={24} step={0.05} precision={2} unit="h" onChange={(v) => m((e) => void (e.sky.timeOfDay = v), 'env-tod')} />
              </Row>
            ) : (
              <>
                <Row label="Sun elevation">
                  <Slider value={sky.elevation} min={-20} max={90} step={0.5} unit="°" onChange={(v) => m((e) => void (e.sky.elevation = v), 'env-elev')} />
                </Row>
                <Row label="Sun azimuth">
                  <Slider value={sky.azimuth} min={0} max={360} step={1} unit="°" onChange={(v) => m((e) => void (e.sky.azimuth = v), 'env-az')} />
                </Row>
              </>
            )}
            <Row label="Sun" hint="Direct sun illuminance on a perpendicular surface. Clear-sky noon ≈ 100 000 lux">
              <NumberField value={sky.sunLux} step={1000} min={0} unit="lx" precision={0} onChange={(v) => m((e) => void (e.sky.sunLux = Math.max(0, v)), 'env-sunlux')} />
            </Row>
            <Row label="Sun shadows">
              <Toggle checked={sky.castShadows} onChange={(v) => m((e) => void (e.sky.castShadows = v))} />
            </Row>
          </>
        )}
        {sky.mode === 'dynamic' && (
          <>
            <Row label="Turbidity / haze">
              <Slider value={sky.turbidity} min={1} max={10} step={0.1} onChange={(v) => m((e) => void (e.sky.turbidity = v), 'env-turb')} />
            </Row>
            <Row label="Clouds">
              <Select
                value={sky.clouds}
                onChange={(v) => m((e) => void (e.sky.clouds = v))}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'flat', label: 'Flat layer' },
                  { value: 'volumetric', label: 'Volumetric (GPU heavy)' }
                ]}
              />
            </Row>
            {sky.clouds !== 'none' && (
              <Row label="Coverage">
                <Slider value={sky.cloudCoverage} min={0} max={1} step={0.01} onChange={(v) => m((e) => void (e.sky.cloudCoverage = v), 'env-cov')} />
              </Row>
            )}
          </>
        )}
        <Row label="Sky brightness">
          <Slider value={sky.skyBrightness} min={0} max={3} step={0.01} onChange={(v) => m((e) => void (e.sky.skyBrightness = v), 'env-skyb')} />
        </Row>
      </Section>

      <GiSection />

      <Section title="Weather & atmosphere">
        <Row label="Rain">
          <Slider value={env.weather.rain} min={0} max={1} step={0.01} onChange={(v) => m((e) => void (e.weather.rain = v), 'env-rain')} />
        </Row>
        <Row label="Snow">
          <Slider value={env.weather.snow} min={0} max={1} step={0.01} onChange={(v) => m((e) => void (e.weather.snow = v), 'env-snow')} />
        </Row>
        <Row label="Dust / haze particles">
          <Slider value={env.weather.dust} min={0} max={1} step={0.01} onChange={(v) => m((e) => void (e.weather.dust = v), 'env-dust')} />
        </Row>
        <Row label="Wind">
          <Slider value={env.weather.wind} min={0} max={1} step={0.01} onChange={(v) => m((e) => void (e.weather.wind = v), 'env-wind')} />
        </Row>
        <Row label="Fog density">
          <Slider value={env.weather.fogDensity} min={0} max={0.2} step={0.001} precision={3} onChange={(v) => m((e) => void (e.weather.fogDensity = v), 'env-fog')} />
        </Row>
        <Row label="Fog colour">
          <ColorField value={env.weather.fogColor} onChange={(v) => m((e) => void (e.weather.fogColor = v), 'env-fogc')} />
        </Row>
        <Row label="Volumetric light" hint="Engine volumetric fog with sun shafts. GPU heavy; disabled on Low/Mobile quality.">
          <Toggle checked={env.weather.volumetricFog} onChange={(v) => m((e) => void (e.weather.volumetricFog = v))} />
        </Row>
      </Section>

      <Section title="Ambience" defaultOpen={false}>
        <Row label="Sound">
          <Select value={env.ambientSound ?? ''} onChange={(v) => m((e) => void (e.ambientSound = v || null))} options={[{ value: '', label: 'None' }, ...AMBIENT_SOUNDS.map((a) => ({ value: a.id, label: a.name }))]} />
        </Row>
        <Row label="Volume">
          <Slider value={env.ambientVolume} min={0} max={1} step={0.01} onChange={(v) => m((e) => void (e.ambientVolume = v), 'env-vol')} />
        </Row>
        <p className="text-[10px] leading-4 text-ink-400">Ambiences are synthesized in the browser (Web Audio noise shaping) — placeholders for timing, not recorded location sound. Import your own audio for the timeline.</p>
      </Section>
    </>
  );
}

const BRUSH_DEFAULT: TerrainBrush = { mode: 'raise', radius: 6, strength: 0.25, plant: 'round', density: 3 };
const STRENGTH: Record<TerrainBrush['mode'], { min: number; max: number; step: number; def: number; unit?: string; hint: string }> = {
  raise: { min: 0.02, max: 2, step: 0.02, def: 0.25, unit: 'm', hint: 'Height added per dab at the brush centre' },
  lower: { min: 0.02, max: 2, step: 0.02, def: 0.25, unit: 'm', hint: 'Height removed per dab at the brush centre' },
  flatten: { min: 0.05, max: 1, step: 0.05, def: 0.5, hint: 'How far each dab pulls the ground towards the height where the stroke started' },
  smooth: { min: 0.05, max: 1, step: 0.05, def: 0.5, hint: 'How strongly each dab averages out bumps' },
  plant: { min: 0, max: 0, step: 1, def: 0, hint: '' },
  erase: { min: 0, max: 0, step: 1, def: 0, hint: '' }
};

/** Terrain sculpting and vegetation painting brushes (engine handles the strokes in the viewport). */
function TerrainSection() {
  const env = useScene().environment;
  const brush = useEditor((s) => s.terrainBrush);
  const viewMode = useEditor((s) => s.viewMode);
  const m = useEnvMutate();
  const sculptable = SCULPTABLE_ENVIRONMENTS.has(env.presetId);
  const veg = env.vegetation ?? [];
  const set = (patch: Partial<TerrainBrush>) => useEditor.setState((s) => void (s.terrainBrush = { ...(s.terrainBrush ?? BRUSH_DEFAULT), ...patch }));
  const pickMode = (mode: TerrainBrush['mode']) => {
    if (brush?.mode === mode) return useEditor.setState((s) => void (s.terrainBrush = null));
    const st = STRENGTH[mode];
    set(brush && st.def && STRENGTH[brush.mode].unit === st.unit ? { mode } : { mode, ...(st.def ? { strength: st.def } : {}) });
  };
  const modes: Array<{ id: TerrainBrush['mode']; label: string; sculpt: boolean }> = [
    { id: 'raise', label: 'Raise', sculpt: true },
    { id: 'lower', label: 'Lower', sculpt: true },
    { id: 'flatten', label: 'Flatten', sculpt: true },
    { id: 'smooth', label: 'Smooth', sculpt: true },
    { id: 'plant', label: 'Plant', sculpt: false },
    { id: 'erase', label: 'Erase plants', sculpt: false }
  ];
  const st = brush ? STRENGTH[brush.mode] : null;
  return (
    <Section title="Terrain & vegetation" defaultOpen={!!brush || env.presetId === 'open-terrain'}>
      <div className="flex flex-wrap gap-1 px-3 pb-2" role="group" aria-label="Terrain brush" data-testid="terrain-brush">
        {modes.map((md) => (
          <Button key={md.id} size="sm" variant={brush?.mode === md.id ? 'primary' : 'default'} disabled={md.sculpt && !sculptable} onClick={() => pickMode(md.id)} title={md.sculpt && !sculptable ? 'This location has no terrain to sculpt' : undefined}>
            {md.label}
          </Button>
        ))}
      </div>
      {!sculptable && <p className="px-3 pb-2 text-[10px] leading-4 text-ink-400">This location is built on flat floors, so only planting works here. Choose “Open Terrain (sculptable)” or a landscape (forest, mountain, desert, village, farm) to sculpt.</p>}
      {brush && (
        <>
          <Row label="Radius">
            <Slider value={brush.radius} min={0.5} max={30} step={0.5} unit="m" onChange={(v) => set({ radius: v })} />
          </Row>
          {st && st.max > 0 && (
            <Row label="Strength" hint={st.hint}>
              <Slider value={Math.min(st.max, Math.max(st.min, brush.strength))} min={st.min} max={st.max} step={st.step} unit={st.unit} onChange={(v) => set({ strength: v })} />
            </Row>
          )}
          {brush.mode === 'plant' && (
            <>
              <Row label="Plant">
                <Select
                  value={brush.plant}
                  onChange={(v) => set({ plant: v })}
                  options={[
                    { value: 'round', label: 'Broadleaf tree' },
                    { value: 'pine', label: 'Pine tree' },
                    { value: 'palm', label: 'Palm tree' },
                    { value: 'bush', label: 'Bush' },
                    { value: 'grass', label: 'Grass tuft' },
                    { value: 'rock', label: 'Rock' }
                  ]}
                />
              </Row>
              <Row label="Density" hint="Items tried per dab; spacing between items of the same kind is kept automatically">
                <Slider value={brush.density} min={1} max={20} step={1} precision={0} onChange={(v) => set({ density: Math.round(v) })} />
              </Row>
            </>
          )}
          <p className="px-3 pb-2 text-[10px] leading-4 text-ink-400">
            {viewMode === 'camera'
              ? 'Switch to the editor view to paint: brushes are off while looking through a camera.'
              : 'Drag on the ground in the viewport to paint (one finger on touch screens; two fingers still navigate). Right-drag or Alt-drag orbits. Each stroke is one undo step.'}
          </p>
          <div className="flex justify-end px-3 pb-2">
            <Button size="sm" onClick={() => useEditor.setState((s) => void (s.terrainBrush = null))}>
              Done
            </Button>
          </div>
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 pb-2 text-[11px] text-ink-400">
        <span data-testid="terrain-stats">
          {env.terrainEdit ? 'Sculpted' : 'Not sculpted'} · {veg.length} plant{veg.length === 1 ? '' : 's'}
        </span>
        <span className="flex gap-1">
          <Button size="sm" disabled={!env.terrainEdit} onClick={() => m((e) => void (e.terrainEdit = null), 'terrain-clear')}>
            Clear sculpt
          </Button>
          <Button size="sm" disabled={!veg.length} onClick={() => m((e) => void (e.vegetation = []), 'veg-clear')}>
            Clear plants
          </Button>
        </span>
      </div>
    </Section>
  );
}

/** Global illumination: probe bake settings and status (engine/gi). */
function GiSection() {
  const gi = useScene().environment.gi ?? DEFAULT_GI;
  const st = useEditor((s) => s.giStatus);
  const m = useEnvMutate();
  const set = (recipe: (g: NonNullable<EnvironmentSettings['gi']>) => void, key = 'env-gi') =>
    m((e) => {
      e.gi ??= { ...DEFAULT_GI };
      recipe(e.gi);
    }, key);
  const status =
    st.state === 'unsupported'
      ? 'Not supported on this device (needs half-float render targets).'
      : st.state === 'off'
        ? 'Off: ambient light is the unoccluded sky.'
        : st.state === 'baking'
          ? `Baking ${Math.round(st.progress * 100)} % · ${st.probes} probes`
          : st.state === 'waiting'
            ? 'Waiting for the scene to settle…'
            : `${st.probes} probes${st.dims ? ` (${st.dims.join(' × ')})` : ''} · baked in ${(st.bakeMs / 1000).toFixed(1)} s`;
  return (
    <Section title="Global illumination">
      <Row label="Enabled" hint="Bounce light between surfaces and sky occlusion from a baked probe grid. Re-bakes automatically when the set or lighting changes.">
        <Toggle checked={gi.enabled} onChange={(v) => set((g) => void (g.enabled = v))} />
      </Row>
      {gi.enabled && (
        <>
          <Row label="Quality" hint="Probe density and capture resolution. Low ≈ 160 probes, Medium ≈ 400, High ≈ 900.">
            <Select<GiQuality>
              value={gi.quality}
              onChange={(v) => set((g) => void (g.quality = v))}
              options={[
                { value: 'low', label: 'Low (fast, mobile)' },
                { value: 'medium', label: 'Medium' },
                { value: 'high', label: 'High' }
              ]}
            />
          </Row>
          <Row label="Bounces">
            <Slider value={gi.bounces} min={1} max={3} step={1} precision={0} onChange={(v) => set((g) => void (g.bounces = Math.round(v)), 'env-gi-b')} />
          </Row>
          <Row label="Bounce intensity" hint="1 = physically based. Lower to darken, raise to brighten indirect light.">
            <Slider value={gi.intensity} min={0} max={2} step={0.05} onChange={(v) => set((g) => void (g.intensity = v), 'env-gi-i')} />
          </Row>
          <div className="flex items-center justify-between gap-2 px-3 pb-2 text-[11px] text-ink-400">
            <span aria-live="polite">{status}</span>
            <Button size="sm" disabled={st.state === 'baking' || st.state === 'unsupported'} onClick={() => engine()?.gi.markDirty(0)}>
              Re-bake
            </Button>
          </div>
        </>
      )}
    </Section>
  );
}
