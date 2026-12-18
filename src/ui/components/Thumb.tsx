import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ThumbKind } from '@/engine/Thumbnails';
import { cachedThumbnail, requestThumbnail } from '@/app/thumbnails';
import { cx } from './ui';

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const o = getComputedStyle(p).overflowY;
    if (o === 'auto' || o === 'scroll') return p;
  }
  return null;
}

/**
 * Lazily rendered 3D thumbnail: requested only once the element is near the visible area,
 * shown with a fade when ready; `fallback` (a colour swatch, icon…) stays until then or if the
 * render fails.
 */
export function Thumb({ kind, id, size = 192, className, fallback, priority = false }: { kind: ThumbKind; id: string; size?: number; className?: string; fallback?: ReactNode; priority?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(() => cachedThumbnail(kind, id, size));
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (url) return;
    const el = ref.current;
    if (!el) return;
    let visible = false;
    let cancel: (() => void) | null = null;
    let alive = true;
    const io = new IntersectionObserver(
      (entries) => {
        visible = entries.some((e) => e.isIntersecting);
        if (visible && !cancel) cancel = requestThumbnail(kind, id, size, (u) => alive && u && setUrl(u), () => visible && alive, priority);
      },
      // the nearest scrolling ancestor is the root, so cards just below its fold are prefetched
      // (a viewport root would not see past the panel's clipping)
      { root: scrollParent(el), rootMargin: '240px' }
    );
    io.observe(el);
    return () => {
      alive = false;
      io.disconnect();
      cancel?.();
    };
  }, [kind, id, size, url, priority]);
  return (
    <div ref={ref} className={cx('relative overflow-hidden bg-ink-900', className)} data-thumb={url ? 'ready' : 'pending'}>
      {(!url || !loaded) && <div className="absolute inset-0">{fallback}</div>}
      {url && <img src={url} alt="" draggable={false} onLoad={() => setLoaded(true)} className={cx('absolute inset-0 h-full w-full object-cover transition-opacity duration-300', loaded ? 'opacity-100' : 'opacity-0')} />}
    </div>
  );
}

/**
 * Larger preview with details, beside an anchor element: opens on mouse hover (after a short
 * delay) or with the card's info button (touch). Closes on leave, outside tap or Escape.
 */
export function PreviewPopover({ anchor, open, onClose, kind, id, title, children }: { anchor: HTMLElement | null; open: boolean; onClose: () => void; kind: ThumbKind; id: string; title: string; children?: ReactNode }) {
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const r = anchor.getBoundingClientRect();
    const w = 288;
    const h = panel.current?.offsetHeight ?? 420;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // beside the card (the library is on the left), or below it on narrow screens
    let left = r.right + 10;
    let top = Math.min(Math.max(8, r.top - 20), vh - h - 8);
    if (left + w > vw - 8) {
      left = Math.min(Math.max(8, r.left), vw - w - 8);
      top = r.bottom + 8 + h > vh ? Math.max(8, r.top - h - 8) : r.bottom + 8;
    }
    setPos({ left, top });
  }, [open, anchor]);
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (panel.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    window.addEventListener('keydown', key);
    window.addEventListener('pointerdown', down, true);
    return () => {
      window.removeEventListener('keydown', key);
      window.removeEventListener('pointerdown', down, true);
    };
  }, [open, onClose, anchor]);
  if (!open) return null;
  return createPortal(
    <div ref={panel} role="dialog" aria-label={`${title} preview`} data-testid="thumb-preview" className="fixed z-[80] w-72 overflow-hidden rounded-xl border border-ink-600 bg-ink-850 shadow-2xl" style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}>
      <Thumb kind={kind} id={id} size={384} priority className="aspect-square w-full" fallback={<div className="grid h-full place-items-center text-[11px] text-ink-400">Rendering preview…</div>} />
      <div className="space-y-1.5 p-3">
        <div className="text-[13px] font-semibold text-ink-100">{title}</div>
        {children}
      </div>
    </div>,
    document.body
  );
}

/** Two-column spec list for preview cards. */
export function SpecList({ rows }: { rows: Array<[string, ReactNode] | null | false | undefined | ""> }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[11px]">
      {rows.filter(Boolean).map((r) => {
        const [k, v] = r as [string, ReactNode];
        return (
          <div key={k} className="contents">
            <dt className="text-ink-400">{k}</dt>
            <dd className="text-ink-100">{v}</dd>
          </div>
        );
      })}
    </dl>
  );
}
