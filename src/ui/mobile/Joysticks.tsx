import { useEffect, useRef, useState, type PointerEvent as RPE, type ReactNode } from 'react';
import { engine } from '@/app/engineRef';
import { useEditor } from '@/app/store';
import { GimbalSpeed } from './GimbalSpeed';
import { fullCameraReset, resetCameraPosition, resetSpeed } from '@/app/cameraActions';
import { RIG_SPECS } from '@/camera/RigConstraints';
import { RIG_LABELS } from '@/camera/CameraRig';
import { useLayoutInfo } from '@/ui/adaptive/layoutMode';
import { useWorkspace } from '@/ui/adaptive/workspace';
import { COMPACT_STICK, SHORT_STICK, holdPx, useCompactViewport, useShortViewport } from '@/ui/viewport/viewportSize';
import { cx } from '@/ui/components/ui';

/** One virtual thumb-stick writing a −1..1 vector into the navigation input. */
function Stick({ side, label, onChange, scale = 1, disabled }: { side: 'left' | 'right'; label: string; onChange: (x: number, y: number) => void; scale?: number; disabled?: boolean }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const origin = useRef<{ x: number; y: number; id: number } | null>(null);
  const R = 46 * scale;
  const D = Math.round(120 * scale);
  const K = Math.round(48 * scale);
  const update = (e: RPE) => {
    const o = origin.current;
    if (!o || e.pointerId !== o.id) return;
    let dx = e.clientX - o.x;
    let dy = e.clientY - o.y;
    const len = Math.hypot(dx, dy);
    if (len > R) {
      dx = (dx / len) * R;
      dy = (dy / len) * R;
    }
    setKnob({ x: dx, y: dy });
    // small dead zone, quadratic response for fine control
    const nx = dx / R;
    const ny = -dy / R;
    const shape = (v: number) => (Math.abs(v) < 0.08 ? 0 : Math.sign(v) * v * v);
    onChange(shape(nx), shape(ny));
  };
  const end = (e: RPE) => {
    if (origin.current?.id !== e.pointerId) return;
    origin.current = null;
    setKnob({ x: 0, y: 0 });
    onChange(0, 0);
  };
  return (
    <div
      className="pointer-events-auto relative grid shrink-0 touch-none select-none place-items-center rounded-full border border-white/15 bg-black/25 backdrop-blur-sm"
      style={{ width: D, height: D }}
      onPointerDown={(e) => {
        if (disabled) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        origin.current = { x: r.left + r.width / 2, y: r.top + r.height / 2, id: e.pointerId };
        update(e);
      }}
      onPointerMove={update}
      onPointerUp={end}
      onPointerCancel={end}
      aria-label={label}
      role="slider"
      data-testid={`stick-${side}`}
      data-joy-zone={`stick-${side}`}
    >
      <span className="pointer-events-none absolute top-1.5 text-[9px] uppercase tracking-wider text-white/50">{label}</span>
      <div className="rounded-full border border-white/40 bg-white/20 shadow-lg" style={{ width: K, height: K, transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

/** A 44 px (38 px in a compact viewport) hold button that writes `v` into an input while pressed. */
function Hold({ label, title, onHold, disabled, size = 44 }: { label: ReactNode; title: string; onHold: (v: number) => void; disabled?: boolean; size?: number }) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-label={title}
      style={{ width: size, height: size }}
      className="relative touch-none select-none rounded-full border border-white/20 bg-black/30 text-[12px] text-white/80 backdrop-blur-sm active:bg-accent/40 disabled:opacity-30"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        onHold(1);
      }}
      onPointerUp={() => onHold(0)}
      onPointerCancel={() => onHold(0)}
      onLostPointerCapture={() => onHold(0)}
    >
      {label}
    </button>
  );
}

/**
 * On-screen camera controls for touch (and mouse): move / look sticks, up / down (pedestal or
 * column), roll, zoom (focal length), speed and reset. In camera view with "pilot" on they drive
 * the active camera within what its rig allows; otherwise they fly the editor camera.
 */
