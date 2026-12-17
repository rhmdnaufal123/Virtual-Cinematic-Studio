import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from './Icon';

export function cx(...c: Array<string | false | null | undefined>) {
  return c.filter(Boolean).join(' ');
}

export function Button({ children, onClick, variant = 'default', size = 'md', className, disabled, title, type = 'button', 'data-testid': testId }: { children: ReactNode; onClick?: () => void; variant?: 'default' | 'primary' | 'ghost' | 'danger'; size?: 'sm' | 'md'; className?: string; disabled?: boolean; title?: string; type?: 'button' | 'submit'; 'data-testid'?: string }) {
  return (
    <button
      type={type}
      data-testid={testId}
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'btn inline-flex select-none items-center justify-center gap-1.5 rounded-md font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-40',
        size === 'sm' ? 'h-7 px-2 text-[12px]' : 'h-8 px-3 text-[13px]',
        variant === 'primary' && 'bg-accent text-ink-950 hover:bg-accent-600',
        variant === 'default' && 'border border-ink-600 bg-ink-750 text-ink-100 hover:bg-ink-700',
        variant === 'ghost' && 'text-ink-200 hover:bg-ink-700',
        variant === 'danger' && 'border border-red-500/40 bg-red-500/10 text-red-200 hover:bg-red-500/20',
        className
      )}
    >
      {children}
    </button>
  );
}

export function IconButton({ icon, onClick, active, title, size = 16, className, disabled, badge }: { icon: string; onClick?: () => void; active?: boolean; title: string; size?: number; className?: string; disabled?: boolean; badge?: string }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={cx(
        'ib relative inline-grid h-8 min-w-8 place-items-center rounded-md transition-colors disabled:opacity-35',
        active ? 'bg-accent/20 text-accent' : 'text-ink-200 hover:bg-ink-700 hover:text-ink-100',
        className
      )}
    >
      <Icon name={icon} size={size} />
      {badge && <span className="absolute -right-0.5 -top-0.5 rounded bg-accent px-1 text-[9px] font-bold leading-3 text-ink-950">{badge}</span>}
    </button>
  );
}

export function Section({ title, children, defaultOpen = true, actions }: { title: string; children: ReactNode; defaultOpen?: boolean; actions?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-ink-700/70" data-section={title}>
      <div className="flex items-center">
        <button type="button" className="menu-item flex flex-1 items-center gap-1 px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-300 hover:text-ink-100" onClick={() => setOpen(!open)}>
          <Icon name={open ? 'chevdown' : 'chevron'} size={12} />
          {title}
        </button>
        {actions && <div className="flex items-center gap-1 pr-2">{actions}</div>}
      </div>
      {open && <div className="space-y-1.5 px-3 pb-3">{children}</div>}
    </div>
  );
}

export function Row({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="grid grid-cols-[96px_1fr] items-center gap-2 text-[12px]" title={hint}>
      <span className="truncate text-ink-300">{label}</span>
      <div className="min-w-0">{children}</div>
    </label>
  );
}

/** Numeric field: type a value, or drag horizontally on the label area to scrub. */
export function NumberField({ value, onChange, step = 0.1, min, max, unit, precision = 2, className }: { value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; unit?: string; precision?: number; className?: string }) {
  const [text, setText] = useState(fmt(value, precision));
  const [editing, setEditing] = useState(false);
  const drag = useRef<{ x: number; v: number; moved: boolean } | null>(null);
  useEffect(() => {
    if (!editing) setText(fmt(value, precision));
  }, [value, editing, precision]);
  const clamp = (v: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, v));
  const commit = () => {
    setEditing(false);
    const v = evalExpr(text);
    if (Number.isFinite(v)) onChange(clamp(v));
    else setText(fmt(value, precision));
  };
  return (
    <div className={cx('fld flex h-7 items-center overflow-hidden rounded border border-ink-600 bg-ink-900 focus-within:border-accent', className)}>
      <span
        className="grid h-full w-4 cursor-ew-resize touch-none place-items-center text-ink-400 hover:bg-ink-700"
        onPointerDown={(e) => {
          (e.target as HTMLElement).setPointerCapture(e.pointerId);
          drag.current = { x: e.clientX, v: value, moved: false };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const dx = e.clientX - d.x;
          if (Math.abs(dx) > 2) d.moved = true;
          const mult = e.shiftKey ? 10 : e.altKey ? 0.1 : 1;
          onChange(clamp(round(d.v + Math.round(dx / 3) * step * mult, precision)));
        }}
        onPointerUp={() => (drag.current = null)}
      >
        ⋮
      </span>
      <input
        className="h-full w-full min-w-0 bg-transparent px-1.5 font-mono text-[12px] text-ink-100 outline-none"
        value={text}
        inputMode="decimal"
        onFocus={(e) => {
          setEditing(true);
          e.target.select();
        }}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            const v = clamp(round(value + (e.key === 'ArrowUp' ? step : -step) * (e.shiftKey ? 10 : 1), precision));
            onChange(v);
            setText(fmt(v, precision));
          }
        }}
      />
      {unit && <span className="pr-1.5 text-[11px] text-ink-400">{unit}</span>}
    </div>
  );
}

