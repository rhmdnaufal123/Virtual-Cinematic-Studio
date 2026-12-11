import { useEffect, useRef, useState, type ReactNode } from "react";
import { useEditor } from "@/app/store";
import { engine } from "@/app/engineRef";
import type { EngineStats } from "@/engine/Engine";
import {
  MAX_LEVEL,
  diagnose,
  type Diagnosis,
} from "@/engine/PerformanceManager";
import { optimizeScene, restoreGraphics } from "@/app/performance";
import { Button, IconButton, cx } from "../components/ui";

const NA = (
  <span
    className="text-ink-500"
    title="This browser / device does not report it"
  >
    unavailable
  </span>
);

function Line({
  k,
  v,
  warn,
  title,
}: {
  k: string;
  v: ReactNode;
  warn?: boolean;
  title?: string;
}) {
  return (
    <div className="flex justify-between gap-2" title={title}>
      <span className="text-ink-400">{k}</span>
      <span
        className={cx(
          "text-right font-mono",
          warn ? "text-amber-300" : "text-ink-100",
        )}
      >
        {v}
      </span>
    </div>
  );
}

function Spark({
  values,
  max,
  target,
}: {
  values: number[];
  max: number;
  target: number;
}) {
  if (values.length < 2) return <div className="h-10" />;
  const w = 260;
  const h = 40;
  const pts = values
    .map(
      (v, i) =>
        `${((i / (values.length - 1)) * w).toFixed(1)},${(h - (Math.min(v, max) / max) * h).toFixed(1)}`,
    )
    .join(" ");
  const ty = h - (Math.min(target, max) / max) * h;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-10 w-full"
      aria-label="Frame rate history"
    >
      <line
        x1={0}
        x2={w}
        y1={ty}
        y2={ty}
        stroke="currentColor"
        strokeDasharray="3 3"
        className="text-ink-600"
      />
      <polyline
        points={pts}
        fill="none"
        stroke="currentColor"
        strokeWidth={1.5}
        className="text-accent"
      />
    </svg>
  );
}

