import { useMemo, useRef } from 'react';
import { localFraction } from '../components/zoom';
import { useEditor, useScene } from '@/app/store';
import { engine } from '@/app/engineRef';
import { easeFor, DEFAULT_EASE } from '@/animation/Interpolation';
import { sampleFocusCurve } from '@/camera/FocusAnimation';
import { formatDistance } from '@/camera/Optics';
import type { Interpolation } from '@/project/types';

type Handles = [number, number, number, number];

/**
 * Ease curve of a focus move (0 → 1 over the pull), with the two Bezier handles draggable.
 * Dragging a handle switches the curve to Bezier. Values are what the evaluator uses.
 */
export function EaseCurveEditor({ interp, ease, onChange, testid = 'ease-curve' }: { interp: Interpolation; ease?: Handles; onChange?: (h: Handles) => void; testid?: string }) {
  const svg = useRef<SVGSVGElement>(null);
  const W = 160;
  const H = 96;
  const pad = 10;
  const h = ease ?? DEFAULT_EASE;
  const X = (x: number) => pad + x * (W - 2 * pad);
  const Y = (y: number) => H - pad - y * (H - 2 * pad);
  const pts: string[] = [];
  for (let i = 0; i <= 40; i++) {
    const u = i / 40;
    const y = interp === 'step' ? (u < 1 ? 0 : 1) : easeFor(interp, u, h) ?? u * u * (3 - 2 * u);
    pts.push(`${X(u).toFixed(1)},${Y(y).toFixed(1)}`);
  }
  const drag = (idx: 0 | 1) => (e: React.PointerEvent) => {
    if (!onChange) return;
    e.preventDefault();
    const el = svg.current!;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      const { fx, fy } = localFraction(el, ev.clientX, ev.clientY);
      const x = Math.min(1, Math.max(0, fx * (W / (W - 2 * pad)) - pad / (W - 2 * pad)));
      const y = Math.min(1.5, Math.max(-0.5, (H - pad - fy * H) / (H - 2 * pad)));
      const n: Handles = [...h];
      n[idx * 2] = Math.round(x * 100) / 100;
      n[idx * 2 + 1] = Math.round(y * 100) / 100;
      onChange(n);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };
  const showHandles = interp === 'bezier' || !!onChange;
  return (
    <svg ref={svg} viewBox={`0 0 ${W} ${H}`} className="h-24 w-40 touch-none rounded border border-ink-700 bg-ink-900" data-testid={testid} data-interp={interp} aria-label={`Focus ease curve: ${interp}`}>
      <rect x={X(0)} y={Y(1)} width={X(1) - X(0)} height={Y(0) - Y(1)} fill="none" stroke="rgba(255,255,255,0.08)" />
      <polyline points={pts.join(' ')} fill="none" stroke="#38bdf8" strokeWidth="1.6" />
      {showHandles && (
        <g>
          <line x1={X(0)} y1={Y(0)} x2={X(h[0])} y2={Y(h[1])} stroke="rgba(245,165,36,0.6)" />
          <line x1={X(1)} y1={Y(1)} x2={X(h[2])} y2={Y(h[3])} stroke="rgba(245,165,36,0.6)" />
          {([0, 1] as const).map((i) => (
            <circle key={i} cx={X(h[i * 2])} cy={Y(h[i * 2 + 1])} r={onChange ? 6 : 3} fill="#f5a524" className={onChange ? 'cursor-grab' : undefined} onPointerDown={drag(i)} data-testid={`${testid}-handle-${i}`} />
          ))}
        </g>
      )}
      <text x={X(0)} y={H - 1} fontSize="7" fill="rgba(255,255,255,0.4)">
        A
      </text>
      <text x={X(1) - 4} y={H - 1} fontSize="7" fill="rgba(255,255,255,0.4)">
        B
      </text>
    </svg>
  );
}

/**
 * The camera's animated focus over its keyed range, as the evaluator computes it: target keys
 * are measured with the camera and the target where they are at each sampled frame. Vertical axis
 * in focus-ring space (1/distance, near at the top). Tap / drag scrubs the playhead.
 */
export function FocusTrackCurve({ camId }: { camId: string }) {
  const tl = useScene().timeline;
  const track = tl.tracks.find((t) => t.targetId === camId && t.property === 'focusDistance' && t.keys.length);
  const frame = useEditor((s) => s.playback.frame);
  const samples = useMemo(() => {
    if (!track) return [];
    const eng = engine();
    return sampleFocusCurve(track, (f) => ({ fps: tl.fps, measure: (tid) => eng?.focusDistanceTo(camId, tid, f) ?? null }), 72);
    // tracks of other objects move targets too: resample when the timeline changes
  }, [track, tl, camId]);
  const svg = useRef<SVGSVGElement>(null);
  if (!track || !samples.length) return null;
  const W = 280;
  const H = 90;
  const pad = 14;
  const f0 = track.keys[0].frame;
  const f1 = Math.max(f0 + 1, track.keys[track.keys.length - 1].frame);
  const Ds = samples.map(([, d]) => 1 / d);
  const dMin = Math.min(...Ds);
  const dMax = Math.max(...Ds);
  const span = Math.max(1e-3, dMax - dMin);
  const X = (f: number) => pad + ((f - f0) / (f1 - f0)) * (W - 2 * pad);
  const Y = (D: number) => H - pad - ((D - dMin) / span) * (H - 2 * pad);
  const scrub = (e: React.PointerEvent) => {
    const { fx } = localFraction(svg.current!, e.clientX, e.clientY);
    const f = f0 + ((fx * W - pad) / (W - 2 * pad)) * (f1 - f0);
    useEditor.getState().setFrame(Math.round(Math.min(f1, Math.max(f0, f))));
  };
  return (
    <div className="space-y-0.5" data-testid="focus-track-curve">
      <div className="flex justify-between text-[10px] text-ink-400">
        <span>Animated focus · frames {f0}–{f1}</span>
        <span>
          {formatDistance(1 / dMax)} – {formatDistance(1 / dMin)}
        </span>
      </div>
      <svg
        ref={svg}
        viewBox={`0 0 ${W} ${H}`}
        className="h-[90px] w-full touch-none rounded border border-ink-700 bg-ink-900"
        onPointerDown={(e) => {
          svg.current!.setPointerCapture(e.pointerId);
          scrub(e);
        }}
        onPointerMove={(e) => e.buttons && scrub(e)}
      >
        <polyline points={samples.map(([f, d]) => `${X(f).toFixed(1)},${Y(1 / d).toFixed(1)}`).join(' ')} fill="none" stroke="#38bdf8" strokeWidth="1.6" />
        {track.keys.map((k) => {
          const s = samples.reduce((a, b) => (Math.abs(b[0] - k.frame) < Math.abs(a[0] - k.frame) ? b : a));
          return <circle key={k.frame} cx={X(k.frame)} cy={Y(1 / s[1])} r="3.5" fill={k.focus?.targetId ? '#34d399' : '#f5a524'} />;
        })}
        {frame >= f0 && frame <= f1 && <line x1={X(frame)} x2={X(frame)} y1={pad / 2} y2={H - pad / 2} stroke="rgba(255,255,255,0.6)" />}
        <text x={2} y={9} fontSize="7" fill="rgba(255,255,255,0.4)">
          near
        </text>
        <text x={2} y={H - 3} fontSize="7" fill="rgba(255,255,255,0.4)">
          far
        </text>
      </svg>
      <div className="text-[9px] text-ink-500">● orange = fixed distance key, ● green = target key (measured each frame)</div>
    </div>
  );
}
