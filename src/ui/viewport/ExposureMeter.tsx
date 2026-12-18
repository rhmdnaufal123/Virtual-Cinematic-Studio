import { useEffect, useRef, useState } from 'react';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import type { GateRect } from '@/engine/Engine';
import { formatShutter } from '@/camera/Optics';
import { PROPER_TOLERANCE, type MeterMode } from '@/rendering/ExposureMeter';
import { cx } from '../components/ui';

type Reading = NonNullable<ReturnType<NonNullable<ReturnType<typeof engine>>['exposureReading']>>;

const MODES: Array<{ value: MeterMode; label: string; short: string }> = [
  { value: 'evaluative', label: 'Evaluative', short: 'EVAL' },
  { value: 'center', label: 'Center weighted', short: 'CW' },
  { value: 'spot', label: 'Spot (tap the frame)', short: 'SPOT' },
  { value: 'highlight', label: 'Highlight priority', short: 'HL' }
];
const STATUS = {
  under: { label: 'Under', cls: 'bg-sky-500 text-ink-950' },
  proper: { label: 'Proper', cls: 'bg-emerald-500 text-ink-950' },
  over: { label: 'Over', cls: 'bg-red-500 text-white' }
} as const;

/** Latest meter reading, polled from the engine at 5 Hz while the meter is shown. */
function useReading(on: boolean) {
  const [r, setR] = useState<Reading | null>(null);
  useEffect(() => {
    if (!on) {
      setR(null);
      return;
    }
    const t = setInterval(() => setR(engine()?.exposureReading() ?? null), 200);
    return () => clearInterval(t);
  }, [on]);
  return r;
}

/**
 * Exposure meter over the camera view: the offset in stops from correct exposure for the metering
 * mode, read from the rendered frame (see rendering/ExposureMeter.ts), with the camera's
 * settings, the metered scene EV, the status and toggles for histogram, false colour, clip
 * warning and zebras.
 */
