import { useRef, useState, type PointerEvent as RPE } from 'react';
import { engine } from '@/app/engineRef';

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
      className={`pointer-events-auto absolute bottom-4 ${side === 'left' ? 'left-4' : 'right-4'} grid h-[120px] w-[120px] touch-none select-none place-items-center rounded-full border border-white/15 bg-black/25 backdrop-blur-sm`}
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
    >
      <span className="pointer-events-none absolute top-1.5 text-[9px] uppercase tracking-wider text-white/50">{label}</span>
      <div className="h-12 w-12 rounded-full border border-white/40 bg-white/20 shadow-lg" style={{ transform: `translate(${knob.x}px, ${knob.y}px)` }} />
    </div>
  );
}

/** Dual on-screen joysticks + up/down buttons for touch devices. */
export function Joysticks() {
  const nav = () => engine()?.nav;
  const hold = (key: 'up' | 'down', v: number) => {
    const n = nav();
    if (n) n.input[key] = v;
  };
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 h-40">
      <Stick side="left" label="move" onChange={(x, y) => nav() && (nav()!.input.joyMove = { x, y })} />
      <Stick side="right" label="look" onChange={(x, y) => nav() && (nav()!.input.joyLook = { x, y })} />
      <div className="pointer-events-auto absolute bottom-6 left-[150px] flex flex-col gap-2">
        {(['up', 'down'] as const).map((k) => (
          <button
            key={k}
            type="button"
            className="h-11 w-11 touch-none select-none rounded-full border border-white/20 bg-black/30 text-[11px] text-white/80 backdrop-blur-sm active:bg-accent/40"
            onPointerDown={() => hold(k, 1)}
            onPointerUp={() => hold(k, 0)}
            onPointerCancel={() => hold(k, 0)}
            onPointerLeave={() => hold(k, 0)}
            aria-label={`Move ${k}`}
          >
            {k === 'up' ? '▲' : '▼'}
          </button>
        ))}
      </div>
    </div>
  );
}
