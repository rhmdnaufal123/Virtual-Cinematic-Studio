import { useEffect, useRef, useState } from "react";
import { Engine, type EngineStats, type GateRect } from "@/engine/Engine";
import { engineRef } from "@/app/engineRef";
import { useEditor } from "@/app/store";
import { ViewportOverlay } from "./ViewportOverlay";
import { importFiles } from "@/assets/Importer";
import {
  markWebgpuFailed,
  rendererReport,
  setPreferredBackend,
  type Backend,
  type RendererReport,
} from "@/engine/RendererHealth";

/**
 * Hosts the PlayCanvas canvas. A fresh canvas is created per mount so React StrictMode's double
 * mount never reuses a destroyed graphics context.
 */
export function Viewport({ onReady }: { onReady?: (e: Engine) => void }) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<RendererReport | null>(null);
  const [stats, setStats] = useState<EngineStats | null>(null);
  const [gate, setGate] = useState<GateRect | null>(null);
  /** Forced backend after a runtime failure: remounts the engine on WebGL 2 without reloading. */
  const [force, setForce] = useState<Backend | undefined>(undefined);

  useEffect(() => {
    const host = hostRef.current!;
    const canvas = document.createElement("canvas");
    canvas.className = "absolute inset-0 block outline-none";
    canvas.setAttribute("aria-label", "3D viewport");
    host.prepend(canvas);
    let cancelled = false;
    const eng = new Engine(canvas, {
      onStats: setStats,
      onGate: setGate,
      onError: (m) => useEditor.getState().toast(m, "error"),
      onFatal: (reason) => {
        if (cancelled) return;
        // WebGPU started but can't draw here: remember it and start again on WebGL 2
        markWebgpuFailed(reason);
        useEditor
          .getState()
          .toast(
            `WebGPU failed on this device (${reason}). Switched to WebGL 2 — your scene is unchanged.`,
            "warning",
            9000,
          );
        setForce("webgl2");
      },
    });
    // start on the next task: React StrictMode mounts, unmounts and mounts again synchronously, and a
    // second GPU device created while the first is torn down can be lost on WebGPU (black screen)
    const timer = setTimeout(() => void start(), 0);
    const start = () =>
      eng
        .init(force)
        .then(() => {
          if (cancelled) {
            eng.destroy();
            return;
          }
          engineRef.current = eng;
          (window as unknown as { __vcs?: Engine }).__vcs = eng;
          (window as unknown as { __vcsStore?: typeof useEditor }).__vcsStore =
            useEditor;
          onReady?.(eng);
        })
        .catch((e: Error) => {
          console.error(e);
          if (cancelled) return;
          if (force !== "webgl2" && eng.backend === "webgpu") {
            // initialisation failed half-way on WebGPU: retry on WebGL 2 before giving up
            markWebgpuFailed(e.message);
            setForce("webgl2");
            return;
          }
          setError(e.message);
          void rendererReport().then((r) => !cancelled && setReport(r));
        });
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (engineRef.current === eng) {
        engineRef.current = null;
        eng.destroy();
      }
      canvas.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [force]);

  const onDrop = (e: React.DragEvent) => {
    const eng = engineRef.current;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const pt =
      eng?.groundPointAt(e.clientX - rect.left, e.clientY - rect.top) ?? null;
    if (e.dataTransfer.files.length) {
      e.preventDefault();
      const files = Array.from(e.dataTransfer.files);
      void importFiles(files, { point: pt }).then((r) => {
        const ok = r.filter((x) => x.ok).length;
        const failed = r.filter((x) => !x.ok);
        useEditor
          .getState()
          .toast(
            failed.length
              ? `Imported ${ok}/${r.length}. ${failed[0].file}: ${failed[0].message}`
              : `Imported ${ok} file(s)`,
            failed.length ? (ok ? "warning" : "error") : "success",
          );
      });
      return;
    }
    const payload = e.dataTransfer.getData("application/x-vcs-item");
    if (!payload || !eng) return;
    e.preventDefault();
    window.dispatchEvent(
      new CustomEvent("vcs:drop-item", {
        detail: { payload: JSON.parse(payload), point: pt },
      }),
    );
  };

  return (
    <div
      ref={hostRef}
      className="relative h-full w-full overflow-hidden bg-black"
      onDragOver={(e) => {
        if (
          e.dataTransfer.types.includes("application/x-vcs-item") ||
          e.dataTransfer.types.includes("Files")
        )
          e.preventDefault();
      }}
      onDrop={onDrop}
    >
      <ViewportOverlay stats={stats} gate={gate} />
      {error && <RendererDiagnostics error={error} report={report} />}
    </div>
  );
}

