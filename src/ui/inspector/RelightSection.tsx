import { useEffect, useState } from 'react';
import { engine } from '@/app/engineRef';
import { applyRelightPreset, setEnvLighting } from '@/app/actions';
import { BAKED_CLASS_LABELS, DEFAULT_RELIGHT_CUSTOM, RELIGHT_MODE_LABELS, RELIGHT_PRESET_LABELS, defaultEnvLighting, type BakedClass, type RelightMode, type RelightPreset } from '@/lighting/EnvironmentRelight';
import type { ObjectOfKind } from '@/project/types';
import { Button, NumberField, Row, Section, Slider, Toggle, cx } from '../components/ui';

const PRESETS: RelightPreset[] = ['match', 'daylight', 'golden', 'sunset', 'night', 'studio', 'hdri', 'custom'];

/**
 * Inspector → Environment → Relighting: how an imported environment's baked lighting meets the
 * scene's lighting (Use Scene Lighting / Preserve Original / Hybrid), and one-click scene lighting
 * presets. Every change re-materials the parts live; nothing is deleted.
 */
export function RelightSection({ obj }: { obj: ObjectOfKind<'group'> }) {
  const env = obj.data.env!;
  const l = env.lighting ?? null;
  const cur = l ?? defaultEnvLighting('preserve');
  const custom = cur.custom ?? DEFAULT_RELIGHT_CUSTOM;
  // materials of the loaded parts, as the engine classified them
  const [live, setLive] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    const read = () => setLive(engine()?.environmentMaterialClasses(obj.id) ?? null);
    read();
    const t = setInterval(read, 1500);
    return () => clearInterval(t);
  }, [obj.id]);
  const counts = live ?? env.baked?.counts ?? null;
  const baked = env.baked;
  return (
    <Section title="Relighting">
      <div className="space-y-2 text-[11px]" data-testid="relight-section" data-mode={l?.mode ?? 'original'}>
        {baked && (
          <div className={cx('rounded p-1.5', baked.verdict === 'baked' ? 'bg-amber-500/10 text-amber-200' : 'bg-ink-900 text-ink-300')} data-testid="relight-report" data-verdict={baked.verdict}>
            {baked.verdict === 'baked' ? 'Baked lighting in this file.' : baked.verdict === 'possible' ? 'Possible baked lighting.' : 'No baked lighting found (PBR materials).'}
            {baked.notes.map((n) => (
              <div key={n} className="text-[10px] text-ink-300">
                • {n}
              </div>
            ))}
          </div>
        )}
        {counts && (
          <div className="flex flex-wrap gap-1">
            {(Object.keys(counts) as BakedClass[])
              .filter((c) => counts[c])
              .map((c) => (
                <span key={c} className="rounded bg-ink-800 px-1.5 py-0.5 text-ink-200">
                  {BAKED_CLASS_LABELS[c]} {counts[c]}
                </span>
              ))}
          </div>
        )}
        {!l && <div className="text-[10px] text-ink-400">Imported before relighting existed: materials are exactly as in the file. Choose a mode to relight.</div>}
        <div className="grid grid-cols-3 gap-1">
          {(Object.keys(RELIGHT_MODE_LABELS) as RelightMode[]).map((m) => (
            <button key={m} type="button" data-testid={`relight-mode-${m}`} aria-pressed={l?.mode === m} onClick={() => setEnvLighting(obj.id, { mode: m })} className={cx('rounded-md border px-1.5 py-1 text-left', l?.mode === m ? 'border-accent bg-accent/15' : 'border-ink-700 bg-ink-800 hover:bg-ink-700')}>
              {RELIGHT_MODE_LABELS[m]}
            </button>
          ))}
        </div>
        {l?.mode === 'hybrid' && (
          <Row label="Baked light" hint="Share of the file's baked light; the scene lights the rest (no double lighting)">
            <Slider value={cur.bakedStrength} min={0} max={1} onChange={(v) => setEnvLighting(obj.id, { bakedStrength: v }, `relight-s-${obj.id}`)} />
          </Row>
        )}
        {l && l.mode !== 'preserve' && (
          <Row label="Scene shadows" hint="Environment surfaces receive the shadows of the scene's lights and characters">
            <Toggle checked={cur.sceneShadows} onChange={(v) => setEnvLighting(obj.id, { sceneShadows: v })} />
          </Row>
        )}
        {l && (
          <Row label="File's own lights" hint="Lights from the original scene (KHR_lights_punctual); off avoids double lighting with the scene's">
            <Toggle checked={cur.ownLights} onChange={(v) => setEnvLighting(obj.id, { ownLights: v })} />
          </Row>
        )}
        <div className="pt-1 text-ink-300">Scene lighting preset</div>
        <div className="grid grid-cols-[repeat(auto-fill,minmax(92px,1fr))] gap-1">
          {PRESETS.map((p) => (
            <Button key={p} size="sm" variant={l?.preset === p ? 'primary' : 'default'} onClick={() => applyRelightPreset(obj.id, p)} data-testid={`relight-preset-${p}`}>
              {RELIGHT_PRESET_LABELS[p]}
            </Button>
          ))}
        </div>
        <details className="rounded border border-ink-700 p-1.5">
          <summary className="cursor-pointer text-ink-300">Custom preset</summary>
          <div className="mt-1 space-y-1">
            <Row label="Hour">
              <NumberField value={custom.hour} min={0} max={24} step={0.25} onChange={(v) => setEnvLighting(obj.id, { custom: { ...custom, hour: Math.min(24, Math.max(0, v)) } }, `relight-c-${obj.id}`)} />
            </Row>
            <Row label="Sun (lux)">
              <NumberField value={custom.sunLux} min={0} step={5000} onChange={(v) => setEnvLighting(obj.id, { custom: { ...custom, sunLux: Math.max(0, v) } }, `relight-c-${obj.id}`)} />
            </Row>
            <Row label="Ambient">
              <Slider value={custom.ambient} min={0} max={2} onChange={(v) => setEnvLighting(obj.id, { custom: { ...custom, ambient: v } }, `relight-c-${obj.id}`)} />
            </Row>
            <Row label="White bal. (K)">
              <NumberField value={custom.whiteBalanceK} min={2000} max={12000} step={100} onChange={(v) => setEnvLighting(obj.id, { custom: { ...custom, whiteBalanceK: v } }, `relight-c-${obj.id}`)} />
            </Row>
            <Row label="Exposure comp.">
              <NumberField value={custom.compensation} min={-5} max={5} step={0.1} unit="EV" onChange={(v) => setEnvLighting(obj.id, { custom: { ...custom, compensation: v } }, `relight-c-${obj.id}`)} />
            </Row>
            <Button size="sm" onClick={() => applyRelightPreset(obj.id, 'custom')}>
              Apply custom
            </Button>
          </div>
        </details>
        <p className="text-[10px] leading-4 text-ink-400">Presets change the scene's sky, sun, exposure and time of day (Studio also adds a softbox setup of real lights; HDRI uses the scene's chosen HDRI). Baked textures are never deleted — Preserve Original brings the authored look back.</p>
      </div>
    </Section>
  );
}
