import { ImportError } from '../ImportManager';
/** Fetch helpers with progress, used by the online providers. */

export async function fetchJson<T>(url: string, signal?: AbortSignal, init: RequestInit = {}): Promise<T> {
  const r = await fetch(url, { ...init, signal });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} — ${url.split('?')[0]}`);
  return (await r.json()) as T;
}

/**
 * Downloads bytes with progress. A download that receives nothing for `stallMs` (default 30 s)
 * is aborted as a timeout; a connection dropped mid-stream is reported as interrupted (not as a
 * finished download).
 */
export async function fetchBytes(url: string, onProgress?: (loaded: number, total: number) => void, signal?: AbortSignal, init: RequestInit = {}, stallMs = 30000): Promise<Uint8Array> {
  const ac = new AbortController();
  let stalled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const arm = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      stalled = true;
      ac.abort();
    }, stallMs);
  };
  const onAbort = () => ac.abort(signal?.reason);
  if (signal?.aborted) throw new DOMException('Download cancelled', 'AbortError');
  signal?.addEventListener('abort', onAbort, { once: true });
  const fail = (e: unknown): never => {
    if (signal?.aborted) throw new DOMException('Download cancelled', 'AbortError');
    if (stalled) throw new ImportError('timeout', `The download stalled (no data for ${Math.round(stallMs / 1000)} s).`);
    throw e;
  };
  try {
    arm();
    const r = await fetch(url, { ...init, signal: ac.signal }).catch(fail);
    if (!r.ok) {
      // the companion backend answers errors as { error }; show that rather than the bare status
      const body = r.headers.get('content-type')?.includes('json') ? ((await r.json().catch(() => null)) as { error?: string } | null) : null;
      if (r.status === 429) throw new ImportError('rate-limit', body?.error ?? 'Too many requests — try again in a minute.');
      throw new Error(body?.error ?? `${r.status} ${r.statusText} — ${url.split('?')[0]}`);
    }
    const total = Number(r.headers.get('content-length') ?? 0);
    if (!r.body) return new Uint8Array(await r.arrayBuffer().catch(fail));
    const reader = r.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    for (;;) {
      arm();
      let res: ReadableStreamReadResult<Uint8Array>;
      try {
        res = await reader.read();
      } catch (e) {
        fail(e);
        throw new ImportError('interrupted', `The download was interrupted after ${(loaded / 1048576).toFixed(1)} MB (${(e as Error).message}).`);
      }
      if (res.done) break;
      chunks.push(res.value);
      loaded += res.value.byteLength;
      onProgress?.(loaded, total);
    }
    if (total && loaded < total) throw new ImportError('interrupted', `The download ended early (${loaded} of ${total} bytes).`);
    const out = new Uint8Array(loaded);
    let o = 0;
    for (const c of chunks) {
      out.set(c, o);
      o += c.byteLength;
    }
    return out;
  } finally {
    if (timer) clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}

let backendState: Promise<BackendHealth | null> | null = null;

export interface BackendHealth {
  ok: boolean;
  version: string;
  providers: Record<string, { enabled: boolean; reason?: string }>;
  auth: boolean;
}

/** Companion backend (server/index.mjs) availability, cached for the session. */
export function backendHealth(force = false): Promise<BackendHealth | null> {
  if (!backendState || force)
    backendState = fetch('/api/health', { signal: AbortSignal.timeout(4000) })
      .then(async (r) => (r.ok && r.headers.get('content-type')?.includes('json') ? ((await r.json()) as BackendHealth) : null))
      .catch(() => null);
  return backendState;
}