export function Vec3Field({ value, onChange, step = 0.05, precision = 3 }: { value: [number, number, number]; onChange: (v: [number, number, number]) => void; step?: number; precision?: number }) {
  const colors = ['border-l-red-400', 'border-l-green-400', 'border-l-blue-400'];
  return (
    <div className="grid grid-cols-3 gap-1">
      {[0, 1, 2].map((i) => (
        <NumberField
          key={i}
          className={cx('border-l-2', colors[i])}
          value={value[i]}
          step={step}
          precision={precision}
          onChange={(v) => {
            const n = [...value] as [number, number, number];
            n[i] = v;
            onChange(n);
          }}
        />
      ))}
    </div>
  );
}

export function Slider({ value, onChange, min, max, step = 0.01, unit, precision = 2 }: { value: number; onChange: (v: number) => void; min: number; max: number; step?: number; unit?: string; precision?: number }) {
  // min-w-0 + flex-1: shrinks with a narrow inspector (a range input is ~130 px wide by default)
  return (
    <div className="flex w-full min-w-0 flex-1 items-center gap-2">
      <input type="range" className="h-1 min-w-0 flex-1 cursor-pointer" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
      <NumberField className="w-[76px]" value={value} onChange={onChange} step={step} min={min} max={max} unit={unit} precision={precision} />
    </div>
  );
}

export function Select<T extends string | number>({ value, onChange, options, className }: { value: T; onChange: (v: T) => void; options: Array<{ value: T; label: string; group?: string }>; className?: string }) {
  const groups = new Map<string, typeof options>();
  for (const o of options) {
    const g = o.group ?? '';
    if (!groups.has(g)) groups.set(g, []);
    groups.get(g)!.push(o);
  }
  return (
    <select
      className={cx('fld h-7 min-w-0 rounded border', /(^|\s)w-/.test(className ?? '') ? '' : 'w-full', ' border-ink-600 bg-ink-900 px-1.5 text-[12px] text-ink-100 outline-none focus:border-accent', className)}
      value={String(value)}
      onChange={(e) => {
        const o = options.find((x) => String(x.value) === e.target.value);
        if (o) onChange(o.value);
      }}
    >
      {[...groups.entries()].map(([g, opts]) =>
        g ? (
          <optgroup key={g} label={g}>
            {opts.map((o) => (
              <option key={String(o.value)} value={String(o.value)}>
                {o.label}
              </option>
            ))}
          </optgroup>
        ) : (
          opts.map((o) => (
            <option key={String(o.value)} value={String(o.value)}>
              {o.label}
            </option>
          ))
        )
      )}
    </select>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="flex items-center gap-2 text-[12px] text-ink-200">
      <span className={cx('relative h-4 w-7 rounded-full transition-colors', checked ? 'bg-accent' : 'bg-ink-600')}>
        <span className={cx('absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all', checked ? 'left-3.5' : 'left-0.5')} />
      </span>
      {label}
    </button>
  );
}

export function ColorField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  // the hex box keeps its own text while typing; only complete colours are sent
  const [text, setText] = useState(value);
  const [focused, setFocused] = useState(false);
  const shown = focused ? text : value;
  return (
    <div className="flex items-center gap-1.5">
      <input type="color" value={value} onChange={(e) => onChange(e.target.value)} className="fld h-7 w-9 shrink-0 cursor-pointer rounded border border-ink-600 bg-ink-900 p-0.5" />
      <input
        className="fld h-7 w-full min-w-0 rounded border border-ink-600 bg-ink-900 px-1.5 font-mono text-[12px] outline-none focus:border-accent"
        value={shown}
        spellCheck={false}
        onFocus={() => {
          setText(value);
          setFocused(true);
        }}
        onBlur={() => setFocused(false)}
        onChange={(e) => {
          let v = e.target.value.trim();
          setText(v);
          if (!v.startsWith('#')) v = `#${v}`;
          if (/^#[0-9a-fA-F]{3}$/.test(v)) v = `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
          if (/^#[0-9a-fA-F]{6}$/.test(v)) onChange(v.toLowerCase());
        }}
      />
    </div>
  );
}

export function TextField({ value, onChange, placeholder, className, multiline }: { value: string; onChange: (v: string) => void; placeholder?: string; className?: string; multiline?: boolean }) {
  const cls = cx('w-full min-w-0 rounded border border-ink-600 bg-ink-900 px-2 text-[12px] text-ink-100 outline-none focus:border-accent', multiline ? 'min-h-16 py-1.5' : 'fld h-7', className);
  return multiline ? <textarea className={cls} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} /> : <input className={cls} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />;
}

