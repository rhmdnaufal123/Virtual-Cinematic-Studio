import { useEffect, useRef, useState } from 'react';
import { Engine, type EngineStats, type GateRect } from '@/engine/Engine';
import { engineRef } from '@/app/engineRef';
import { useEditor } from '@/app/store';
import { ViewportOverlay } from './ViewportOverlay';
import { importFiles } from '@/assets/Importer';

/**
 * Hosts the PlayCanvas canvas. A fresh canvas is created per mount so React StrictMode's double
 * mount never reuses a destroyed graphics context.
 */
export function Viewport({ onReady }: { onReady?: (e: Engine) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [stats, setStats] = useState<EngineStats | null>(null);
  const [gate, setGate] = useState<GateRect | null>(null);

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = document.createElement('canvas');
    canvas.className = 'absolute inset-0 block outline-none';
    canvas.setAttribute('aria-label', '3D viewport');
    host.prepend(canvas);
    let cancelled = false;
    const eng = new Engine(canvas, { onStats: setStats, onGate: setGate, onError: (m) => useEditor.getState().toast(m, 'error') });
    eng
      .init()
      .then(() => {
        if (cancelled) {
          eng.destroy();
          return;
        }
        engineRef.current = eng;
        (window as unknown as { __vcs?: Engine }).__vcs = eng;
        (window as unknown as { __vcsStore?: typeof useEditor }).__vcsStore = useEditor;
        onReady?.(eng);
      })
      .catch((e: Error) => {
        console.error(e);
        if (!cancelled) setError(e.message);
      });
    return () => {
      cancelled = true;
      if (engineRef.current === eng) {
        engineRef.current = null;
        eng.destroy();
      }
      canvas.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onDrop = (e: React.DragEvent) => {
    const eng = engineRef.current;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const pt = eng?.groundPointAt(e.clientX - rect.left, e.clientY - rect.top) ?? null;
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files);
      void importFiles(files, { point: pt }).then((r) => {
        const ok = r.filter((x) => x.ok).length;
        const failed = r.filter((x) => !x.ok);
        useEditor.getState().toast(failed.length ? `Imported ${ok}/${r.length}. ${failed[0].file}: ${failed[0].message}` : `Imported ${ok} file(s)`, failed.length ? (ok ? 'warning' : 'error') : 'success');
      });
      return;
    }
    const payload = e.dataTransfer.getData('application/x-vcs-item');
    if (!payload || !eng) return;
    e.preventDefault();
    window.dispatchEvent(new CustomEvent('vcs:drop-item', { detail: { payload: JSON.parse(payload), point: pt } }));
  };

  return (
    <div
      ref={hostRef}
      className="relative h-full w-full overflow-hidden bg-black"
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-vcs-item') || e.dataTransfer.types.includes('Files')) e.preventDefault();
      }}
      onDrop={onDrop}
    >
      <ViewportOverlay stats={stats} gate={gate} />
      {error && (
        <div className="absolute inset-0 grid place-items-center p-6 text-center">
          <div className="max-w-md rounded-lg border border-red-500/40 bg-ink-850 p-5">
            <div className="mb-2 text-base font-semibold text-red-300">Graphics initialisation failed</div>
            <div className="text-ink-300">{error}</div>
            <div className="mt-3 text-ink-400">This app needs WebGPU or WebGL 2. Try an up-to-date Chrome, Edge, Safari or Firefox.</div>
          </div>
        </div>
      )}
      {useEditor.getState().ui.dialog === null && null}
    </div>
  );
}