export function ExposureMeterOverlay({ gate }: { gate: GateRect }) {
  const overlays = useEditor((s) => s.overlays);
  const setOverlay = useEditor((s) => s.setOverlay);
  const m = useEditor((s) => s.meter);
  const setMeter = useEditor((s) => s.setMeter);
  const r = useReading(overlays.exposureMeter || overlays.histogram);
  const toggle = (k: 'histogram' | 'falseColor' | 'clipWarning' | 'zebras', label: string) => (
    <button type="button" onClick={() => setOverlay(k, !overlays[k])} className={cx('h-7 rounded px-1.5 text-[10px] font-semibold', overlays[k] ? 'bg-accent text-ink-950' : 'bg-white/10 text-white/80 hover:bg-white/20')} aria-pressed={overlays[k]} data-testid={`meter-${k}`}>
      {label}
    </button>
  );
  return (
    <>
      {m.mode === 'spot' && m.spot && overlays.exposureMeter && (
        <div className="absolute h-[9%] rounded-full border-2 border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]" style={{ left: `${(gate.x + m.spot[0] * gate.w) * 100}%`, top: `${(gate.y + m.spot[1] * gate.h) * 100}%`, aspectRatio: '1', transform: 'translate(-50%,-50%)' }} data-testid="meter-spot" />
      )}
      {overlays.exposureMeter && (
        <div className="pointer-events-auto absolute left-1/2 top-[calc(var(--vp-top,84px)+26px)] z-10 w-[min(94%,440px)] -translate-x-1/2 rounded-lg border border-white/15 bg-black/60 p-2 font-mono text-[11px] text-white backdrop-blur-sm sm:top-[calc(var(--vp-top,44px)+26px)]" data-testid="exposure-meter">
          <div className="flex items-center gap-1.5">
            <select value={m.mode} onChange={(e) => setMeter({ mode: e.target.value as MeterMode })} className="h-7 rounded bg-white/10 px-1 text-[11px] text-white" aria-label="Metering mode" data-testid="meter-mode">
              {MODES.map((x) => (
                <option key={x.value} value={x.value} className="bg-ink-900">
                  {x.label}
                </option>
              ))}
            </select>
            {m.mode === 'spot' && (
              <button type="button" onClick={() => setMeter({ picking: !m.picking })} className={cx('h-7 rounded px-1.5 text-[10px]', m.picking ? 'bg-accent text-ink-950' : 'bg-white/10 hover:bg-white/20')} data-testid="meter-pick">
                {m.picking ? 'Tap the frame…' : 'Set spot'}
              </button>
            )}
            <span className="flex-1" />
            {r ? (
              <span className={cx('rounded px-1.5 py-0.5 text-[10px] font-bold uppercase', STATUS[r.status].cls)} data-testid="meter-status">
                {STATUS[r.status].label}
              </span>
            ) : (
              <span className="text-[10px] text-white/60">measuring…</span>
            )}
          </div>
          <MeterScale offset={r?.offset ?? null} />
          {r && (
            <div className="mt-1 flex flex-wrap gap-x-2.5 gap-y-0.5 text-[10px] text-white/85" data-testid="meter-values">
              <span title="EV100 that puts the metered area at middle grey (scene, from the rendered frame)">
                Scene EV <b className="text-white">{r.evScene.toFixed(1)}</b>
              </span>
              <span title="EV100 the renderer applied (camera settings incl. ND; auto exposure when on)">Cam EV {r.evApplied.toFixed(1)}</span>
              <span>ISO {r.iso}</span>
              <span>T{r.aperture}</span>
              <span>{formatShutter(r.shutter)}</span>
              <span>ND {r.ndStops.toFixed(1)}</span>
              <span>
                Comp {r.compensation >= 0 ? '+' : ''}
                {r.compensation.toFixed(1)}
              </span>
              {r.auto && <span className="text-amber-300">AUTO</span>}
              <span className={cx(r.clipped > 1 ? 'text-red-300' : 'text-white/60')}>clip {r.clipped.toFixed(1)}%</span>
              <span className={cx(r.crushed > 5 ? 'text-sky-300' : 'text-white/60')}>black {r.crushed.toFixed(1)}%</span>
            </div>
          )}
          <div className="mt-1.5 flex gap-1">
            {toggle('histogram', 'HIST')}
            {toggle('falseColor', 'FALSE C')}
            {toggle('clipWarning', 'CLIP')}
            {toggle('zebras', 'ZEBRA')}
            <span className="flex-1" />
            <button type="button" onClick={() => setOverlay('exposureMeter', false)} className="h-7 rounded px-1.5 text-[10px] text-white/70 hover:bg-white/20" aria-label="Hide exposure meter">
              ✕
            </button>
          </div>
        </div>
      )}
      {overlays.histogram && <Histogram r={r} />}
      {overlays.falseColor && <FalseColorLegend />}
    </>
  );
}

/** −3 … +3 EV scale with 1/3-stop ticks, the proper band and the needle. */
function MeterScale({ offset }: { offset: number | null }) {
  const pos = (v: number) => `${((Math.max(-3, Math.min(3, v)) + 3) / 6) * 100}%`;
  const off = offset ?? 0;
  const colour = offset == null ? 'bg-white/50' : off > PROPER_TOLERANCE ? 'bg-red-400' : off < -PROPER_TOLERANCE ? 'bg-sky-400' : 'bg-emerald-400';
  return (
    <div className="mt-2" aria-label={offset == null ? 'Exposure: measuring' : `Exposure ${off >= 0 ? '+' : ''}${off.toFixed(1)} EV`} role="meter" aria-valuemin={-3} aria-valuemax={3} aria-valuenow={offset ?? undefined}>
      <div className="relative h-4">
        <div className="absolute inset-x-0 top-1.5 h-1 rounded bg-gradient-to-r from-sky-600 via-white/30 to-red-600" />
        <div className="absolute top-1 h-2 rounded bg-emerald-500/60" style={{ left: pos(-PROPER_TOLERANCE), width: `${(PROPER_TOLERANCE / 3) * 50}%` }} />
        {Array.from({ length: 19 }, (_, i) => -3 + i / 3).map((v) => (
          <div key={v} className={cx('absolute top-0 w-px bg-white/70', Math.abs(v - Math.round(v)) < 1e-6 ? 'h-4' : 'h-2 top-1')} style={{ left: pos(v) }} />
        ))}
        {offset != null && <div className={cx('absolute -top-0.5 h-5 w-1 -translate-x-1/2 rounded shadow', colour)} style={{ left: pos(off) }} data-testid="meter-needle" />}
        {offset != null && off < -3 && <span className="absolute -left-3 -top-0.5 text-sky-300">◀</span>}
        {offset != null && off > 3 && <span className="absolute -right-3 -top-0.5 text-red-300">▶</span>}
      </div>
      <div className="relative mt-0.5 h-3 text-[9px] text-white/70">
        {[-3, -2, -1, 0, 1, 2, 3].map((v) => (
          <span key={v} className="absolute -translate-x-1/2" style={{ left: pos(v) }}>
            {v > 0 ? `+${v}` : v}
          </span>
        ))}
      </div>
      <div className="text-center text-[12px] font-bold tabular-nums" data-testid="meter-offset">
        {offset == null ? '—' : `${off >= 0 ? '+' : ''}${off.toFixed(1)} EV`}
      </div>
    </div>
  );
}

