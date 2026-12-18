import { useRef, useState, type ReactNode } from 'react';
import { IconButton, cx } from '../components/ui';
import type { SheetSnap } from './workspace';

const SNAPS: SheetSnap[] = ['peek', 'half', 'full'];
export const PEEK_PX = 96;

/** Heights (px) of the three snap points inside a container of height `h`. */
export function snapHeights(h: number): Record<SheetSnap, number> {
  return { peek: Math.min(PEEK_PX, h), half: Math.max(PEEK_PX + 40, Math.round(h * 0.5)), full: Math.max(PEEK_PX + 80, h - 8) };
}

/**
 * Where a released drag lands: the nearest snap point, or the next one in the direction of a
 * flick (> 0.45 px/ms); dragged well below the peek height it closes (null).
 */
export function resolveSnap(height: number, velocity: number, h: number): SheetSnap | null {
  const hs = snapHeights(h);
  if (height < hs.peek * 0.55) return null;
  if (Math.abs(velocity) > 0.45) {
    // velocity > 0 = growing
    const above = SNAPS.filter((s) => hs[s] > height + 4);
    const below = SNAPS.filter((s) => hs[s] < height - 4).reverse();
    if (velocity > 0 && above.length) return above[0];
    if (velocity < 0) return below.length ? below[0] : null;
  }
  let best: SheetSnap = 'peek';
  for (const s of SNAPS) if (Math.abs(hs[s] - height) < Math.abs(hs[best] - height)) best = s;
  return best;
}

/**
 * Bottom sheet with peek / half / full positions: drag the grabber (or the header) to resize,
 * flick to jump, drag down past the peek to close; the content scrolls inside. Positioned in
 * its parent (which must be `relative`), so it never covers the bottom navigation.
 */
export function Sheet({ title, snap, onSnap, onClose, children, actions, header, testid = 'sheet' }: { title: string; snap: SheetSnap; onSnap: (s: SheetSnap) => void; onClose: () => void; children: ReactNode; actions?: ReactNode; header?: ReactNode; testid?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const start = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('button,input,select,a')) return;
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const H = parent.clientHeight;
    const y0 = e.clientY;
    const h0 = el.getBoundingClientRect().height;
    let last = { y: e.clientY, t: performance.now() };
    let v = 0;
    let cur = h0;
    const move = (ev: PointerEvent) => {
      cur = Math.max(24, Math.min(H, h0 + (y0 - ev.clientY)));
      const now = performance.now();
      const dt = Math.max(1, now - last.t);
      v = 0.7 * v + 0.3 * ((last.y - ev.clientY) / dt);
      last = { y: ev.clientY, t: now };
      setDrag(cur);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      setDrag(null);
      if (Math.abs(cur - h0) < 3) {
        // a tap on the grabber cycles peek → half → full → half
        onSnap(snap === 'peek' ? 'half' : snap === 'half' ? 'full' : 'half');
        return;
      }
      const s = resolveSnap(cur, v, H);
      if (s) onSnap(s);
      else onClose();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const height = drag !== null ? `${drag}px` : snap === 'peek' ? `${PEEK_PX}px` : snap === 'half' ? 'max(136px, 50%)' : 'calc(100% - 8px)';
  return (
    <section
      ref={ref}
      role="dialog"
      aria-label={title}
      data-testid={testid}
      data-snap={snap}
      className={cx('pointer-events-auto absolute inset-x-0 bottom-0 z-40 flex flex-col rounded-t-2xl border-t border-ink-600 bg-ink-850 shadow-[0_-8px_30px_rgba(0,0,0,0.45)]', drag === null && 'transition-[height] duration-200 ease-out')}
      style={{ height }}
    >
      <div className="shrink-0 touch-none select-none" onPointerDown={start}>
        <div className="flex justify-center pt-1.5 pb-1" aria-hidden>
          <div className="h-1.5 w-11 rounded-full bg-ink-500" data-testid={`${testid}-grabber`} />
        </div>
        <div className="flex min-h-[40px] items-center gap-1 border-b border-ink-700 px-3 pb-1">
          <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{title}</span>
          {actions}
          <IconButton icon={snap === 'full' ? 'minimize' : 'maximize'} title={snap === 'full' ? 'Half height' : 'Full height'} onClick={() => onSnap(snap === 'full' ? 'half' : 'full')} />
          <IconButton icon="x" title="Close" onClick={onClose} />
        </div>
        {header}
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain" data-testid={`${testid}-body`}>
        {children}
      </div>
    </section>
  );
}

/** Side sheet (phone landscape, tablet): full height beside the viewport, scrollable. */
export function SideSheet({ title, side = 'right', width, onClose, children, actions, header, testid = 'side-sheet' }: { title: string; side?: 'left' | 'right'; width: number | string; onClose: () => void; children: ReactNode; actions?: ReactNode; header?: ReactNode; testid?: string }) {
  return (
    <section role="dialog" aria-label={title} data-testid={testid} style={{ width }} className={cx('pointer-events-auto absolute bottom-0 top-0 z-40 flex flex-col border-ink-600 bg-ink-850 shadow-2xl', side === 'right' ? 'right-0 border-l' : 'left-0 border-r')}>
      <div className="flex min-h-[40px] shrink-0 items-center gap-1 border-b border-ink-700 px-3">
        <span className="min-w-0 flex-1 truncate text-[14px] font-semibold">{title}</span>
        {actions}
        <IconButton icon="x" title="Close" onClick={onClose} />
      </div>
      {header}
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain" data-testid={`${testid}-body`}>
        {children}
      </div>
    </section>
  );
}

/** Chips that jump to the inspector's sections (Transform, Lens, Focus, Shadow…) inside a sheet. */
export function SectionJump({ root }: { root: () => HTMLElement | null }) {
  const [names, setNames] = useState<string[]>([]);
  const scan = () => {
    const el = root();
    if (!el) return;
    const n = [...el.querySelectorAll<HTMLElement>('[data-section]')].map((x) => x.dataset.section!).filter(Boolean);
    if (n.join('|') !== names.join('|')) setNames(n);
  };
  return (
    <div className="flex gap-1 overflow-x-auto px-2 py-1.5 [scrollbar-width:none]" onPointerEnter={scan} onFocus={scan} ref={() => void requestAnimationFrame(scan)} data-testid="section-jump">
      {names.map((n) => (
        <button
          key={n}
          type="button"
          className="chip shrink-0 rounded-full border border-ink-600 bg-ink-800 px-2.5 py-1 text-[11px] text-ink-200 active:bg-accent/30"
          onClick={() => root()?.querySelector(`[data-section="${CSS.escape(n)}"]`)?.scrollIntoView({ block: 'start', behavior: 'smooth' })}
        >
          {n}
        </button>
      ))}
    </div>
  );
}