const fmtDur = (s: number) =>
  s < 3600
    ? `${Math.floor(s / 60)} min ${Math.floor(s % 60)} s`
    : `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;

/**
 * Performance Monitor: live frame timing, scene load, engine-tracked GPU memory, adaptive quality
 * state, the long-session trend with its diagnosis, and maintenance actions. Values the browser
 * does not expose (GPU utilisation, total GPU memory, temperature) are shown as unavailable.
 */
export function PerformanceMonitor({ stats }: { stats: EngineStats | null }) {
  const open = useEditor((s) => !!s.ui.perfMonitor);
  const [hist, setHist] = useState<number[]>([]);
  const [diag, setDiag] = useState<Diagnosis | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const lastDiag = useRef(0);

  useEffect(() => {
    if (!stats || !open) return;
    if (!stats.idle) setHist((h) => [...h.slice(-119), stats.fps]);
    const now = performance.now();
    if (now - lastDiag.current > 10_000) {
      lastDiag.current = now;
      const e = engine();
      if (e) setDiag(diagnose(e.trend.samples));
    }
  }, [stats, open]);

  if (!open) return null;
  const e = engine();
  const close = () => useEditor.getState().setUi({ perfMonitor: false });
  const toast = useEditor.getState().toast;
  const st = stats;
  const cont = e?.containers.stats();
  const samples = e?.trend.samples ?? [];
  const session = samples.length ? samples[samples.length - 1].t : 0;
  const budget = st ? 1000 / Math.max(1, st.fpsLimit || st.targetFps) : 0;

  const run = async (label: string, fn: () => Promise<string> | string) => {
    setBusy(label);
    try {
      toast(await fn(), "success", 6000);
    } catch (err) {
      toast((err as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div
      data-testid="perf-monitor"
      className="pointer-events-auto absolute right-2 top-11 z-30 flex max-h-[calc(100%-3.5rem)] w-[300px] max-w-[calc(100%-1rem)] flex-col overflow-hidden rounded-lg border border-ink-700 bg-ink-900/95 text-[11px] shadow-xl backdrop-blur"
    >
      <div className="flex items-center gap-1 border-b border-ink-700 px-2 py-1">
        <span className="flex-1 font-semibold">Performance Monitor</span>
        {st?.idle && (
          <span
            className="rounded bg-emerald-500/15 px-1.5 text-[10px] text-emerald-300"
            title="Nothing is moving: the view renders on demand"
          >
            Idle · on demand
          </span>
        )}
        <IconButton
          icon={collapsed ? "chevdown" : "chevron"}
          title={collapsed ? "Expand" : "Collapse"}
          size={14}
          onClick={() => setCollapsed((c) => !c)}
        />
        <IconButton icon="x" title="Close" size={14} onClick={close} />
      </div>
      {!st ? (
        <div className="p-3 text-ink-400">Waiting for the renderer…</div>
      ) : (
        <div
          className={cx("space-y-2 overflow-y-auto p-2", collapsed && "hidden")}
        >
          <div>
            <div className="flex items-baseline gap-2">
              <span
                className={cx(
                  "text-2xl font-semibold tabular-nums",
                  st.fps < st.targetFps * 0.9 && !st.idle
                    ? "text-amber-300"
                    : "text-ink-50",
                )}
              >
                {st.fps.toFixed(0)}
              </span>
              <span className="text-ink-400">
                fps · target {st.targetFps}
                {st.fpsLimit ? ` · cap ${st.fpsLimit}` : ""}
              </span>
            </div>
            <Spark
              values={hist}
              max={Math.max(st.fpsLimit || 60, st.targetFps * 1.5)}
              target={st.targetFps}
            />
          </div>
          <section className="space-y-0.5">
            <Line k="Frame time" v={`${st.frameMs.toFixed(1)} ms`} />
            <Line
              k="Worst frame (0.5 s)"
              v={`${st.worstFrameMs.toFixed(0)} ms`}
              warn={st.worstFrameMs > budget * 3}
            />
            <Line
              k="CPU update / render"
              v={`${st.cpuUpdateMs.toFixed(1)} / ${st.cpuRenderMs.toFixed(1)} ms`}
            />
            <Line
              k="GPU frame time"
              v={st.gpuMs != null ? `${st.gpuMs.toFixed(1)} ms` : NA}
              title="Needs GPU timer queries (WebGPU timestamp-query or WebGL disjoint timer); most iPad browsers do not offer them"
            />
            <Line
              k="GPU utilisation"
              v={NA}
              title="Browsers do not expose GPU load"
            />
          </section>
          <section className="space-y-0.5 border-t border-ink-800 pt-1.5">
            <Line k="Draw calls" v={st.drawCalls} />
            <Line k="Primitives" v={`${(st.triangles / 1000).toFixed(1)}k`} />
            <Line k="Mesh instances" v={st.meshes} />
            <Line k="Objects / lights" v={`${st.objects} / ${st.lights}`} />
          </section>
          <section className="space-y-0.5 border-t border-ink-800 pt-1.5">
            <Line k="Textures / buffers" v={`${st.textures} / ${st.buffers}`} />
            <Line
              k="Engine GPU allocations"
              v={`${st.vramMB.toFixed(0)} MB (tex ${st.textureMB.toFixed(0)})`}
              title="Textures and vertex / index buffers the engine created — an estimate of the app's own use, not the GPU's real memory"
            />
            <Line
              k="GPU memory (device)"
              v={NA}
              title="Browsers do not report total or free GPU memory"
            />
            <Line
              k="JS heap"
              v={st.heapMB != null ? `${st.heapMB.toFixed(0)} MB` : NA}
              title="Reported by Chromium browsers only"
            />
            <Line
              k="Models loaded / idle"
              v={cont ? `${cont.containers} / ${cont.idleContainers}` : "—"}
            />
            <Line
              k="Thermal state"
              v={NA}
              title="No web API reports device temperature; the session trend infers likely throttling"
            />
          </section>
          <section className="space-y-0.5 border-t border-ink-800 pt-1.5">
            <Line
              k="Renderer"
              v={st.backend === "webgpu" ? "WebGPU" : "WebGL 2"}
            />
            <Line k="Drawing buffer" v={`${st.bufferW} × ${st.bufferH}`} />
            <Line
              k="Render scale"
              v={`${Math.round(st.renderScale * 100)} %`}
            />
            <Line
              k="Adaptive quality"
              v={
                st.adaptive ? `level ${st.adaptiveLevel} / ${MAX_LEVEL}` : "off"
              }
              warn={st.adaptiveLevel > 0}
            />
            {st.adaptiveNotes.length > 0 && (
              <ul className="ml-3 list-disc text-[10px] text-ink-400">
                {st.adaptiveNotes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
            <Line
              k="Device losses"
              v={st.deviceLosses}
              warn={st.deviceLosses > 0}
            />
          </section>
          <section className="space-y-1 border-t border-ink-800 pt-1.5">
            <div className="flex justify-between text-ink-400">
              <span>Session trend</span>
              <span>
                {fmtDur(session)} · {samples.length} samples
              </span>
            </div>
            {diag && (
              <div
                className={cx(
                  "rounded p-1.5 text-[10px]",
                  diag.kind === "stable"
                    ? "bg-emerald-500/10 text-emerald-200"
                    : diag.kind === "insufficient"
                      ? "bg-ink-800 text-ink-300"
                      : "bg-amber-500/10 text-amber-200",
                )}
                data-testid="perf-diagnosis"
              >
                <div className="font-medium">{diag.summary}</div>
                {diag.details.map((d) => (
                  <div key={d} className="text-ink-300">
                    {d}
                  </div>
                ))}
              </div>
            )}
          </section>
          <div className="grid grid-cols-2 gap-1 border-t border-ink-800 pt-2">
            <Button
              size="sm"
              onClick={() => (
                e?.resetStats(),
                setHist([]),
                setDiag(null),
                toast("Performance statistics reset", "info")
              )}
            >
              Reset stats
            </Button>
            <Button
              size="sm"
              disabled={!!busy}
              onClick={() =>
                void run("clear", () => {
                  const r = e?.clearUnused() ?? { containers: 0, textures: 0 };
                  return `Released ${r.containers} unused model(s) and ${r.textures} texture(s) from GPU memory.`;
                })
              }
            >
              Clear unused assets
            </Button>
            <Button
              size="sm"
              disabled={!!busy}
              onClick={() =>
                void run("optimize", () => optimizeScene((l) => setBusy(l)))
              }
              title="Reduce model textures to this device's limit and release unused GPU copies"
            >
              {busy && busy !== "clear" && busy !== "restore"
                ? "Optimizing…"
                : "Optimize scene"}
            </Button>
            <Button
              size="sm"
              variant={st.adaptive ? "default" : "primary"}
              onClick={() => {
                if (!e) return;
                e.setQuality({
                  ...e.quality,
                  adaptive: !e.quality.adaptive,
                  preset: "custom",
                });
                toast(
                  e.quality.adaptive
                    ? "Adaptive quality on"
                    : "Adaptive quality off",
                  "info",
                );
              }}
            >
              {st.adaptive ? "Disable adaptive" : "Enable adaptive quality"}
            </Button>
            <Button
              size="sm"
              className="col-span-2"
              onClick={() => (
                restoreGraphics(),
                toast(
                  "Graphics settings restored to the recommended preset for this device",
                  "info",
                )
              )}
            >
              Restore graphics settings
            </Button>
          </div>
          {busy && busy !== "clear" && (
            <div className="text-[10px] text-ink-400">{busy}</div>
          )}
        </div>
      )}
    </div>
  );
}
