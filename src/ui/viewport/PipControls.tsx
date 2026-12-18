import { useEffect, useState, type CSSProperties } from 'react';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import { cx } from '../components/ui';

const WIDTHS = [480, 640, 960, 1280, 1920];

/**
 * Label and settings of the PiP preview: the camera, the size it is actually rendered at (from
 * the engine, not from the setting) and the quality mode, with "reduced" shown whenever the PiP
 * renders below the Camera Preview quality.
 */
export function PipLabel({ camName, top }: { camName: string; top: boolean }) {
  const pq = useEditor((s) => s.pipQuality);
  const setPq = useEditor((s) => s.setPipQuality);
  const [st, setSt] = useState(() => engine()?.pipStatus ?? null);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setSt(engine() ? { ...engine()!.pipStatus } : null), 500);
    return () => clearInterval(t);
  }, []);
  const mode = st?.on ? st.mode : pq.mode;
  // follow the box the engine actually drew the PiP in, and sit just outside it (under a PiP at
  // the top, over one at the bottom) so the label never covers the picture; until the first PiP
  // frame it falls back to the default corner
  const box = st?.on ? st.box : undefined;
  const atTop = box ? box.y < 0.5 : top;
  const pos: CSSProperties | undefined = box
    ? atTop
      ? { right: `${(1 - box.x - box.w) * 100}%`, top: `calc(${(box.y + box.h) * 100}% + 3px)` }
      : { right: `${(1 - box.x - box.w) * 100}%`, bottom: `calc(${(1 - box.y) * 100}% + 3px)` }
    : undefined;
  return (
    <div className={cx('pointer-events-auto absolute flex max-w-[45%] items-center gap-1 font-mono text-[10px] text-white/85 [text-shadow:0_1px_2px_#000]', !box && 'right-[1.2%]', !box && (atTop ? 'top-[calc(var(--vp-top,84px)+2px)]' : 'bottom-[3%] -translate-y-1'))} style={pos} data-testid="pip-label" data-pos={atTop ? 'top' : 'bottom'}>
      <span className="truncate">PIP · {camName}</span>
      {st?.on && (
        <span className={cx('rounded px-1', st.reduced ? 'bg-amber-500/80 text-ink-950 [text-shadow:none]' : 'bg-emerald-600/70')} data-testid="pip-quality-badge" title={`Rendered at ${st.width}×${st.height} for a ${st.displayWidth}×${st.displayHeight} px PiP`}>
          {mode === 'match' ? 'MATCH' : mode === 'performance' ? 'REDUCED' : st.reduced ? `${st.width}p REDUCED` : `${st.width}×${st.height}`}
        </span>
      )}
      <button type="button" onClick={() => setOpen(!open)} className="grid h-6 w-6 place-items-center rounded bg-black/50 text-white/80 hover:bg-black/70" aria-label="PiP quality" aria-expanded={open} data-testid="pip-settings">
        ⚙
      </button>
      {open && (
        <div className={cx('absolute right-0 z-30 w-64 rounded-lg border border-white/15 bg-ink-900/95 p-2 text-[11px] text-ink-100 shadow-2xl [text-shadow:none]', atTop ? 'top-7' : 'bottom-7')} role="dialog" aria-label="PiP quality" data-testid="pip-settings-menu">
          <div className="mb-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-300">PiP quality</div>
          {(
            [
              ['match', 'Match Camera Preview', 'Same pipeline and quality as the camera view, at the PiP size'],
              ['performance', 'Performance', 'Half resolution, no TAA / SSAO, lighter DOF — shown as REDUCED'],
              ['custom', 'Custom resolution', 'Camera Preview quality at a chosen width']
            ] as const
          ).map(([m, label, hint]) => (
            <label key={m} className="flex cursor-pointer items-start gap-2 rounded px-1 py-1 font-sans hover:bg-white/5">
              <input type="radio" name="pip-mode" checked={pq.mode === m} onChange={() => setPq({ mode: m })} className="mt-0.5" data-testid={`pip-mode-${m}`} />
              <span>
                <span className="block text-ink-50">{label}</span>
                <span className="block text-[10px] text-ink-400">{hint}</span>
              </span>
            </label>
          ))}
          {pq.mode === 'custom' && (
            <select value={pq.width} onChange={(e) => setPq({ width: Number(e.target.value) })} className="mt-1 w-full rounded bg-ink-800 px-1 py-1 font-sans" aria-label="PiP width" data-testid="pip-width">
              {WIDTHS.map((w) => (
                <option key={w} value={w}>
                  {w} px wide
                </option>
              ))}
            </select>
          )}
          {st?.on && (
            <div className="mt-1.5 border-t border-white/10 pt-1 text-[10px] text-ink-300" data-testid="pip-render-size">
              Rendering {st.width}×{st.height} · shown at {st.displayWidth}×{st.displayHeight} px
            </div>
          )}
        </div>
      )}
    </div>
  );
}
