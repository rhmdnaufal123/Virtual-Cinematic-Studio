/**
 * Import Manager: every online import runs as a job through explicit stages, each with a
 * timeout, so a job always ends as Completed, Failed or Cancelled — never stuck after the
 * download. Completed is only set once the asset is loaded by the engine and the scene object
 * exists. A failed or cancelled job undoes what it created (scene objects, stored files,
 * project asset entries), so a retry never makes duplicates.
 *
 * Jobs are queued; how many run at once depends on the device (phone 1, tablet 2, desktop 3).
 */

export type ImportState =
  | 'idle'
  | 'queued'
  | 'searching'
  | 'preparing'
  | 'downloading'
  | 'downloaded'
  | 'verifying'
  | 'extracting'
  | 'parsing'
  | 'loading'
  | 'creating'
  | 'finalizing'
  | 'completed'
  | 'failed'
  | 'cancelled';

export const STATE_LABEL: Record<ImportState, string> = {
  idle: 'Idle',
  queued: 'Queued',
  searching: 'Searching',
  preparing: 'Preparing',
  downloading: 'Downloading',
  downloaded: 'Download complete',
  verifying: 'Verifying',
  extracting: 'Extracting',
  parsing: 'Parsing',
  loading: 'Loading assets',
  creating: 'Creating scene objects',
  finalizing: 'Finalizing',
  completed: 'Completed',
  failed: 'Failed',
  cancelled: 'Cancelled'
};

/** Overall progress (0–1) at the start of each stage; downloads fill 0–0.5 by bytes. */
const STAGE_BASE: Partial<Record<ImportState, number>> = {
  preparing: 0,
  downloading: 0,
  downloaded: 0.5,
  verifying: 0.55,
  extracting: 0.58,
  parsing: 0.65,
  loading: 0.75,
  creating: 0.95,
  finalizing: 0.98,
  completed: 1
};
const STAGE_SPAN: Partial<Record<ImportState, number>> = { downloading: 0.5, loading: 0.2, extracting: 0.07 };

export const ACTIVE_STATES: ImportState[] = ['queued', 'searching', 'preparing', 'downloading', 'downloaded', 'verifying', 'extracting', 'parsing', 'loading', 'creating', 'finalizing'];
export const isActive = (s: ImportState) => ACTIVE_STATES.includes(s);

export type ImportErrorKind =
  | 'timeout'
  | 'network'
  | 'interrupted'
  | 'invalid-file'
  | 'unsupported'
  | 'corrupted-archive'
  | 'texture'
  | 'material'
  | 'hierarchy'
  | 'memory'
  | 'gpu'
  | 'duplicate'
  | 'rate-limit'
  | 'auth'
  | 'storage'
  | 'cancelled'
  | 'unknown';

/** An error with a kind, so the UI can explain it and decide whether Retry makes sense. */
export class ImportError extends Error {
  constructor(
    public kind: ImportErrorKind,
    message: string,
    public retryable = kind !== 'unsupported' && kind !== 'invalid-file' && kind !== 'duplicate' && kind !== 'auth'
  ) {
    super(message);
    this.name = 'ImportError';
  }
}

/** Maps any thrown value to an ImportError with a readable message. */
export function classifyError(e: unknown): ImportError {
  if (e instanceof ImportError) return e;
  const err = e as Error & { name?: string };
  const msg = err?.message ?? String(e);
  if (err?.name === 'AbortError') return new ImportError('cancelled', 'Cancelled');
  if (err?.name === 'TimeoutError') return new ImportError('timeout', 'The server did not answer in time.');
  if (err?.name === 'SketchfabRateLimit' || /\b429\b|rate.?limit|limiting requests|download limit/i.test(msg)) return new ImportError('rate-limit', msg);
  if (err instanceof RangeError || /out of memory|allocation failed|array buffer allocation/i.test(msg)) return new ImportError('memory', `Not enough memory for this asset (${msg}). Try a smaller model or lower texture size.`);
  if (/token|401|not accepted|connect your/i.test(msg)) return new ImportError('auth', msg);
  if (/Failed to fetch|NetworkError|network error|Load failed|ERR_/i.test(msg)) return new ImportError('network', `Network error: ${msg}`);
  if (/texture|image/i.test(msg)) return new ImportError('texture', msg);
  if (/material/i.test(msg)) return new ImportError('material', msg);
  if (/webgl|webgpu|gpu|context lost|device lost/i.test(msg)) return new ImportError('gpu', msg);
  return new ImportError('unknown', msg);
}

export interface ImportJob {
  id: string;
  /** dedupe key, e.g. "sketchfab:<uid>" */
  key: string;
  provider: string;
  name: string;
  kind: string;
  state: ImportState;
  /** overall 0–1, or null while the stage cannot be measured (indeterminate) */
  progress: number | null;
  detail: string;
  error: string | null;
  errorKind: ImportErrorKind | null;
  retryable: boolean;
  attempts: number;
  queuedAt: number;
  startedAt: number | null;
  finishedAt: number | null;
  /** created by the job; kept when it completes, removed when it fails or is cancelled */
  assetIds: string[];
  objectIds: string[];
  message: string | null;
  /** state history with times (for diagnostics) */
  log: Array<{ state: ImportState; at: number; detail?: string }>;
}

