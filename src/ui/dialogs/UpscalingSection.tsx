import { useEffect, useState } from 'react';
import type { Engine, UpscaleStatus } from '@/engine/Engine';
import type { QualitySettings, Upscaler } from '@/engine/CineView';
import { drsMode, withDrsMode, type DrsMode } from '@/engine/PerformanceManager';
import { nativeState, onNativeChange } from '@/platform/NativeBridge';
import { Select, Slider, cx } from '../components/ui';

/** Native host state (capabilities, thermal, last MetalFX run), re-rendered on host events. */
export function useNativeState() {
  const [st, setSt] = useState(nativeState);
  useEffect(() => onNativeChange(() => setSt(nativeState())), []);
  return st;
}

const UPSCALERS: Array<{ value: Upscaler; label: string }> = [
  { value: 'native', label: 'Off — native resolution (render scale ignored)' },
  { value: 'spatial', label: 'Spatial — bilinear + CAS sharpening (browser)' },
  { value: 'temporal', label: 'Temporal — TAA upscale (browser)' },
  { value: 'metalfx-spatial', label: 'Apple MetalFX Spatial (native iPad app)' },
  { value: 'metalfx-temporal', label: 'Apple MetalFX Temporal (native iPad app)' }
];

/** Upscaler quality modes: a render scale each, like the vendor upscalers name them. */
const QUALITY_MODES = [
  { value: '75', label: 'Quality (75 %)' },
  { value: '67', label: 'Balanced (67 %)' },
  { value: '50', label: 'Performance (50 %)' }
] as const;

const ACTIVE_LABEL: Record<UpscaleStatus['viewport']['active'], string> = {
  none: 'None — rendering at output resolution',
  spatial: 'Spatial — bilinear + CAS sharpening',
  temporal: 'Temporal — TAA upscale'
};

