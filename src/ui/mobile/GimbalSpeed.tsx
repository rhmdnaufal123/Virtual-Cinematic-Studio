import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent as RPE, type ReactNode } from 'react';
import { navSpeed, SPEED_VALUES, useEditor, type SpeedPreset } from '@/app/store';
import { SpeedControl } from '@/ui/camera/CameraControls';
import { cx } from '@/ui/components/ui';

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Saved layout of the speed control: compact or expanded, and where it was dragged to. */
export interface GimbalSpeedLayout {
  expanded: boolean;
  /** position as a fraction of the free space (0 = left / top edge, 1 = right / bottom edge); null = default */
  pos: { fx: number; fy: number } | null;
}

const KEY = 'vcs.gimbalSpeed';
const MARGIN = 8;

export function loadLayout(): GimbalSpeedLayout {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && typeof v.expanded === 'boolean') {
      const ok = v.pos && Number.isFinite(v.pos.fx) && Number.isFinite(v.pos.fy);
      return { expanded: v.expanded, pos: ok ? { fx: Math.min(1, Math.max(0, v.pos.fx)), fy: Math.min(1, Math.max(0, v.pos.fy)) } : null };
    }
  } catch {
    /* ignore a corrupt entry */
  }
  return { expanded: false, pos: null };
}

function saveLayout(l: GimbalSpeedLayout) {
  try {
    localStorage.setItem(KEY, JSON.stringify(l));
  } catch {
    /* private mode / quota: the layout just isn't remembered */
  }
}

const overlaps = (a: Rect, b: Rect) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

/**
 * Where to put a panel of size w×h at (x, y) inside bounds so it does not cover any of the zones
 * (the joysticks and their buttons): clamped to the bounds, then, if it still overlaps a zone,
 * moved to the nearest free spot above or beside that zone. Returns the top-left corner.
 */
export function placeAvoiding(x: number, y: number, w: number, h: number, bounds: { w: number; h: number }, zones: Rect[]): { x: number; y: number } {
  const clamp = (px: number, py: number) => ({
    x: Math.min(Math.max(MARGIN, px), Math.max(MARGIN, bounds.w - w - MARGIN)),
    y: Math.min(Math.max(MARGIN, py), Math.max(MARGIN, bounds.h - h - MARGIN))
  });
  let p = clamp(x, y);
  for (let pass = 0; pass < 4; pass++) {
    const hit = zones.find((z) => overlaps({ ...p, w, h }, z));
    if (!hit) return p;
    // candidate moves: above the zone, to its right, to its left; nearest free one wins
    const cands = [clamp(p.x, hit.y - h - MARGIN), clamp(hit.x + hit.w + MARGIN, p.y), clamp(hit.x - w - MARGIN, p.y)]
      .filter((c) => !zones.some((z) => overlaps({ ...c, w, h }, z)))
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
    if (!cands[0]) break;
    p = cands[0];
  }
  if (!zones.some((z) => overlaps({ ...p, w, h }, z))) return p;
  // crowded (small landscape phone, expanded panel): nearest free spot on a 16 px grid
  let best: { x: number; y: number } | null = null;
  let bd = Infinity;
  for (let gy = MARGIN; gy <= bounds.h - h - MARGIN; gy += 16) {
    for (let gx = MARGIN; gx <= bounds.w - w - MARGIN; gx += 16) {
      if (zones.some((z) => overlaps({ x: gx, y: gy, w, h }, z))) continue;
      const d = Math.hypot(gx - x, gy - y);
      if (d < bd) {
        bd = d;
        best = { x: gx, y: gy };
      }
    }
  }
  // nothing free at all: stay clamped; the sticks are drawn above the panel so they still work
  return best ?? clamp(x, y);
}

/** The joystick zones, from the elements marked data-joy-zone, relative to the layer. */
function joyZones(layer: HTMLElement): Rect[] {
  const L = layer.getBoundingClientRect();
  return Array.from(document.querySelectorAll<HTMLElement>('[data-joy-zone]')).map((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left - L.left, y: r.top - L.top, w: r.width, h: r.height };
  });
}