/** Luminance and RGB histograms of the displayed frame (inside the gate). */
function Histogram({ r }: { r: Reading | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    const ctx = c?.getContext('2d');
    if (!c || !ctx) return;
    ctx.clearRect(0, 0, c.width, c.height);
    if (!r) return;
    const { l, r: R, g: G, b: B } = r.hist;
    // sqrt scale so small populations stay visible; the tallest bin fills the height
    let max = 1;
    for (const a of [l, R, G, B]) for (const v of a) max = Math.max(max, v);
    const draw = (a: Uint16Array, style: string, fill: boolean) => {
      const bw = c.width / a.length;
      ctx.beginPath();
      ctx.moveTo(0, c.height);
      a.forEach((v, i) => ctx.lineTo((i + 0.5) * bw, c.height - Math.sqrt(v / max) * (c.height - 2)));
      ctx.lineTo(c.width, c.height);
      if (fill) {
        ctx.fillStyle = style;
        ctx.fill();
      } else {
        ctx.strokeStyle = style;
        ctx.stroke();
      }
    };
    ctx.globalCompositeOperation = 'lighter';
    draw(R, 'rgba(255,60,60,0.55)', true);
    draw(G, 'rgba(60,255,90,0.55)', true);
    draw(B, 'rgba(70,120,255,0.55)', true);
    ctx.globalCompositeOperation = 'source-over';
    ctx.lineWidth = 1.5;
    draw(l, 'rgba(255,255,255,0.95)', false);
  }, [r]);
  return (
    <div className="absolute bottom-8 left-2 rounded-md border border-white/15 bg-black/60 p-1" data-testid="histogram">
      <canvas ref={ref} width={192} height={72} className="block h-[72px] w-[192px]" />
      <div className="flex justify-between px-0.5 font-mono text-[9px] text-white/60">
        <span>0</span>
        <span>{r ? 'luma + RGB' : 'measuring…'}</span>
        <span>100%</span>
      </div>
    </div>
  );
}

function FalseColorLegend() {
  const bands: Array<[string, string]> = [
    ['#8000a0', '<2.5%'],
    ['#0040ff', '2.5–4'],
    ['#1ad933', '38–42 grey'],
    ['#ff73b3', '52–56'],
    ['#ffe600', '97–99'],
    ['#ff0000', '≥99 clip']
  ];
  return (
    <div className="absolute bottom-8 right-2 flex flex-col gap-0.5 rounded bg-black/60 p-1 font-mono text-[9px] text-white/85" data-testid="false-color-legend">
      {bands.map(([c, l]) => (
        <span key={l} className="flex items-center gap-1">
          <span className="inline-block h-2 w-3 rounded-sm" style={{ background: c }} />
          {l}
        </span>
      ))}
    </div>
  );
}

