/** Fetch helpers with progress, used by the online providers. */

export async function fetchJson<T>(url: string, signal?: AbortSignal, init: RequestInit = {}): Promise<T> {
  const r = await fetch(url, { ...init, signal });
  if (!r.ok) throw new Error(`${r.status} ${r.statusText} — ${url.split('?')[0]}`);
  return (await r.json()) as T;
}

export async function fetchBytes(url: string, onProgress?: (loaded: number, total: number) => void, signal?: AbortSignal, init: RequestInit = {}): Promise<Uint8Array> {
  const r = await fetch(url, { ...init, signal });
  if (!r.ok) {
    // the companion backend answers errors as { error }; show that rather than the bare status
    const body = r.headers.get('content-type')?.includes('json') ? ((await r.json().catch(() => null)) as { error?: string } | null) : null;
    throw new Error(body?.error ?? `${r.status} ${r.statusText} — ${url.split('?')[0]}`);
  }
  const total = Number(r.headers.get('content-length') ?? 0);
  if (!r.body) return new Uint8Array(await r.arrayBuffer());
  const reader = r.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress?.(loaded, total);
  }
  const out = new Uint8Array(loaded);
  let o = 0;
  for (const c of chunks) {
    out.set(c, o);
    o += c.byteLength;
  }
  return out;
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
