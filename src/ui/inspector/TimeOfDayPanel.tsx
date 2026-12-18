import { useEditor, useScene } from '@/app/store';
import { animateTimeOfDay, applyEnvPreset, keySunTime, setTimePlaying } from '@/app/actions';
import { DAY_PHASES, clockToHour, dayPhase, formatClock, viewExposure } from '@/environments/TimeOfDay';
import { sunFromTime } from '@/engine/EnvironmentManager';
import type { EnvironmentSettings, ViewExposure } from '@/project/types';
import type { Draft } from 'immer';
import { Button, KeyButton, NumberField, Row, Section, Select, Slider, Toggle, cx } from '../components/ui';

const mutate = (recipe: (e: Draft<EnvironmentSettings>) => void, key?: string) => useEditor.getState().mutateScene((s) => recipe(s.environment), { key });

const QUICK: Array<[string, number]> = [
  ['Dawn', 6],
  ['Morning', 9],
  ['Noon', 12],
  ['Afternoon', 16],
  ['Golden', 18],
  ['Night', 22]
];

const SPEEDS: Array<{ value: number; label: string }> = [
  { value: 1, label: '1 min / s' },
  { value: 5, label: '5 min / s' },
  { value: 15, label: '15 min / s' },
  { value: 60, label: '1 h / s' },
  { value: 180, label: '3 h / s' }
];

