import { useEffect, useState } from 'react';
import type { Draft } from 'immer';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import type { LedFxMode, LedShape, LightData, ObjectOfKind } from '@/project/types';
import { getFixture } from '@/lighting/Fixtures';
import { DEFAULT_PALETTE, LED_FX_MODES, defaultFx, fxInfo, hexToRgb, hsvToRgb, rgbToHex, rgbToHsv } from '@/lighting/LedFx';
import { ledPath } from '@/lighting/LedStrip';
import { AudioManager } from '@/audio/AudioManager';
import { Badge, ColorField, NumberField, Row, Section, Select, Slider, Toggle, cx } from '../components/ui';

type SetLight = (recipe: (d: Draft<LightData>) => void, key?: string) => void;

const SWATCHES = ['#ff2d2d', '#ff8a00', '#ffd400', '#00e05a', '#00d4ff', '#2d5bff', '#7c4dff', '#ff2df0', '#ff2d6f', '#ffffff'];

/** RGB colour controls: picker + HEX, R/G/B values, hue and saturation (HSI with the dimmer as I). */
export function LedColourControls({ obj, set }: { obj: ObjectOfKind<'light'>; set: SetLight }) {
  const d = obj.data;
  const rgb = hexToRgb(d.color);
  const [h, sat, v] = rgbToHsv(rgb);
  // keep the hue while saturation or value are at 0 (the hex alone loses it)
  const [hue, setHue] = useState(h);
  useEffect(() => {
    if (sat > 0.01 && v > 0.01) setHue(h);
  }, [h, sat, v]);
  const setRgb = (r: [number, number, number]) => set((x) => void (x.color = rgbToHex(r)), `lc-${obj.id}`);
  const setHsv = (hh: number, ss: number, vv: number) => setRgb(hsvToRgb(hh, ss, vv));
  return (
    <>
      <Row label="Colour">
        <ColorField value={d.color} onChange={(c) => set((x) => void (x.color = c), `lc-${obj.id}`)} />
      </Row>
      <Row label="RGB">
        <div className="grid grid-cols-3 gap-1">
          {(['R', 'G', 'B'] as const).map((ch, i) => (
            <NumberField
              key={ch}
              value={Math.round(rgb[i] * 255)}
              min={0}
              max={255}
              step={1}
              precision={0}
              unit={ch}
              onChange={(n) => {
                const next: [number, number, number] = [...rgb];
                next[i] = Math.max(0, Math.min(255, n)) / 255;
                setRgb(next);
              }}
            />
          ))}
        </div>
      </Row>
      <Row label="Hue">
        <div className="space-y-1">
          <div className="h-1.5 rounded" style={{ background: 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)' }} />
          <Slider value={Math.round(hue)} min={0} max={360} step={1} precision={0} unit="°" onChange={(n) => (setHue(n), setHsv(n, sat || 1, v || 1))} />
        </div>
      </Row>
      <Row label="Saturation">
        <Slider value={sat} min={0} max={1} step={0.01} onChange={(n) => setHsv(hue, n, v || 1)} />
      </Row>
      <Row label="Colour value" hint="Brightness of the colour itself; the dimmer sets the light's intensity (HSI: hue, saturation, intensity)">
        <Slider value={v} min={0} max={1} step={0.01} onChange={(n) => setHsv(hue, sat, n)} />
      </Row>
      <div className="flex flex-wrap gap-1 pl-[104px]">
        {SWATCHES.map((c) => (
          <button key={c} type="button" title={c} aria-label={`Colour ${c}`} onClick={() => set((x) => void (x.color = c))} className={cx('h-6 w-6 rounded border', d.color.toLowerCase() === c ? 'border-white' : 'border-ink-600')} style={{ background: c }} />
        ))}
      </div>
    </>
  );
}

const SHAPES: Array<{ value: LedShape['shape']; label: string }> = [
  { value: 'line', label: 'Straight run' },
  { value: 'corner', label: 'Corner (L)' },
  { value: 'rect', label: 'Rectangle loop' },
  { value: 'circle', label: 'Circle' }
];

/** Strip geometry, addressable pixels and real light count. */
export function LedStripSection({ obj, set }: { obj: ObjectOfKind<'light'>; set: SetLight }) {
  const d = obj.data;
  const led = d.led;
  const use = useLedUse();
  if (!led) return null;
  const len = ledPath(led).length;
  const setLed = (recipe: (l: Draft<LedShape>) => void, key?: string, keepOutputPerMetre = false) =>
    set((x) => {
      if (!x.led) return;
      const before = ledPath(x.led as LedShape).length;
      recipe(x.led);
      // a longer strip has more LEDs: keep the output per metre
      if (keepOutputPerMetre) x.output = Math.round((x.output * ledPath(x.led as LedShape).length) / Math.max(0.01, before));
      x.sizeM = Math.round(ledPath(x.led as LedShape).length * 100) / 100;
    }, key);
  const view = engine()?.views.get(obj.id) as { lightCount?: number } | undefined;
  const real = view?.lightCount ?? Math.min(led.lights, 8);
  return (
    <Section title="LED strip">
      <Row label="Shape">
        <Select value={led.shape} onChange={(v) => setLed((l) => void (l.shape = v), undefined, true)} options={SHAPES} />
      </Row>
      <Row label={led.shape === 'circle' ? 'Diameter' : led.shape === 'rect' ? 'Width' : led.shape === 'corner' ? 'Leg A' : 'Length'}>
        <Slider value={led.length} min={0.1} max={10} step={0.05} unit="m" onChange={(v) => setLed((l) => void (l.length = v), `led-len-${obj.id}`, true)} />
      </Row>
      {(led.shape === 'corner' || led.shape === 'rect') && (
        <Row label={led.shape === 'rect' ? 'Height' : 'Leg B'}>
          <Slider value={led.height} min={0.1} max={5} step={0.05} unit="m" onChange={(v) => setLed((l) => void (l.height = v), `led-h-${obj.id}`, true)} />
        </Row>
      )}
      {led.shape === 'line' && (
        <div className="pl-[104px]">
          <Toggle label="Vertical (runs along Y)" checked={!!led.vertical} onChange={(v) => setLed((l) => void (l.vertical = v))} />
        </div>
      )}
      <Row label="Profile">
        <Select
          value={led.profile}
          onChange={(v) => setLed((l) => void (l.profile = v))}
          options={[
            { value: 'tape', label: 'Bare tape' },
            { value: 'neon', label: 'Neon flex (diffused)' },
            { value: 'tube', label: 'Round tube' },
            { value: 'bar', label: 'Square bar / diffuser' }
          ]}
        />
      </Row>
      <Row label="Width">
        <Slider value={led.width * 1000} min={4} max={60} step={1} precision={0} unit="mm" onChange={(v) => setLed((l) => void (l.width = v / 1000), `led-w-${obj.id}`)} />
      </Row>
      <Row label="Pixels" hint="Individually addressable segments (RGBIC). 1 = the whole strip shows one colour. Rainbow and gradient run along the pixels.">
        <Slider value={led.pixels} min={1} max={120} step={1} precision={0} onChange={(v) => setLed((l) => void (l.pixels = Math.round(v)), `led-px-${obj.id}`)} />
      </Row>
      <Row label="Real lights" hint="Light components spread along the strip that actually light the scene; the glow of every pixel is emissive. More lights = smoother wash, higher GPU cost.">
        <Slider value={led.lights} min={1} max={8} step={1} precision={0} onChange={(v) => setLed((l) => void (l.lights = Math.round(v)), `led-l-${obj.id}`)} />
      </Row>
      <div className="space-y-0.5 pl-[104px] text-[10px] leading-4 text-ink-400">
        <div>
          {len.toFixed(2)} m · {Math.round(d.output / Math.max(0.1, len))} cd/m · {real} of {led.lights} real light{led.lights > 1 ? 's' : ''} active
        </div>
        {use && (
          <div className={cx(use.wanted > use.budget && 'text-amber-300')}>
            Scene LED lights: {use.used} / budget {use.budget}
            {use.wanted > use.budget ? ` (asked ${use.wanted}: shared out, raise the budget in Settings → Quality)` : ''}
          </div>
        )}
      </div>
    </Section>
  );
}

function useLedUse() {
  const [use, setUse] = useState<{ used: number; wanted: number; budget: number } | null>(null);
  const tick = useEditor((s) => s.project);
  useEffect(() => {
    const read = () => setUse(engine()?.ledLightUse() ?? null);
    read();
    const t = window.setInterval(read, 500);
    return () => clearInterval(t);
  }, [tick]);
  return use;
}

/** Animated effect: mode, speed, depth, palette, spread; music status. */
export function LedEffectSection({ obj, set }: { obj: ObjectOfKind<'light'>; set: SetLight }) {
  const d = obj.data;
  const f = getFixture(d.fixtureId);
  const fx = d.fx ?? defaultFx('static');
  const info = fxInfo(fx.mode);
  const canColour = f.rgb;
  const pixels = d.led?.pixels ?? 1;
  const [music, setMusic] = useState<'none' | 'loading' | 'ready'>('none');
  useEffect(() => {
    if (fx.mode !== 'music') return;
    const read = () => setMusic(AudioManager.musicStatus());
    read();
    const t = window.setInterval(read, 700);
    return () => clearInterval(t);
  }, [fx.mode]);
  const setFx = (recipe: (x: NonNullable<LightData['fx']>) => void, key?: string) =>
    set((x) => {
      if (!x.fx) x.fx = defaultFx('static');
      recipe(x.fx);
    }, key);
  const usesPalette = fx.mode === 'cycle' || fx.mode === 'flash' || fx.mode === 'gradient';
  const usesDepth = fx.mode === 'breathing' || fx.mode === 'pulse' || fx.mode === 'strobe' || fx.mode === 'music';
  return (
    <Section title="Effect" defaultOpen={fx.mode !== 'static' || f.category !== 'studio'}>
      <Row label="Mode">
        <Select
          value={fx.mode}
          onChange={(m: LedFxMode) =>
            set((x) => {
              const next = defaultFx(m);
              const prev = x.fx;
              x.fx = prev ? { ...next, palette: prev.palette.length ? prev.palette : next.palette, spread: prev.spread } : next;
              // colour effects show the palette / spectrum: they need the RGB colour mode
              if (fxInfo(m).colour) x.useKelvin = false;
            })
          }
          options={LED_FX_MODES.map((m) => ({ value: m.id, label: m.colour && !canColour ? `${m.label} (RGB fixtures)` : m.label }))}
        />
      </Row>
      <p className="pl-[104px] text-[10px] leading-4 text-ink-400">{info.help}</p>
      {info.colour && !canColour && <p className="pl-[104px] text-[10px] leading-4 text-amber-300">This fixture has no RGB emitters; a real {f.name} cannot show this effect.</p>}
      {info.maxSpeed > 0 && (
        <Row label="Speed" hint="Cycles per second">
          <Slider value={fx.speed} min={fx.mode === 'gradient' ? 0 : 0.02} max={info.maxSpeed} step={0.01} unit="Hz" onChange={(v) => setFx((x) => void (x.speed = v), `fx-sp-${obj.id}`)} />
        </Row>
      )}
      {usesDepth && (
        <Row label="Depth" hint="How far the level drops at the low point (1 = fully dark)">
          <Slider value={fx.depth} min={0} max={1} step={0.01} onChange={(v) => setFx((x) => void (x.depth = v), `fx-dp-${obj.id}`)} />
        </Row>
      )}
      {(fx.mode === 'rainbow' || fx.mode === 'gradient') && (
        <Row label="Spread" hint={pixels > 1 ? 'Repeats along the strip' : 'Needs an addressable strip (pixels > 1)'}>
          <Slider value={fx.spread} min={0} max={4} step={0.05} onChange={(v) => setFx((x) => void (x.spread = v), `fx-spr-${obj.id}`)} />
        </Row>
      )}
      {usesPalette && (
        <Row label="Palette">
          <div className="space-y-1">
            {fx.palette.map((c, i) => (
              <div key={i} className="flex items-center gap-1">
                <div className="min-w-0 flex-1">
                  <ColorField value={c} onChange={(v) => setFx((x) => void (x.palette[i] = v), `fx-pal-${obj.id}-${i}`)} />
                </div>
                <button type="button" aria-label="Remove colour" disabled={fx.palette.length <= 1} onClick={() => setFx((x) => void x.palette.splice(i, 1))} className="h-7 w-7 shrink-0 rounded bg-ink-800 text-ink-300 hover:bg-ink-700 disabled:opacity-40">
                  ×
                </button>
              </div>
            ))}
            <div className="flex gap-1">
              <button type="button" disabled={fx.palette.length >= 8} onClick={() => setFx((x) => void x.palette.push(DEFAULT_PALETTE[x.palette.length % DEFAULT_PALETTE.length]))} className="h-7 rounded bg-ink-800 px-2 text-[11px] text-ink-200 hover:bg-ink-700 disabled:opacity-40">
                + Colour
              </button>
              <button type="button" onClick={() => setFx((x) => void (x.palette = [...DEFAULT_PALETTE]))} className="h-7 rounded bg-ink-800 px-2 text-[11px] text-ink-200 hover:bg-ink-700">
                Reset palette
              </button>
            </div>
          </div>
        </Row>
      )}
      {fx.mode === 'strobe' && fx.speed > 3 && <p className="pl-[104px] text-[10px] leading-4 text-amber-300">Flashing above ~3 Hz can trigger photosensitive seizures; warn viewers of the final film.</p>}
      {fx.mode === 'music' && (
        <div className="pl-[104px]">
          {music === 'none' && <Badge tone="warn">No audio on the timeline: add a music clip to the audio track. Without it the light stays at its low level.</Badge>}
          {music === 'loading' && <Badge tone="info">Analysing the timeline audio…</Badge>}
          {music === 'ready' && <Badge tone="ok">Following the timeline music (scrub or play to see it)</Badge>}
        </div>
      )}
      {fx.mode !== 'static' && <p className="pl-[104px] text-[10px] leading-4 text-ink-400">Plays live in the editor; during playback and rendering it follows timeline time, so every render is identical.</p>}
    </Section>
  );
}