/** Shown when neither WebGPU nor WebGL 2 could start: what was tried and what the device reports. */
function RendererDiagnostics({
  error,
  report,
}: {
  error: string;
  report: RendererReport | null;
}) {
  const text = report ? JSON.stringify({ error, ...report }, null, 2) : error;
  const row = (k: string, v: string, ok?: boolean) => (
    <div className="flex gap-2">
      <span className="w-28 shrink-0 text-ink-400">{k}</span>
      <span
        className={
          ok === undefined
            ? "text-ink-200"
            : ok
              ? "text-emerald-300"
              : "text-red-300"
        }
      >
        {v}
      </span>
    </div>
  );
  return (
    <div
      className="absolute inset-0 overflow-auto p-4"
      data-testid="renderer-diagnostics"
    >
      <div className="mx-auto mt-6 max-w-lg rounded-lg border border-red-500/40 bg-ink-850 p-5 text-[12px]">
        <div className="mb-2 text-base font-semibold text-red-300">
          The 3D view could not start
        </div>
        <div className="mb-3 text-ink-300">{error}</div>
        {report ? (
          <div className="space-y-1 rounded-md bg-ink-900 p-3 font-mono text-[11px]">
            {row(
              "WebGPU",
              report.webgpu.ok
                ? `OK ${[report.webgpu.info?.vendor, report.webgpu.info?.architecture].filter(Boolean).join(" ")}`
                : (report.webgpu.reason ?? "unavailable"),
              report.webgpu.ok,
            )}
            {row(
              "WebGL 2",
              report.webgl2.ok
                ? `OK ${report.webgl2.renderer ?? ""}`
                : (report.webgl2.reason ?? "unavailable"),
              report.webgl2.ok,
            )}
            {report.failure &&
              row("Earlier failure", report.failure.reason, false)}
            {row("Preference", report.preference)}
            {row(
              "Screen",
              `${window.innerWidth}×${window.innerHeight} @${report.devicePixelRatio}x${report.touch ? " · touch" : ""}`,
            )}
            {row("Browser", report.userAgent)}
          </div>
        ) : (
          <div className="text-ink-400">Collecting device information…</div>
        )}
        <ul className="mt-3 list-disc space-y-1 pl-5 text-ink-300">
          <li>
            Update the browser (Safari: update iPadOS / iOS; Chrome / Edge:
            latest version).
          </li>
          <li>
            Turn off Low Power Mode, close other tabs using 3D, then reload.
          </li>
          <li>
            Safari: Settings → Apps → Safari → Advanced → Feature Flags — make
            sure WebGL 2 is not disabled.
          </li>
          <li>
            Chrome: chrome://gpu shows whether hardware acceleration is
            available.
          </li>
        </ul>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            className="h-11 rounded-md border border-ink-600 bg-ink-750 px-4 hover:bg-ink-700"
            onClick={() => location.reload()}
          >
            Reload
          </button>
          <button
            type="button"
            className="h-11 rounded-md border border-ink-600 bg-ink-750 px-4 hover:bg-ink-700"
            onClick={() => {
              setPreferredBackend("webgl2");
              location.reload();
            }}
          >
            Force WebGL 2 and reload
          </button>
          <button
            type="button"
            className="h-11 rounded-md border border-ink-600 bg-ink-750 px-4 hover:bg-ink-700"
            onClick={() => void navigator.clipboard?.writeText(text)}
          >
            Copy diagnostics
          </button>
        </div>
      </div>
    </div>
  );
}