export interface ImportContext {
  signal: AbortSignal;
  /** enter a stage; progress is the fraction of that stage (null = indeterminate) */
  stage(state: ImportState, fraction?: number | null, detail?: string): void;
  /** progress inside the current stage */
  progress(fraction: number | null, detail?: string): void;
  /** register an undo for something the job created (run in reverse order on failure / cancel) */
  onRollback(fn: () => void | Promise<void>): void;
  /** record what the job created */
  created(what: { assetId?: string; objectId?: string }): void;
  /** rejects when `ms` pass or the job is cancelled */
  timeout<T>(p: Promise<T>, ms: number, what: string): Promise<T>;
  /** cache shared across retries of this job (e.g. downloaded bytes) */
  cache: Map<string, unknown>;
  throwIfCancelled(): void;
}

export interface ImportOutcome {
  message: string;
}

export interface ImportSpec {
  key: string;
  provider: string;
  name: string;
  kind: string;
  run: (ctx: ImportContext) => Promise<ImportOutcome>;
}

interface Runtime {
  spec: ImportSpec;
  ac: AbortController | null;
  rollbacks: Array<() => void | Promise<void>>;
  cache: Map<string, unknown>;
  done: Promise<ImportJob>;
  resolve: (j: ImportJob) => void;
}

const HISTORY_KEY = 'vcs.importHistory';
const HISTORY_MAX = 30;

let seq = 0;

export class ImportManager {
  jobs: ImportJob[] = [];
  private rt = new Map<string, Runtime>();
  private listeners = new Set<() => void>();
  private running = 0;