/**
 * Small viewfinder-style meter, like the exposure level scale in a cinema / stills camera's
 * info line: −3 · · 2 · · 1 · · 0 · · 1 · · 2 · · +3 with a pointer at the metered offset. Same
 * reading as the full meter (the rendered frame, metering mode from the meter settings), so it
 * moves with the lights, the environment and the camera's ISO / shutter / T-stop / ND. Shows no
 * pointer while there is no fresh reading for this camera, never a made-up value. Tap → the full
 * Exposure meter panel.
 */
export function MiniExposureMeter({ cameraId }: { cameraId: string }) {
  const mode = useEditor((s) => s.meter.mode);
  const setOverlay = useEditor((s) => s.setOverlay);
  const r = useReading(true);
  const fresh = r && r.cameraId === cameraId && r.ageMs < 3000 ? r : null;
  const off = fresh ? fresh.offset : null;
  const W = 150;
  const pad = 8;
  const x = (v: number) => pad + ((Math.max(-3, Math.min(3, v)) + 3) / 6) * (W - 2 * pad);
  const short = MODES.find((m) => m.value === mode)?.short ?? 'EVAL';
  const label = off == null ? 'Exposure meter: measuring' : `Exposure ${off >= 0 ? '+' : ''}${off.toFixed(1)} EV (${short}${fresh!.auto ? ', auto exposure' : ''}) — open the exposure meter`;
  const tone = off == null ? 'text-white/60' : off > PROPER_TOLERANCE ? 'text-red-300' : off < -PROPER_TOLERANCE ? 'text-sky-300' : 'text-white';
  return (
    <button
      type="button"
      onClick={() => setOverlay('exposureMeter', true)}
      className="pointer-events-auto inline-flex items-center gap-1.5 rounded px-0.5 align-middle hover:bg-white/10"
      title={label}
      aria-label={label}
      data-testid="meter-mini"
      data-offset={off == null ? '' : off.toFixed(2)}
      data-status={fresh?.status ?? 'none'}
    >
      <span className="text-[9px] text-white/70">{fresh?.auto ? 'AE' : 'MM'}</span>
      <svg width={W} height={22} viewBox={`0 0 ${W} 22`} className="block overflow-visible" aria-hidden="true">
        {/* numbers: −3 2 1 0 1 2 +3, like the camera scale */}
        {[-3, -2, -1, 0, 1, 2, 3].map((v) => (
          <text key={v} x={x(v)} y={8} textAnchor="middle" fontSize={8} fill="white" fillOpacity={0.9}>
            {v === -3 ? '-3' : v === 3 ? '+3' : Math.abs(v)}
          </text>
        ))}
        {/* 1/3-stop ticks, whole stops taller */}
        {Array.from({ length: 19 }, (_, i) => -3 + i / 3).map((v) => {
          const whole = Math.abs(v - Math.round(v)) < 1e-6;
          return <line key={v} x1={x(v)} x2={x(v)} y1={whole ? 10 : 11.5} y2={14} stroke="white" strokeOpacity={whole ? 0.9 : 0.6} strokeWidth={1} />;
        })}
        <line x1={x(-3)} x2={x(3)} y1={14} y2={14} stroke="white" strokeOpacity={0.6} strokeWidth={1} />
        {off != null && Math.abs(off) <= 3 && <path d={`M ${x(off)} 15 l -3.5 6 h 7 z`} fill="white" data-testid="meter-mini-pointer" />}
        {off != null && off < -3 && <path d={`M ${x(-3) - 6} 18 l 5 -3.5 v 7 z`} fill="#7dd3fc" className="animate-pulse" />}
        {off != null && off > 3 && <path d={`M ${x(3) + 6} 18 l -5 -3.5 v 7 z`} fill="#fca5a5" className="animate-pulse" />}
      </svg>
      <span className={cx('w-[34px] text-right text-[10px] tabular-nums', tone)} data-testid="meter-mini-value">
        {off == null ? '—' : `${off >= 0 ? '+' : ''}${off.toFixed(1)}`}
      </span>
    </button>
  );
}