/** 24 h clock: digital readout, phase, slider with phase bands, h / min inputs, play / speed. */
function Clock() {
  const sky = useScene().environment.sky;
  const tod = useEditor((s) => s.tod);
  const on = sky.useTimeOfDay && sky.mode !== 'color';
  const h = sky.timeOfDay;
  const phase = dayPhase(h);
  const sun = sunFromTime(h);
  const hh = Math.floor(h);
  const mm = Math.round((h - hh) * 60) % 60;
  return (
    <div className="space-y-2" data-testid="tod-clock">
      <div className="flex items-center gap-2">
        <div className={cx('rounded-md border border-ink-700 bg-ink-950 px-2.5 py-1 font-mono text-[22px] leading-7 tabular-nums', on ? 'text-accent' : 'text-ink-500')} data-testid="tod-digital" aria-label="Time of day">
          {formatClock(h)}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5 text-[12px] text-ink-100">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: phase.color }} />
            <span data-testid="tod-phase">{on ? phase.label : 'Manual sun'}</span>
          </div>
          <div className="text-[10px] text-ink-400">{on ? `Sun ${sun.elevation.toFixed(0)}° high, ${sun.azimuth.toFixed(0)}° azimuth` : 'Turn on to drive the sun by the clock'}</div>
        </div>
        <Toggle checked={on} onChange={(v) => mutate((e) => {
          e.sky.useTimeOfDay = v;
          if (v && e.sky.mode === 'color') e.sky.mode = 'dynamic';
        })} />
      </div>
      {/* phase bands under the slider */}
      <div>
        <Slider value={h} min={0} max={24} step={1 / 60} precision={2} unit="h" onChange={(v) => mutate((e) => {
          e.sky.useTimeOfDay = true;
          e.sky.timeOfDay = v;
        }, 'env-tod')} />
        <div className="mt-0.5 flex h-1.5 overflow-hidden rounded-full" aria-hidden>
          {DAY_PHASES.map((p) => (
            <div key={p.id} style={{ width: `${((p.to - p.from) / 24) * 100}%`, background: p.color }} title={`${p.label} ${formatClock(p.from)}–${formatClock(p.to)}`} />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        <label className="flex items-center gap-1 text-[11px] text-ink-300">
          h
          <NumberField className="w-14" value={hh} min={0} max={23} step={1} precision={0} onChange={(v) => mutate((e) => {
            e.sky.useTimeOfDay = true;
            e.sky.timeOfDay = clockToHour(v, mm);
          }, 'env-tod')} />
        </label>
        <label className="flex items-center gap-1 text-[11px] text-ink-300">
          min
          <NumberField className="w-14" value={mm} min={0} max={59} step={1} precision={0} onChange={(v) => mutate((e) => {
            e.sky.useTimeOfDay = true;
            e.sky.timeOfDay = clockToHour(hh, v);
          }, 'env-tod')} />
        </label>
        <Button size="sm" variant={tod.playing ? 'primary' : 'default'} onClick={() => setTimePlaying(!tod.playing)} title={tod.playing ? 'Pause the clock' : 'Run the clock (the sun moves)'} className="min-h-[36px] min-w-[44px]">
          {tod.playing ? '❚❚ Pause' : '▶ Play'}
        </Button>
        <Select value={tod.speed} onChange={(v) => useEditor.setState((st) => void (st.tod.speed = Number(v)))} options={SPEEDS} className="w-24" />
        {on && <KeyButton onClick={() => keySunTime(h)} title="Key the time of day at the current frame" />}
      </div>
      <div className="grid grid-cols-3 gap-1">
        {QUICK.map(([label, hour]) => (
          <button key={label} type="button" className={cx('min-h-[32px] rounded px-1 text-[11px]', on && Math.abs(h - hour) < 0.05 ? 'bg-accent text-ink-950' : 'bg-ink-800 hover:bg-ink-700')} onClick={() => animateTimeOfDay(hour)} title={`Ease the sun to ${formatClock(hour)}`}>
            {label} {formatClock(hour)}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Viewport exposure, white balance, light levels and one-click looks. */
function Exposure() {
  const env = useScene().environment;
  const ex = viewExposure(env);
  const sky = env.sky;
  const setEx = (p: Partial<ViewExposure>, key?: string) => mutate((e) => void (e.exposure = { ...viewExposure(e as EnvironmentSettings), ...p }), key);
  return (
    <div className="space-y-1.5" data-testid="view-exposure">
      <Row label="Exposure" hint="Viewport exposure. Cine cameras use their own (Inspector → Camera)">
        <Select value={ex.mode} onChange={(v) => setEx({ mode: v })} options={[{ value: 'auto', label: 'Auto (adapts)' }, { value: 'manual', label: 'Manual EV' }]} />
      </Row>
      {ex.mode === 'manual' && (
        <Row label="EV" hint="EV100: 15 sunny day · 12 overcast · 8 bright interior · 3 street at night">
          <Slider value={ex.ev} min={-2} max={17} step={0.1} precision={1} onChange={(v) => setEx({ ev: v }, 'vx-ev')} />
        </Row>
      )}
      <Row label="EV comp">
        <Slider value={ex.compensation} min={-4} max={4} step={0.1} precision={1} unit="EV" onChange={(v) => setEx({ compensation: v }, 'vx-comp')} />
      </Row>
      <Row label="White balance" hint="Viewport white balance: lower = cooler image, higher = warmer">
        <Slider value={ex.whiteBalanceK} min={2500} max={10000} step={50} precision={0} unit="K" onChange={(v) => setEx({ whiteBalanceK: v }, 'vx-wb')} />
      </Row>
      <Row label="Ambient" hint="Sky fill / environment lighting level">
        <Slider value={ex.ambient} min={0} max={2} step={0.01} onChange={(v) => setEx({ ambient: v }, 'vx-amb')} />
      </Row>
      <Row label="Sky brightness">
        <Slider value={sky.skyBrightness} min={0} max={3} step={0.01} onChange={(v) => mutate((e) => void (e.sky.skyBrightness = v), 'env-skyb')} />
      </Row>
      {sky.mode !== 'color' && (
        <Row label="Sun intensity" hint="Direct sun illuminance; clear-sky noon ≈ 100 000 lux">
          <Slider value={sky.sunLux / 1000} min={0} max={130} step={1} precision={0} unit="klx" onChange={(v) => mutate((e) => void (e.sky.sunLux = Math.round(v * 1000)), 'env-sunlux')} />
        </Row>
      )}
      <Toggle label="Cameras follow the light (re-meter ND / ISO)" checked={ex.camerasFollow} onChange={(v) => setEx({ camerasFollow: v })} />
      <div className="grid grid-cols-2 gap-1 pt-1" data-testid="env-presets">
        <Button size="sm" onClick={() => applyEnvPreset('realistic')} title="Physical daylight: 100 klx sun, auto exposure, neutral balance" className="min-h-[36px]">
          Realistic
        </Button>
        <Button size="sm" onClick={() => applyEnvPreset('cinematic')} title="Golden hour, haze, slightly under-exposed, warm" className="min-h-[36px]">
          Cinematic
        </Button>
        <Button size="sm" onClick={() => applyEnvPreset('studio')} title="Dark studio: no sun, low ambient — your lights do the work" className="min-h-[36px]">
          Studio Lighting
        </Button>
        <Button size="sm" variant="ghost" onClick={() => applyEnvPreset('reset')} title="Sky, weather and exposure back to this location's defaults" className="min-h-[36px]">
          Reset Environment
        </Button>
      </div>
    </div>
  );
}

export function TimeOfDayPanel() {
  return (
    <Section title="Time of day & exposure">
      <Clock />
      <div className="my-2 border-t border-ink-800" />
      <Exposure />
    </Section>
  );
}
