import { useRef, useState, type PointerEvent as RPE, type ReactNode } from 'react';
import { engine } from '@/app/engineRef';
import { useEditor } from '@/app/store';
import { SpeedControl } from '@/ui/camera/CameraControls';
import { fullCameraReset, resetCameraPosition, resetSpeed } from '@/app/cameraActions';
import { RIG_SPECS } from '@/camera/RigConstraints';
import { RIG_LABELS } from '@/camera/CameraRig';

/** One virtual thumb-stick writing a −1..1 vector into the navigation input. */
function Stick({ side, label, onChange }: { side: 'left' | 'right'; label: string; onChange: (x: number, y: number) => void }) {
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const origin = useRef<{ x: number; y: number; id: number } | null>(null);
  const R = 46;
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
      className={`pointer-events-auto absolute bottom-[max(1rem,env(safe-area-inset-bottom))] ${side === 'left' ? 'left-4' : 'right-4'} grid h-[120px] w-[120px] touch-none select-none place-items-center rounded-full border border-white/15 bg-black/25 backdrop-blur-sm`}
      onPointerDown={(e) => {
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
    >
      <span className="pointer-events-none absolute top-1.5 text-[9px] uppercase tracking-wider text-white/50">{label}</span>
      <div className="h-12 w-12 rounded-full border border-white/40 bg-white/20 shadow-lg" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

/** A 44 px hold button that writes `v` into an input while pressed. */
function Hold({ label, title, onHold, disabled }: { label: ReactNode; title: string; onHold: (v: number) => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      disabled={disabled}
      title={title}
      aria-label={title}
      className="h-[44px] w-[44px] touch-none select-none rounded-full border border-white/20 bg-black/30 text-[12px] text-white/80 backdrop-blur-sm active:bg-accent/40 disabled:opacity-30"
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
  const piloting = viewMode === 'camera' && pilot && !!cam;
  const spec = piloting ? RIG_SPECS[cam.data.rig] : null;
  const rollLocked = piloting && (cam.data.rigState?.rollLock ?? spec!.rollLockDefault);
  const set = (k: 'up' | 'down' | 'roll' | 'zoom', v: number) => {
    const n = nav();
    if (n) n.input[k] = v;
  };
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-48" data-testid="joysticks">
      <Stick side="left" label={spec?.move === 'locked' ? 'locked' : spec?.move === 'arm' ? 'arm' : 'move'} onChange={(x, y) => nav() && (nav()!.input.joyMove = { x, y })} />
      <Stick side="right" label={piloting ? 'pan / tilt' : 'look'} onChange={(x, y) => nav() && (nav()!.input.joyLook = { x, y })} />
      <div className="pointer-events-auto absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-[146px] flex flex-col gap-2">
        <Hold label="▲" title={spec?.move === 'locked' ? 'Raise centre column' : spec?.move === 'arm' ? 'Boom up' : 'Move up (pedestal)'} onHold={(v) => set('up', v)} disabled={spec?.move === 'rail'} />
        <Hold label="▼" title={spec?.move === 'locked' ? 'Lower centre column' : spec?.move === 'arm' ? 'Boom down' : 'Move down (pedestal)'} onHold={(v) => set('down', v)} disabled={spec?.move === 'rail'} />
      </div>
      <div className="pointer-events-auto absolute bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-[146px] flex flex-col gap-2">
        <div className="flex gap-2">
          <Hold label="⟲" title={rollLocked ? 'Roll (locked on this rig — unlock in the inspector)' : 'Roll left'} onHold={(v) => set('roll', -v)} disabled={!!rollLocked} />
          <Hold label="⟳" title={rollLocked ? 'Roll (locked on this rig — unlock in the inspector)' : 'Roll right'} onHold={(v) => set('roll', v)} disabled={!!rollLocked} />
        </div>
        <div className="flex gap-2">
          <Hold label="−" title={piloting ? 'Zoom out (zoom lenses)' : 'Dolly back'} onHold={(v) => set('zoom', -v)} />
          <Hold label="+" title={piloting ? 'Zoom in (zoom lenses)' : 'Dolly in'} onHold={(v) => set('zoom', v)} />
        </div>
      </div>
      <div className="pointer-events-auto absolute bottom-[max(10.25rem,calc(env(safe-area-inset-bottom)+9.25rem))] left-4 flex items-center gap-2 rounded-full border border-white/15 bg-black/35 px-3 py-1 text-[11px] text-white/80 backdrop-blur-sm" data-testid="joystick-bar">
        {piloting && <span className="font-medium text-accent">{RIG_LABELS[cam.data.rig]}</span>}
        <span className="text-white/70">Speed</span>
        <SpeedControl compact />
        <ResetMenu piloting={piloting} />
      </div>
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
