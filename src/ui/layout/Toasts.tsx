import { useEditor } from '@/app/store';
import { cx } from '../components/ui';

export function Toasts() {
  const toasts = useEditor((s) => s.toasts);
  const dismiss = useEditor((s) => s.dismissToast);
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex w-[min(92vw,420px)] -translate-x-1/2 flex-col gap-1.5" aria-live="polite">
      {toasts.map((t) => (
        <button
          key={t.id}
          type="button"
          onClick={() => dismiss(t.id)}
          className={cx(
            'pointer-events-auto rounded-lg border px-3 py-2 text-left text-[12px] shadow-xl backdrop-blur',
            t.kind === 'error' && 'border-red-500/50 bg-red-950/90 text-red-100',
            t.kind === 'warning' && 'border-amber-500/50 bg-amber-950/90 text-amber-100',
            t.kind === 'success' && 'border-emerald-500/40 bg-ink-850/95 text-ink-100',
            t.kind === 'info' && 'border-ink-600 bg-ink-850/95 text-ink-100'
          )}
        >
          {t.message}
        </button>
      ))}
    </div>
  );
}