export function Joysticks() {
  const nav = () => engine()?.nav;
  const viewMode = useEditor((s) => s.viewMode);
  const pilot = useEditor((s) => s.nav.pilotCamera);
  const cam = useEditor((s) => {
    const id = s.scene().activeCameraId;
    const o = id ? s.scene().objects[id] : null;
    return o?.kind === 'camera' ? o : null;
  });
  const { platform, orientation, width } = useLayoutInfo();
  // narrow screens (phone portrait): the roll / zoom buttons stack above the look stick so the two groups never meet
  const narrow = platform === 'phone' && orientation === 'portrait' && width < 520;
  const plat = platform === 'phone' ? 'phone' : 'tablet';
  const layout = useWorkspace((s) => s[plat].sticks);
  const arranging = useWorkspace((s) => s.arranging);
  const box = useRef<HTMLDivElement>(null);
  const piloting = viewMode === 'camera' && pilot && !!cam;
  const spec = piloting ? RIG_SPECS[cam.data.rig] : null;
  const rollLocked = piloting && (cam.data.rigState?.rollLock ?? spec!.rollLockDefault);
  // height room of the piloted support: ▲ / ▼ show MAX / MIN at its limit (and the engine says why on a press)
  const [room, setRoom] = useState<{ up: boolean; down: boolean; hi: number; lo: number } | null>(null);
  useEffect(() => {
    if (!piloting) {
      setRoom(null);
      return;
    }
    const read = () => {
      const h = engine()?.pilotHeight;
      setRoom((r) => (!h ? null : r && r.up === h.up && r.down === h.down && r.hi === h.hi ? r : { up: h.up, down: h.down, hi: h.hi, lo: h.lo }));
    };
    read();
    const t = setInterval(read, 250);
    return () => clearInterval(t);
  }, [piloting]);
  const noLift = spec?.move === 'rail' || spec?.move === 'drive';
  const limitTag = (t: string) => <span className="pointer-events-none absolute -bottom-1 left-1/2 -translate-x-1/2 rounded bg-amber-400 px-1 text-[8px] font-semibold leading-3 text-ink-950" data-testid={`lift-${t.toLowerCase()}`}>{t}</span>;
  const set = (k: 'up' | 'down' | 'roll' | 'zoom', v: number) => {
    const n = nav();
    if (n) n.input[k] = v;
  };
  // a small viewport (iPad with the library and inspector docked) gets smaller sticks and buttons
  // a phone viewport squeezed by the Animation dock (landscape, ~200 px tall) gets the smallest
  // sticks, so the picture between them stays visible
  const short = useShortViewport() && plat === 'phone';
  const compact = (useCompactViewport() && plat === 'tablet') || short;
  const sc = layout.scale * (short ? SHORT_STICK : compact ? COMPACT_STICK : 1);
  const hp = holdPx(compact);
  const bg = compact ? 'gap-1.5' : 'gap-2';
  const gap = Math.round(8 * sc);
  const leftGroup = (
    <>
      <Stick side="left" scale={sc} disabled={arranging} label={spec?.move === 'locked' ? 'locked' : spec?.move === 'arm' ? 'arm' : 'move'} onChange={(x, y) => nav() && (nav()!.input.joyMove = { x, y })} />
      <div className={cx('pointer-events-auto flex flex-col', bg)} data-joy-zone="buttons-left">
        <Hold label={<>▲{room && !room.up && limitTag('MAX')}</>} size={hp} title={noLift ? 'No height control on this support' : room && !room.up ? `At the highest head height of this support (${room.hi} m above the ground)` : spec?.move === 'locked' ? 'Raise centre column' : spec?.move === 'arm' ? 'Boom up' : 'Move up (pedestal)'} onHold={(v) => set('up', v)} disabled={arranging || noLift} />
        <Hold label={<>▼{room && !room.down && limitTag('MIN')}</>} size={hp} title={noLift ? 'No height control on this support' : room && !room.down ? `At the lowest head height of this support (${room.lo} m above the ground)` : spec?.move === 'locked' ? 'Lower centre column' : spec?.move === 'arm' ? 'Boom down' : 'Move down (pedestal)'} onHold={(v) => set('down', v)} disabled={arranging || noLift} />
      </div>
    </>
  );
  const rightButtons = (
    <div className={cx('pointer-events-auto flex flex-col', bg)} data-joy-zone="buttons-right">
      <div className={cx('flex', bg)}>
        <Hold label="⟲" size={hp} title={rollLocked ? 'Roll (locked on this rig — unlock in the inspector)' : 'Roll left'} onHold={(v) => set('roll', -v)} disabled={arranging || !!rollLocked} />
        <Hold label="⟳" size={hp} title={rollLocked ? 'Roll (locked on this rig — unlock in the inspector)' : 'Roll right'} onHold={(v) => set('roll', v)} disabled={arranging || !!rollLocked} />
      </div>
      <div className={cx('flex', bg)}>
        <Hold label="−" size={hp} title={piloting ? 'Zoom out (zoom lenses)' : 'Dolly back'} onHold={(v) => set('zoom', -v)} disabled={arranging} />
        <Hold label="+" size={hp} title={piloting ? 'Zoom in (zoom lenses)' : 'Dolly in'} onHold={(v) => set('zoom', v)} disabled={arranging} />
      </div>
    </div>
  );
  const rightStick = <Stick side="right" scale={sc} disabled={arranging} label={piloting ? 'pan / tilt' : 'look'} onChange={(x, y) => nav() && (nav()!.input.joyLook = { x, y })} />;
  // default anchors: the two corners; one-handed: both groups stacked on the chosen side
  const oh = layout.oneHanded;
  const handRight = layout.hand === 'right';
  const anchor = (which: 'left' | 'right'): React.CSSProperties => {
    const bottom = 'max(1rem, env(safe-area-inset-bottom))';
    if (!oh) return which === 'left' ? { left: 16, bottom } : { right: 16, bottom };
    const side = handRight ? { right: 16 } : { left: 16 };
    // the look stick (right group) sits at the thumb's natural rest; the move group above it
    return which === 'right' ? { ...side, bottom } : { ...side, bottom: `calc(${bottom} + ${Math.round(132 * sc)}px)` };
  };
  return (
    <>
      <GimbalSpeed rigLabel={piloting ? RIG_LABELS[cam.data.rig] : undefined} reset={<ResetMenu piloting={piloting} />} />
      <div ref={box} className="pointer-events-none absolute inset-0 z-20" data-testid="joysticks" data-compact={compact || undefined} data-one-handed={oh ? layout.hand : 'off'} data-arranging={arranging || undefined}>
        <StickGroup which="left" box={box} pos={layout.left} anchor={anchor('left')} gap={gap} arranging={arranging} onMove={(p) => useWorkspace.getState().setSticks(plat, { left: p })}>
          {leftGroup}
        </StickGroup>
        <StickGroup which="right" box={box} pos={layout.right} anchor={anchor('right')} gap={gap} arranging={arranging} onMove={(p) => useWorkspace.getState().setSticks(plat, { right: p })}>
          {narrow && !oh ? (
            <div className="flex flex-col items-end" style={{ gap }}>
              {rightButtons}
              {rightStick}
            </div>
          ) : oh && !handRight ? (
            <>
              {rightStick}
              {rightButtons}
            </>
          ) : (
            <>
              {rightButtons}
              {rightStick}
            </>
          )}
        </StickGroup>
        {arranging && (
          <button type="button" className="pointer-events-auto absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent px-4 py-2 text-[13px] font-semibold text-ink-950 shadow-xl" onClick={() => useWorkspace.getState().setArranging(false)} data-testid="arrange-done">
            Done arranging
          </button>
        )}
      </div>
    </>
  );
}