export function SearchField({ value, onChange, placeholder = 'Search…' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="fld flex h-8 items-center gap-1.5 rounded-md border border-ink-600 bg-ink-900 px-2 focus-within:border-accent">
      <Icon name="search" size={14} className="text-ink-400" />
      <input className="h-full w-full min-w-0 bg-transparent text-[12px] outline-none" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
      {value && (
        <button type="button" onClick={() => onChange('')} className="text-ink-400 hover:text-ink-100" aria-label="Clear search">
          <Icon name="x" size={12} />
        </button>
      )}
    </div>
  );
}

export function Tabs<T extends string>({ value, onChange, tabs, className }: { value: T; onChange: (v: T) => void; tabs: Array<{ value: T; label: string }>; className?: string }) {
  return (
    <div className={cx('flex gap-0.5 rounded-md bg-ink-900 p-0.5', className)}>
      {tabs.map((t) => (
        <button key={t.value} type="button" onClick={() => onChange(t.value)} className={cx('flex-1 rounded px-2 py-1 text-[11px] font-medium', value === t.value ? 'bg-ink-700 text-ink-100' : 'text-ink-300 hover:text-ink-100')}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function Chips<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string }> }) {
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((i) => (
        <button key={i.value} type="button" onClick={() => onChange(i.value)} className={cx('chip rounded-full border px-2 py-0.5 text-[11px]', value === i.value ? 'border-accent bg-accent/15 text-accent' : 'border-ink-600 text-ink-300 hover:text-ink-100')}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

export function Badge({ children, tone = 'default', title }: { children: ReactNode; tone?: 'default' | 'warn' | 'ok' | 'info'; title?: string }) {
  return (
    <span
      title={title}
      className={cx(
        'inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
        tone === 'default' && 'bg-ink-700 text-ink-200',
        tone === 'warn' && 'bg-amber-500/15 text-amber-300',
        tone === 'ok' && 'bg-emerald-500/15 text-emerald-300',
        tone === 'info' && 'bg-sky-500/15 text-sky-300'
      )}
    >
      {children}
    </span>
  );
}

export function Modal({ title, onClose, children, wide, huge, footer }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; huge?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-2 sm:p-6" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-label={title} className={cx('flex max-h-full w-full flex-col overflow-hidden rounded-xl border border-ink-600 bg-ink-850 shadow-2xl', huge ? 'max-w-7xl' : wide ? 'max-w-5xl' : 'max-w-xl')}>
        <div className="flex items-center justify-between border-b border-ink-700 px-4 py-2.5">
          <h2 className="text-[14px] font-semibold">{title}</h2>
          <IconButton icon="x" title="Close" onClick={onClose} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
        {footer && <div className="flex justify-end gap-2 border-t border-ink-700 px-4 py-2.5">{footer}</div>}
      </div>
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="px-3 py-6 text-center text-[12px] text-ink-400">{children}</div>;
}

export function KeyButton({ onClick, title = 'Set keyframe at current frame', active }: { onClick: () => void; title?: string; active?: boolean }) {
  return (
    <button type="button" title={title} aria-label={title} onClick={onClick} className={cx('ib grid h-6 w-6 place-items-center rounded hover:bg-ink-700', active ? 'text-accent' : 'text-ink-400')}>
      <Icon name="key" size={12} strokeWidth={2} />
    </button>
  );
}

function fmt(v: number, p: number) {
  if (!Number.isFinite(v)) return '';
  return String(round(v, p));
}
function round(v: number, p: number) {
  const k = Math.pow(10, p);
  return Math.round(v * k) / k;
}
/** Allows simple arithmetic in number fields ("1.5*2", "180/3"). */
function evalExpr(s: string): number {
  const t = s.trim();
  if (!/^[-+*/().\d\se]+$/i.test(t)) return parseFloat(t);
  try {
    // eslint-disable-next-line no-new-func
    const v = Function(`"use strict";return (${t})`)();
    return typeof v === 'number' ? v : NaN;
  } catch {
    return NaN;
  }
}
