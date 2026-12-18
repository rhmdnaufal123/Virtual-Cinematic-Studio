import { useEffect, useState, useSyncExternalStore } from 'react';
import { imports } from '@/app/imports';
import { useEditor } from '@/app/store';
import { isActive, STATE_LABEL, type ImportJob } from '@/assets/ImportManager';
import { Icon } from '../components/Icon';
import { cx } from '../components/ui';

const subscribe = (fn: () => void) => imports.subscribe(fn);
const getJobs = () => imports.jobs;

/**
 * Import queue: every online import with its real stage, a measured progress bar (striped and
 * indeterminate while a stage cannot be measured), and Cancel / Retry / Dismiss. Hidden when
 * there are no jobs; collapses to a pill.
 */
export function ImportQueue() {
  const jobs = useSyncExternalStore(subscribe, getJobs);
  const [open, setOpen] = useState(true);
  const [showHistory, setShowHistory] = useState(false);
  const active = jobs.filter((j) => isActive(j.state));
  const nActive = active.length;
  // opens when an import starts; folds to a pill a few seconds after the last one ends
  useEffect(() => {
    if (nActive) {
      setOpen(true);
      return;
    }
    const t = setTimeout(() => setOpen(false), 5000);
    return () => clearTimeout(t);
  }, [nActive]);
  if (!jobs.length) return null;
  const failed = jobs.filter((j) => j.state === 'failed').length;
  if (!open)
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-3 z-[65] flex h-9 items-center gap-2 rounded-full border border-ink-600 bg-ink-850/95 px-3 text-[12px] text-ink-100 shadow-xl backdrop-blur"
        aria-label="Show imports"
      >
        <Icon name="download" size={14} className={active.length ? 'animate-pulse text-accent' : 'text-ink-400'} />
        {active.length ? `${active.length} importing` : failed ? `${failed} failed` : 'Imports'}
      </button>
    );
  const history = showHistory ? imports.history() : [];
  return (
    <div role="region" aria-label="Imports" className="fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] right-3 z-[65] flex max-h-[50vh] w-[min(92vw,340px)] flex-col rounded-xl border border-ink-600 bg-ink-850/95 shadow-2xl backdrop-blur">
      <div className="flex items-center gap-2 border-b border-ink-700 px-3 py-2">
        <Icon name="download" size={14} className="text-accent" />
        <span className="flex-1 text-[12px] font-semibold text-ink-100">Imports{active.length ? ` · ${active.length} active` : ''}</span>
        <button type="button" onClick={() => setShowHistory((v) => !v)} className="h-7 rounded px-2 text-[11px] text-ink-300 hover:bg-ink-700">
          {showHistory ? 'Queue' : 'History'}
        </button>
        <button type="button" onClick={() => imports.clearFinished()} title="Clear finished" className="h-7 rounded px-2 text-[11px] text-ink-300 hover:bg-ink-700">
          Clear
        </button>
        <button type="button" onClick={() => setOpen(false)} title="Minimise" aria-label="Minimise imports" className="grid h-7 w-7 place-items-center rounded text-ink-400 hover:bg-ink-700">
          <Icon name="x" size={14} />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto p-2">
        {showHistory ? (
          history.length ? (
            history.map((h, i) => (
              <div key={i} className="flex items-center gap-2 border-b border-ink-800 py-1.5 text-[11px] last:border-0">
                <span className={cx('h-2 w-2 shrink-0 rounded-full', h.state === 'completed' ? 'bg-emerald-400' : h.state === 'failed' ? 'bg-red-400' : 'bg-ink-500')} />
                <span className="min-w-0 flex-1 truncate text-ink-200" title={h.error ?? ''}>
                  {h.name}
                </span>
                <span className="shrink-0 text-ink-500">
                  {h.provider} · {STATE_LABEL[h.state]} · {new Date(h.at).toLocaleTimeString()}
                </span>
              </div>
            ))
          ) : (
            <div className="p-2 text-[11px] text-ink-500">No finished imports yet.</div>
          )
        ) : (
          jobs.map((j) => <JobRow key={j.id} job={j} />)
        )}
      </div>
    </div>
  );
}

function retry(j: ImportJob) {
  const p = imports.retry(j.id);
  if (!p) return;
  void p.then((r) => {
    const toast = useEditor.getState().toast;
    if (r.state === 'completed') toast(r.message ?? `Imported "${r.name}"`, 'success');
    else if (r.state === 'failed') toast(`Import failed: ${r.error}`, 'error');
  });
}

function JobRow({ job: j }: { job: ImportJob }) {
  const active = isActive(j.state);
  const pct = j.progress === null ? null : Math.round(j.progress * 100);
  return (
    <div className="mb-1.5 rounded-lg border border-ink-700 bg-ink-900/60 p-2 last:mb-0" data-import-state={j.state}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[12px] text-ink-100" title={j.name}>
            {j.name}
          </div>
          <div className={cx('truncate text-[11px]', j.state === 'failed' ? 'text-red-300' : j.state === 'completed' ? 'text-emerald-300' : 'text-ink-400')}>
            {STATE_LABEL[j.state]}
            {active && j.detail ? ` — ${j.detail}` : ''}
            {active && pct !== null ? ` · ${pct}%` : ''}
            {j.attempts > 1 ? ` · attempt ${j.attempts}` : ''}
          </div>
        </div>
        {active && (
          <button type="button" onClick={() => imports.cancel(j.id)} className="h-8 shrink-0 rounded-md border border-ink-600 px-2 text-[11px] text-ink-200 hover:bg-ink-700">
            Cancel
          </button>
        )}
        {(j.state === 'failed' || j.state === 'cancelled') && (
          <button type="button" onClick={() => retry(j)} className="h-8 shrink-0 rounded-md bg-accent px-2 text-[11px] font-semibold text-ink-950">
            Retry
          </button>
        )}
        {!active && (
          <button type="button" onClick={() => imports.dismiss(j.id)} title="Dismiss" aria-label={`Dismiss ${j.name}`} className="grid h-8 w-7 shrink-0 place-items-center text-ink-500 hover:text-ink-200">
            <Icon name="x" size={13} />
          </button>
        )}
      </div>
      {active && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-ink-700" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined} aria-busy={pct === null}>
          {pct === null ? <div className="vcs-indeterminate h-full w-1/3 rounded-full bg-accent/80" /> : <div className="h-full rounded-full bg-accent transition-[width] duration-200" style={{ width: `${pct}%` }} />}
        </div>
      )}
      {j.state === 'failed' && j.error && <div className="mt-1 text-[11px] leading-snug text-red-200/90">{j.error}</div>}
      {j.state === 'completed' && j.message && <div className="mt-1 line-clamp-2 text-[11px] leading-snug text-ink-400">{j.message}</div>}
    </div>
  );
}