  constructor(
    public maxConcurrent = 2,
    private persist = true
  ) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.jobs = [...this.jobs];
    for (const l of this.listeners) l();
  }

  private patch(job: ImportJob, p: Partial<ImportJob>) {
    const i = this.jobs.findIndex((j) => j.id === job.id);
    const next = { ...this.jobs[i], ...p };
    if (p.state && p.state !== this.jobs[i].state) next.log = [...next.log, { state: p.state, at: Date.now(), detail: p.detail }];
    this.jobs[i] = next;
    this.emit();
    return next;
  }

  get(id: string) {
    return this.jobs.find((j) => j.id === id) ?? null;
  }

  /** Queues an import; an active job with the same key is returned instead of a duplicate. */
  start(spec: ImportSpec): { job: ImportJob; done: Promise<ImportJob>; duplicate: boolean } {
    const active = this.jobs.find((j) => j.key === spec.key && isActive(j.state));
    if (active) return { job: active, done: this.rt.get(active.id)!.done, duplicate: true };
    const job: ImportJob = {
      id: `imp_${Date.now().toString(36)}_${seq++}`,
      key: spec.key,
      provider: spec.provider,
      name: spec.name,
      kind: spec.kind,
      state: 'queued',
      progress: 0,
      detail: '',
      error: null,
      errorKind: null,
      retryable: false,
      attempts: 0,
      queuedAt: Date.now(),
      startedAt: null,
      finishedAt: null,
      assetIds: [],
      objectIds: [],
      message: null,
      log: [{ state: 'queued', at: Date.now() }]
    };
    let resolve!: (j: ImportJob) => void;
    const done = new Promise<ImportJob>((r) => (resolve = r));
    this.rt.set(job.id, { spec, ac: null, rollbacks: [], cache: new Map(), done, resolve });
    this.jobs = [job, ...this.jobs];
    this.emit();
    this.pump();
    return { job, done, duplicate: false };
  }

  /** Cancels a queued or running job (its partial results are rolled back). */
  cancel(id: string) {
    const job = this.get(id);
    const rt = this.rt.get(id);
    if (!job || !rt || !isActive(job.state)) return;
    if (job.state === 'queued') {
      this.finish(job, 'cancelled', { error: null, message: 'Cancelled before it started' });
      return;
    }
    rt.ac?.abort(new DOMException('Import cancelled', 'AbortError'));
  }

  /** Runs a failed / cancelled job again (downloaded bytes are reused when cached). */
  retry(id: string): Promise<ImportJob> | null {
    const job = this.get(id);
    const rt = this.rt.get(id);
    if (!job || !rt || isActive(job.state) || job.state === 'completed') return null;
    if (this.jobs.some((j) => j.key === job.key && j.id !== id && isActive(j.state))) return null;
    let resolve!: (j: ImportJob) => void;
    rt.done = new Promise<ImportJob>((r) => (resolve = r));
    rt.resolve = resolve;
    rt.rollbacks = [];
    this.patch(job, { state: 'queued', progress: 0, detail: '', error: null, errorKind: null, retryable: false, finishedAt: null, assetIds: [], objectIds: [], message: null });
    this.pump();
    return rt.done;
  }

  /** Removes finished jobs from the list (they stay in the history). */
  clearFinished() {
    for (const j of this.jobs) if (!isActive(j.state)) this.rt.delete(j.id);
    this.jobs = this.jobs.filter((j) => isActive(j.state));
    this.emit();
  }

  dismiss(id: string) {
    const j = this.get(id);
    if (!j || isActive(j.state)) return;
    this.rt.delete(id);
    this.jobs = this.jobs.filter((x) => x.id !== id);
    this.emit();
  }

  /** Waits for a job to end. */
  wait(id: string): Promise<ImportJob> {
    const rt = this.rt.get(id);
    const j = this.get(id);
    if (!rt || !j) return Promise.reject(new Error('Unknown import job'));
    return isActive(j.state) ? rt.done : Promise.resolve(j);
  }

  history(): Array<{ name: string; provider: string; state: ImportState; at: number; error: string | null }> {
    try {
      return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? '[]');
    } catch {
      return [];
    }
  }

  private record(job: ImportJob) {
    if (!this.persist || typeof localStorage === 'undefined') return;
    const h = [{ name: job.name, provider: job.provider, state: job.state, at: job.finishedAt ?? Date.now(), error: job.error }, ...this.history()].slice(0, HISTORY_MAX);
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(h));
    } catch {
      /* storage full: history is optional */
    }
  }

  private pump() {
    while (this.running < this.maxConcurrent) {
      const next = [...this.jobs].reverse().find((j) => j.state === 'queued');
      if (!next) return;
      this.running++;
      void this.execute(next.id).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private finish(job: ImportJob, state: 'completed' | 'failed' | 'cancelled', p: Partial<ImportJob>) {
    const j = this.patch(job, { ...p, state, finishedAt: Date.now(), progress: state === 'completed' ? 1 : this.get(job.id)!.progress });
    this.record(j);
    this.rt.get(job.id)?.resolve(j);
    return j;
  }

  private async execute(id: string) {
    let job = this.get(id)!;
    const rt = this.rt.get(id)!;
    const ac = new AbortController();
    rt.ac = ac;
    job = this.patch(job, { state: 'preparing', startedAt: Date.now(), attempts: job.attempts + 1, progress: 0 });
    let current: ImportState = 'preparing';
    const overall = (state: ImportState, fraction: number | null) => {
      if (fraction === null) return null;
      const base = STAGE_BASE[state] ?? 0;
      return Math.min(0.99, base + (STAGE_SPAN[state] ?? 0) * Math.max(0, Math.min(1, fraction)));
    };
    const throwIfCancelled = () => {
      if (ac.signal.aborted) throw new DOMException('Import cancelled', 'AbortError');
    };
    const ctx: ImportContext = {
      signal: ac.signal,
      cache: rt.cache,
      throwIfCancelled,
      stage: (state, fraction = 0, detail = '') => {
        throwIfCancelled();
        current = state;
        job = this.patch(job, { state, progress: overall(state, fraction), detail });
      },
      progress: (fraction, detail) => {
        if (ac.signal.aborted) return;
        job = this.patch(job, { progress: overall(current, fraction), ...(detail !== undefined ? { detail } : {}) });
      },
      onRollback: (fn) => void rt.rollbacks.push(fn),
      created: ({ assetId, objectId }) => {
        job = this.patch(job, { assetIds: assetId ? [...job.assetIds, assetId] : job.assetIds, objectIds: objectId ? [...job.objectIds, objectId] : job.objectIds });
      },
      timeout: <T>(p: Promise<T>, ms: number, what: string) =>
        new Promise<T>((resolve, reject) => {
          const t = setTimeout(() => reject(new ImportError('timeout', `${what} did not finish within ${Math.round(ms / 1000)} s`)), ms);
          const onAbort = () => reject(new DOMException('Import cancelled', 'AbortError'));
          ac.signal.addEventListener('abort', onAbort, { once: true });
          p.then(resolve, reject).finally(() => {
            clearTimeout(t);
            ac.signal.removeEventListener('abort', onAbort);
          });
        })
    };
    try {
      const out = await rt.spec.run(ctx);
      throwIfCancelled();
      this.finish(job, 'completed', { message: out.message, detail: '', error: null, errorKind: null });
      rt.cache.clear(); // downloaded bytes are not needed after success
    } catch (e) {
      const err = ac.signal.aborted ? new ImportError('cancelled', 'Cancelled') : classifyError(e);
      // undo partial work in reverse order; a failing undo must not hide the original error
      for (const fn of [...rt.rollbacks].reverse()) {
        try {
          await fn();
        } catch (re) {
          console.warn('[import] rollback failed', re);
        }
      }
      rt.rollbacks = [];
      const cancelled = err.kind === 'cancelled';
      this.finish(job, cancelled ? 'cancelled' : 'failed', { error: cancelled ? null : err.message, errorKind: err.kind, retryable: cancelled || err.retryable, detail: `${STATE_LABEL[current]}`, assetIds: [], objectIds: [] });
    } finally {
      rt.ac = null;
    }
  }
}

/** Simultaneous imports per device class (iPad and phones have less memory to spare). */
export function concurrencyFor(device: 'phone' | 'tablet' | 'desktop'): number {
  return device === 'phone' ? 1 : device === 'tablet' ? 2 : 3;
}