export function UpscalingSection({ e, q, apply }: { e: Engine; q: QualitySettings; apply: (p: Partial<QualitySettings>) => void }) {
  const [st, setSt] = useState<UpscaleStatus>(() => e.upscaleStatus());
  const native = useNativeState();
  useEffect(() => {
    const id = window.setInterval(() => setSt(e.upscaleStatus()), 500);
    return () => clearInterval(id);
  }, [e]);
  useEffect(() => setSt(e.upscaleStatus()), [e, q, native]);
  const up = q.upscaler ?? 'spatial';
  const mfx = st.metalfx;
  // a MetalFX choice is only selectable where the host reported the scaler; the viewport never runs it
  const disabled = (v: Upscaler) => (v === 'metalfx-spatial' ? !mfx.spatial : v === 'metalfx-temporal' ? !mfx.temporal : false);
  const mode = drsMode(q);
  const qm = QUALITY_MODES.some((m) => m.value === mode) ? mode : 'custom';
  const yes = (b: boolean) => (b ? 'yes' : 'no');
  return (
    <div className="space-y-2 rounded-lg border border-ink-700 bg-ink-900 p-3">
      <div className="font-semibold">Upscaling</div>
      <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
        <label className="block">
          Upscaling technology
          <select className="fld h-7 w-full min-w-0 rounded border border-ink-600 bg-ink-900 px-1.5 text-[12px] text-ink-100 outline-none focus:border-accent" value={up} onChange={(ev) => apply({ upscaler: ev.target.value as Upscaler })}>
            {UPSCALERS.map((o) => (
              <option key={o.value} value={o.value} disabled={disabled(o.value) && o.value !== up}>
                {o.label}
                {disabled(o.value) ? ' — unavailable' : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="block" title="Sets a fixed render scale; Render scale above offers 100 / 90 / 80 / 75 / 67 / 50 % and Auto.">
          Quality mode
          <Select
            value={qm}
            onChange={(v) => v !== 'custom' && apply(withDrsMode(q, v as DrsMode))}
            options={[...QUALITY_MODES.map((m) => ({ value: m.value as string, label: m.label })), { value: 'custom', label: mode === 'auto' ? 'Auto (adaptive render scale)' : `Custom (${Math.round(Math.min(1, q.renderScale) * 100)} %)` }]}
          />
        </label>
        <label className="block">
          Upscale sharpening ({Math.round((q.upscaleSharpness ?? 0.35) * 100)} %)
          <Slider value={q.upscaleSharpness ?? 0.35} min={0} max={1} step={0.05} onChange={(v) => apply({ upscaleSharpness: v })} />
        </label>
        <div>
          Output resolution
          <div className="mt-0.5 rounded bg-ink-950 px-1.5 py-1 font-mono text-[11px]">
            {st.viewport.outputWidth} × {st.viewport.outputHeight} px (canvas × pixel ratio, max {q.maxPixelRatio})
          </div>
        </div>
      </div>
      {up.startsWith('metalfx') && (
        <div className="rounded bg-amber-500/10 p-2 text-[11px] text-amber-200">
          MetalFX is not running on the viewport: {mfx.viewportReason} The viewport uses Spatial (bilinear + CAS).
          {up === 'metalfx-spatial' && mfx.spatial ? ' Final stills can use MetalFX Spatial from the Render dialog.' : ''}
        </div>
      )}
      <div className="rounded bg-ink-950 p-2 font-mono text-[11px] leading-relaxed" aria-label="Upscaling status">
        <div className="mb-1 font-sans text-[11px] font-semibold text-ink-300">Status (runtime)</div>
        <Row k="Mode" v={st.mode === 'native' ? 'Native iPad Mode' : 'Browser Mode'} />
        <Row k="Backend" v={st.backend === 'webgpu' ? 'WebGPU' : 'WebGL 2'} />
        <Row k="GPU" v={st.gpu + (st.gpuFamilies?.length ? ` (${st.gpuFamilies.join(', ')})` : '')} />
        <Row k="Viewport upscaler" v={ACTIVE_LABEL[st.viewport.active]} />
        <Row k="Input → output" v={`${st.viewport.inputWidth}×${st.viewport.inputHeight} → ${st.viewport.outputWidth}×${st.viewport.outputHeight}`} />
        <Row k="Render scale" v={`${Math.round(st.scale * 100)} %${(q.dynamicResolution ?? q.adaptive) && q.adaptive ? ' (Auto)' : ''}`} />
        <Row k="Sharpening" v={`${Math.round(st.viewport.sharpness * 100)} %`} />
        <Row k="MetalFX framework" v={mfx.available ? 'present' : 'unavailable'} bad={!mfx.available} />
        <Row k="MetalFX Spatial" v={mfx.spatial ? 'supported by GPU (host report)' : 'unavailable'} bad={!mfx.spatial} />
        <Row k="MetalFX Temporal" v={mfx.temporal ? 'supported by GPU (host report)' : 'unavailable'} bad={!mfx.temporal} />
        <Row k="MetalFX on viewport" v="not active" bad />
        {mfx.lastRun ? <Row k="Last MetalFX run" v={`${mfx.lastRun.executed} ${mfx.lastRun.inputWidth}×${mfx.lastRun.inputHeight} → ${mfx.lastRun.outputWidth}×${mfx.lastRun.outputHeight}${mfx.lastRun.gpuMs != null ? ` · ${mfx.lastRun.gpuMs.toFixed(1)} ms GPU` : ''} · ${new Date(mfx.lastRun.at).toLocaleTimeString()}`} /> : <Row k="Last MetalFX run" v="none" />}
        <Row k="Thermal state" v={st.thermal === 'unavailable' ? 'unavailable (no browser API)' : st.thermal + (st.lowPowerMode ? ' · Low Power Mode' : '')} bad={st.thermal === 'unavailable' || st.thermal === 'serious' || st.thermal === 'critical'} />
        {mfx.reason && <div className="mt-1 font-sans text-ink-400">{mfx.reason}</div>}
        <div className="mt-1 font-sans text-ink-500">Supported: {yes(mfx.spatial)} spatial · {yes(mfx.temporal)} temporal — read from the native host at runtime, never from these settings.</div>
      </div>
    </div>
  );
}

function Row({ k, v, bad }: { k: string; v: string; bad?: boolean }) {
  return (
    <div className="flex gap-2">
      <span className="w-36 shrink-0 text-ink-400">{k}</span>
      <span className={cx('min-w-0 break-words', bad ? 'text-ink-400' : 'text-ink-100')}>{v}</span>
    </div>
  );
}