/**
 * A stick with its buttons. Placed at its default corner, or where the user dragged it (centre
 * as a fraction of the viewport, so it keeps its place across rotations), clamped inside.
 * While arranging, dragging anywhere on it moves it instead of driving the camera.
 */
function StickGroup({ which, box, pos, anchor, gap, arranging, onMove, children }: { which: 'left' | 'right'; box: React.RefObject<HTMLDivElement | null>; pos: { fx: number; fy: number } | null; anchor: React.CSSProperties; gap: number; arranging: boolean; onMove: (p: { fx: number; fy: number }) => void; children: ReactNode }) {
  const el = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [, force] = useState(0);
  // re-clamp on container resize / rotation
  useEffect(() => {
    const b = box.current;
    if (!b || !pos) return;
    const ro = new ResizeObserver(() => force((n) => n + 1));
    ro.observe(b);
    return () => ro.disconnect();
  }, [box, pos]);
  let style: React.CSSProperties = anchor;
  const b = box.current;
  const centre = drag ?? (pos && b ? { x: pos.fx * b.clientWidth, y: pos.fy * b.clientHeight } : null);
  if (centre && b) {
    const w = el.current?.offsetWidth ?? 200;
    const h = el.current?.offsetHeight ?? 130;
    const x = Math.max(4, Math.min(b.clientWidth - w - 4, centre.x - w / 2));
    const y = Math.max(4, Math.min(b.clientHeight - h - 4, centre.y - h / 2));
    style = { left: x, top: y };
  }
  return (
    <div
      ref={el}
      className={`absolute flex items-end ${arranging ? 'pointer-events-auto cursor-move rounded-3xl outline-dashed outline-2 outline-accent/80' : ''}`}
      style={{ ...style, gap }}
      data-testid={`stick-group-${which}`}
      onPointerDownCapture={(e) => {
        if (!arranging || !b) return;
        e.stopPropagation();
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const r = e.currentTarget.getBoundingClientRect();
        const br = b.getBoundingClientRect();
        const off = { x: e.clientX - (r.left + r.width / 2), y: e.clientY - (r.top + r.height / 2) };
        let last = { x: r.left + r.width / 2 - br.left, y: r.top + r.height / 2 - br.top };
        const move = (ev: PointerEvent) => {
          last = { x: ev.clientX - off.x - br.left, y: ev.clientY - off.y - br.top };
          setDrag(last);
        };
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
          setDrag(null);
          onMove({ fx: Math.max(0, Math.min(1, last.x / b.clientWidth)), fy: Math.max(0, Math.min(1, last.y / b.clientHeight)) });
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    >
      {children}
    </div>
  );
}

/**
 * Reset choices next to the speed: Reset Speed (speed only), Reset Camera Position (pose only,
 * on its rig) and Full Camera Reset (both, plus the control settings).
 */
function ResetMenu({ piloting }: { piloting: boolean }) {
  const [open, setOpen] = useState(false);
  const item = (label: string, hint: string, run: () => void, testid: string) => (
    <button
      type="button"
      data-testid={testid}
      className="block w-full rounded-lg px-3 py-2 text-left hover:bg-white/10 active:bg-accent/30"
      onClick={() => {
        setOpen(false);
        run();
      }}
    >
      <div className="text-[12px] text-white">{label}</div>
      <div className="text-[10px] text-white/55">{hint}</div>
    </button>
  );
  return (
    <div className="relative">
      <button type="button" className="h-[44px] rounded-full border border-white/20 px-4 active:bg-accent/40" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} title="Reset speed, camera position or both" data-testid="joystick-reset">
        Reset ▾
      </button>
      {open && (
        <div role="menu" className="absolute bottom-full left-0 mb-2 w-64 rounded-xl border border-white/15 bg-black/80 p-1 shadow-2xl backdrop-blur" data-testid="joystick-reset-menu">
          {item('Reset Speed', 'Speed back to Normal (4 m/s) — the camera stays put', resetSpeed, 'jr-speed')}
          {item('Reset Camera Position', piloting ? 'Camera back home on its rig — speed stays' : 'View back to its start — speed stays', () => resetCameraPosition(), 'jr-position')}
          {item('Full Camera Reset', 'Position, rotation, speed and control settings', () => fullCameraReset(), 'jr-full')}
        </div>
      )}
    </div>
  );
}
