/**
 * Provider downloads as Import Manager jobs: queue, stages, cancel, retry, rollback. A job's
 * result reaches the caller through the provider download contract (progress, signal, result).
 */
import { imports } from '@/app/imports';
import { useEditor } from '@/app/store';
import { Storage } from '@/project/Storage';
import { STATE_LABEL, type ImportJob } from '../ImportManager';
import type { DownloadOptions, DownloadResult } from './types';

/** Bridges an Import Manager job to the provider download contract (progress, cancel, result). */
export async function followJob(id: string, done: Promise<ImportJob>, opts: { onProgress?: (p: number, label: string) => void; signal?: AbortSignal }, type: DownloadResult['type'] = 'model'): Promise<DownloadResult> {
  const off = imports.subscribe(() => {
    const j = imports.get(id);
    if (j) opts.onProgress?.(j.progress ?? 0, `${STATE_LABEL[j.state]}${j.detail ? ` — ${j.detail}` : ''}`);
  });
  const onAbort = () => imports.cancel(id);
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const j = await done;
    if (j.state === 'completed') return { assetIds: j.assetIds, type, message: j.message ?? 'Imported' };
    if (j.state === 'cancelled') throw new DOMException('Import cancelled', 'AbortError');
    throw new Error(j.error ?? 'Import failed');
  } finally {
    off();
    opts.signal?.removeEventListener('abort', onAbort);
  }
}

/**
 * Runs a simple download (HDRI, texture set) as a job: Downloading (measured when the provider
 * reports bytes) → Finalizing → Completed. Project assets the attempt added are removed again
 * when it fails or is cancelled.
 */
export function downloadJob(key: string, provider: string, name: string, kind: DownloadResult['type'], opts: DownloadOptions, fn: (o: DownloadOptions) => Promise<DownloadResult>): Promise<DownloadResult> {
  const { job, done } = imports.start({
    key,
    provider,
    name,
    kind,
    run: async (ctx) => {
      ctx.stage('preparing', 0, 'Checking the project');
      const before = new Set(useEditor.getState().project.assets.map((a) => a.id));
      ctx.onRollback(async () => {
        const st = useEditor.getState();
        for (const a of st.project.assets)
          if (!before.has(a.id) && a.provider === provider) {
            st.removeAsset(a.id);
            await Storage.deleteBlob(a.id).catch(() => undefined);
          }
      });
      ctx.stage('downloading', null, 'Requesting files');
      const r = await fn({ ...opts, signal: ctx.signal, onProgress: (p, label) => ctx.progress(p > 0 ? p : null, label) });
      ctx.stage('finalizing', 0, 'Applying');
      for (const id of r.assetIds) ctx.created({ assetId: id });
      return { message: r.message };
    }
  });
  return followJob(job.id, done, opts, kind);
}
