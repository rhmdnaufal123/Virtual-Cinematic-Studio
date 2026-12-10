import { useMemo } from 'react';
import { useEditor, useScene } from '@/app/store';
import { getEnvironment } from '@/environments/EnvironmentLibrary';
import { keySunTime } from '@/app/actions';
import { AMBIENT_SOUNDS } from '@/audio/AmbientSounds';
import { Button, ColorField, KeyButton, NumberField, Row, Section, Select, Slider, Toggle } from '../components/ui';
import type { EnvironmentSettings } from '@/project/types';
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
