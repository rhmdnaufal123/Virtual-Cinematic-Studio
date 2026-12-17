import { useEffect, useRef, useState, type ReactNode } from 'react';
import { cx } from './ui';
import { Icon } from './Icon';

export type MenuItem =
  | { divider: true }
  | { heading: string }
  | {
      label: string;
      onClick?: () => void;
      shortcut?: string;
      checked?: boolean;
      disabled?: boolean;
      icon?: string;
      /** an on/off setting: the menu stays open after a tap, so several can be switched in a row */
      keepOpen?: boolean;
    };

/** Dropdown menu anchored to a trigger. Closes on outside click, Escape or item click (not for keepOpen toggles). */
export function Menu({ trigger, items, align = 'left', className, title, placement = 'below', testid }: { trigger: ReactNode; items: MenuItem[]; align?: 'left' | 'right'; className?: string; title?: string; placement?: 'below' | 'above' | 'side'; testid?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [open]);
  return (
    <div ref={ref} className={cx('relative', className)}>
      <button type="button" title={title} aria-label={title} data-testid={testid} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)} className={cx('ib flex h-8 items-center gap-1 rounded-md px-2 text-[12px] text-ink-200 hover:bg-ink-700', open && 'bg-ink-700')}>
        {trigger}
      </button>
      {open && (
        <div role="menu" className={cx('absolute z-50 max-h-[70vh] min-w-[220px] max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg border border-ink-600 bg-ink-850 py-1 shadow-2xl', placement === 'side' ? 'left-full top-0 ml-1 max-h-[calc(var(--app-vh,100vh)-3rem)]' : cx(placement === 'above' ? 'bottom-full mb-1' : 'top-full mt-1', align === 'right' ? 'right-0' : 'left-0'))}>
          {items.map((it, i) => {
            if ('divider' in it) return <div key={i} className="my-1 border-t border-ink-700" />;
            if ('heading' in it)
              return (
                <div key={i} className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-400">
                  {it.heading}
                </div>
              );
            return (
              <button
                key={i}
                type="button"
                role={it.keepOpen ? 'menuitemcheckbox' : 'menuitem'}
                aria-checked={it.keepOpen ? !!it.checked : undefined}
                disabled={it.disabled}
                onClick={() => {
                  if (!it.keepOpen) setOpen(false);
                  it.onClick?.();
                }}
                className="menu-item flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] text-ink-100 hover:bg-ink-700 disabled:opacity-40"
              >
                <span className="grid w-4 place-items-center text-accent">{it.checked ? <Icon name="check" size={12} /> : it.icon ? <Icon name={it.icon} size={13} className="text-ink-300" /> : null}</span>
                <span className="flex-1">{it.label}</span>
                {it.shortcut && <span className="text-[10px] text-ink-400">{it.shortcut}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