const PRESETS: Array<Exclude<SpeedPreset, 'custom'>> = ['very-slow', 'slow', 'normal', 'fast', 'very-fast'];
const PRESET_SHORT: Record<Exclude<SpeedPreset, 'custom'>, string> = { 'very-slow': 'XS', slow: 'S', normal: 'N', fast: 'F', 'very-fast': 'XF' };

/**
 * Gimbal / camera movement speed over the viewport. Compact: a small pill with the speed and
 * −/+ (a quarter-stop, ×1.25 per press). Expanded: slider + number, the presets and the reset menu.
 * Drag it by its grip anywhere in the viewport; it never settles over the joysticks, stays inside
 * the viewport when it is resized or rotated, and its place and mode are remembered.
 */
export function GimbalSpeed({ rigLabel, reset }: { rigLabel?: string; reset: ReactNode }) {
  const layer = useRef<HTMLDivElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const [layout, setLayout] = useState<GimbalSpeedLayout>(loadLayout);
  const [xy, setXy] = useState<{ x: number; y: number } | null>(null);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);
  const nav = useEditor((s) => s.nav);
  const setNav = useEditor((s) => s.setNav);
  const speed = navSpeed(nav);
  const step = (dir: 1 | -1) => setNav({ speed: 'custom', customSpeed: Math.max(0.05, Math.min(50, Math.round(speed * (dir > 0 ? 1.25 : 0.8) * 100) / 100)) });

  /** Place from the saved fractions (or the default above the left stick), avoiding the sticks. */
  const place = useCallback(() => {
    const l = layer.current;
    const p = panel.current;
    if (!l || !p) return;
    const W = l.clientWidth;
    const H = l.clientHeight;
    const w = p.offsetWidth;
    const h = p.offsetHeight;
    const zones = joyZones(l);
    const free = { w: Math.max(0, W - w - 2 * MARGIN), h: Math.max(0, H - h - 2 * MARGIN) };
    let x: number;
    let y: number;
    if (layout.pos) {
      x = MARGIN + layout.pos.fx * free.w;
      y = MARGIN + layout.pos.fy * free.h;
    } else {
      // default: just above the left stick
      const el = document.querySelector<HTMLElement>('[data-joy-zone="stick-left"]');
      const L = l.getBoundingClientRect();
      x = 16;
      y = el ? el.getBoundingClientRect().top - L.top - h - 12 : H - h - 176;
    }
    setXy(placeAvoiding(x, y, w, h, { w: W, h: H }, zones));
  }, [layout.pos]);

  useLayoutEffect(place, [place, layout.expanded, rigLabel]);
  useEffect(() => {
    const l = layer.current;
    if (!l) return;
    const ro = new ResizeObserver(() => place());
    ro.observe(l);
    return () => ro.disconnect();
  }, [place]);

  const update = (next: Partial<GimbalSpeedLayout>) =>
    setLayout((cur) => {
      const v = { ...cur, ...next };
      saveLayout(v);
      return v;
    });

  const onGripDown = (e: RPE<HTMLElement>) => {
    if (!xy) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const L = layer.current!.getBoundingClientRect();
    drag.current = { id: e.pointerId, dx: e.clientX - L.left - xy.x, dy: e.clientY - L.top - xy.y };
  };
  const onGripMove = (e: RPE<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const l = layer.current!;
    const L = l.getBoundingClientRect();
    const w = panel.current!.offsetWidth;
    const h = panel.current!.offsetHeight;
    // while dragging: only clamp to the viewport so it follows the finger
    setXy({
      x: Math.min(Math.max(MARGIN, e.clientX - L.left - d.dx), l.clientWidth - w - MARGIN),
      y: Math.min(Math.max(MARGIN, e.clientY - L.top - d.dy), l.clientHeight - h - MARGIN)
    });
  };
  const onGripUp = (e: RPE<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId || !xy) return;
    drag.current = null;
    const l = layer.current!;
    const w = panel.current!.offsetWidth;
    const h = panel.current!.offsetHeight;
    // on release: move off the joysticks, then save as fractions of the free space
    const p = placeAvoiding(xy.x, xy.y, w, h, { w: l.clientWidth, h: l.clientHeight }, joyZones(l));
    setXy(p);
    const fw = Math.max(1, l.clientWidth - w - 2 * MARGIN);
    const fh = Math.max(1, l.clientHeight - h - 2 * MARGIN);
    update({ pos: { fx: Math.min(1, Math.max(0, (p.x - MARGIN) / fw)), fy: Math.min(1, Math.max(0, (p.y - MARGIN) / fh)) } });
  };

  const grip = (
    <span
      className="grid h-[36px] w-6 shrink-0 cursor-grab touch-none select-none place-items-center text-white/50 active:cursor-grabbing"
      onPointerDown={onGripDown}
      onPointerMove={onGripMove}
      onPointerUp={onGripUp}
      onPointerCancel={onGripUp}
      onDoubleClick={() => update({ pos: null })}
      title="Drag to move (double-click: back to the default place)"
      aria-label="Move speed control"
      data-testid="gimbal-speed-grip"
    >
      ⋮⋮
    </span>
  );
  const btn = 'grid h-[36px] min-w-[36px] place-items-center rounded-full border border-white/20 bg-white/5 px-2 text-[13px] text-white/85 active:bg-accent/40 hover:bg-white/15';

  return (
    <div ref={layer} className="pointer-events-none absolute inset-0 z-20" data-testid="gimbal-speed-layer">
      <div
        ref={panel}
        className={cx('pointer-events-auto absolute border border-white/15 bg-black/45 text-[11px] text-white/85 shadow-lg backdrop-blur-sm', layout.expanded ? 'w-[min(300px,calc(100%-16px))] rounded-xl p-1.5' : 'rounded-full py-0.5 pr-1')}
        style={xy ? { left: xy.x, top: xy.y } : { left: 16, bottom: 176, visibility: 'hidden' }}
        data-testid="gimbal-speed"
        data-mode={layout.expanded ? 'expanded' : 'compact'}
      >
        {!layout.expanded ? (
          <div className="flex items-center gap-1" data-testid="joystick-bar">
            {grip}
            {rigLabel && <span className="max-w-[72px] truncate font-medium text-accent">{rigLabel}</span>}
            <button type="button" className={btn} onClick={() => step(-1)} aria-label="Slower" data-testid="gimbal-speed-minus">
              −
            </button>
            <span className="min-w-[58px] text-center font-mono tabular-nums text-white" data-testid="gimbal-speed-value">
              {speed < 10 ? speed.toFixed(2) : speed.toFixed(1)} m/s
            </span>
            <button type="button" className={btn} onClick={() => step(1)} aria-label="Faster" data-testid="gimbal-speed-plus">
              +
            </button>
            <button type="button" className={btn} onClick={() => update({ expanded: true })} aria-label="Expand speed control" title="More: slider, presets, reset" data-testid="gimbal-speed-expand">
              ⤢
            </button>
          </div>
        ) : (
          <div className="flex flex-col gap-1.5" data-testid="joystick-bar">
            <div className="flex items-center gap-1">
              {grip}
              <span className="flex-1 font-medium">
                Speed {rigLabel && <span className="text-accent">· {rigLabel}</span>}
              </span>
              <button type="button" className={btn} onClick={() => update({ expanded: false })} aria-label="Collapse speed control" data-testid="gimbal-speed-collapse">
                ⤡
              </button>
            </div>
            <div className="px-1">
              <SpeedControl />
            </div>
            <div className="flex items-center gap-1 px-1">
              {PRESETS.map((p) => (
                <button key={p} type="button" onClick={() => setNav({ speed: p })} className={cx('h-[32px] flex-1 rounded-md text-[11px]', nav.speed === p ? 'bg-accent text-ink-950' : 'bg-white/10 hover:bg-white/20')} title={`${p.replace('-', ' ')} — ${SPEED_VALUES[p]} m/s`} data-testid={`gimbal-speed-preset-${p}`}>
                  {PRESET_SHORT[p]}
                </button>
              ))}
            </div>
            <div className="flex justify-end px-1">{reset}</div>
          </div>
        )}
      </div>
    </div>
  );
}
