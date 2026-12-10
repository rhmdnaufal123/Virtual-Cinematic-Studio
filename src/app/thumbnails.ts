import { engineRef } from './engineRef';
import { THUMB_VERSION, type ThumbKind } from '@/engine/Thumbnails';

/**
 * Library thumbnails: rendered by the engine on demand, one at a time, cached in memory and in
 * the browser's Cache Storage (survives reloads and works offline in the installed app).
 * The cache name carries THUMB_VERSION, so a change to the models or the look re-renders them.
 */
const CACHE_NAME = `vcs-thumbs-v${THUMB_VERSION}`;
const mem = new Map<string, string>();
const failed = new Set<string>();
const listeners = new Map<string, Set<(url: string | null) => void>>();

type Job = { key: string; kind: ThumbKind; id: string; size: number; wanted: () => boolean };
const queue: Job[] = [];
let running = false;
let cleaned = false;

export const thumbKey = (kind: ThumbKind, id: string, size: number) => `${kind}/${encodeURIComponent(id)}/${size}`;

function cacheAvailable() {
  return typeof caches !== 'undefined' && window.isSecureContext;
}

async function fromCache(key: string): Promise<string | null> {
  if (!cacheAvailable()) return null;
  try {
    if (!cleaned) {
      cleaned = true;
      for (const n of await caches.keys()) if (n.startsWith('vcs-thumbs-') && n !== CACHE_NAME) void caches.delete(n);
    }
    const res = await (await caches.open(CACHE_NAME)).match(`thumb-cache/${key}`);
    if (!res) return null;
    return URL.createObjectURL(await res.blob());
  } catch {
    return null;
  }
}

async function toCache(key: string, dataUrl: string) {
  if (!cacheAvailable()) return;
  try {
    const blob = await (await fetch(dataUrl)).blob();
    await (await caches.open(CACHE_NAME)).put(`thumb-cache/${key}`, new Response(blob, { headers: { 'content-type': blob.type || 'image/jpeg' } }));
  } catch {
    /* quota or private mode: memory cache only */
  }
}

function emit(key: string, url: string | null) {
  for (const fn of listeners.get(key) ?? []) fn(url);
}

async function pump() {
  if (running) return;
  running = true;
  try {
    while (queue.length) {
      const job = queue.shift()!;
      if (mem.has(job.key) || failed.has(job.key)) {
        emit(job.key, mem.get(job.key) ?? null);
        continue;
      }
      if (!job.wanted()) continue; // scrolled away before its turn
      const cached = await fromCache(job.key);
      if (cached) {
        mem.set(job.key, cached);
        emit(job.key, cached);
        continue;
      }
      // the engine appears once the viewport has started; wait for it
      let e = engineRef.current;
      for (let i = 0; !e && i < 600; i++) {
        await new Promise((r) => setTimeout(r, 100));
        e = engineRef.current;
      }
      if (!e) {
        failed.add(job.key);
        emit(job.key, null);
        continue;
      }
      try {
        const url = await e.libraryThumbnail(job.kind, job.id, job.size);
        mem.set(job.key, url);
        emit(job.key, url);
        void toCache(job.key, url);
      } catch {
        failed.add(job.key);
        emit(job.key, null);
      }
      // let the editor draw a frame between thumbnails
      await new Promise((r) => setTimeout(r, 16));
    }
  } finally {
    running = false;
  }
}

/**
 * Asks for a thumbnail. `onReady` gets the image URL (or null when it could not be rendered:
 * the caller keeps its fallback). `wanted` is checked when the job's turn comes. Returns an
 * unsubscribe function.
 */
export function requestThumbnail(kind: ThumbKind, id: string, size: number, onReady: (url: string | null) => void, wanted: () => boolean = () => true, priority = false): () => void {
  const key = thumbKey(kind, id, size);
  const hit = mem.get(key);
  if (hit) {
    onReady(hit);
    return () => {};
  }
  if (failed.has(key)) {
    onReady(null);
    return () => {};
  }
  let set = listeners.get(key);
  if (!set) listeners.set(key, (set = new Set()));
  set.add(onReady);
  const job: Job = { key, kind, id, size, wanted };
  if (priority) queue.unshift(job);
  else queue.push(job);
  void pump();
  return () => {
    set!.delete(onReady);
  };
}

/** Synchronous lookup (memory only). */
export function cachedThumbnail(kind: ThumbKind, id: string, size: number): string | null {
  return mem.get(thumbKey(kind, id, size)) ?? null;
}

/** Drops every cached thumbnail (Settings / tests). */
export async function clearThumbnails() {
  mem.clear();
  failed.clear();
  if (cacheAvailable()) for (const n of await caches.keys()) if (n.startsWith('vcs-thumbs-')) await caches.delete(n);
}
