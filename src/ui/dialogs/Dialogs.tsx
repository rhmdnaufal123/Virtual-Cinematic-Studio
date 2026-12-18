import { DRS_FIXED, drsMode, withDrsMode, type DrsMode } from '@/engine/PerformanceManager';
import { pickerAccept } from '@/platform/Android';
import { ProfileDialog, ProjectSettingsDialog, RenderPreviewDialog } from './ExtraDialogs';
import { SketchfabBrowser } from './SketchfabBrowser';
import { CustomizeUiDialog } from './CustomizeUiDialog';
import { EnvironmentImportDialog } from './EnvironmentImportDialog';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useEditor, useScene } from '@/app/store';
import { engine } from '@/app/engineRef';
import { loadTemplate } from '@/app/actions';
import { SHORTCUTS } from '@/app/shortcuts';
import { PROJECT_TEMPLATES } from '@/project/Templates';
import { Storage, type ProjectSummary, type VersionEntry } from '@/project/Storage';
import { exportProjectJson, exportProjectZip, importProjectFile, openProject, saveProject, validateProject } from '@/project/ProjectIO';
import { QUALITY_PRESETS, type QualityPreset, type QualitySettings } from '@/engine/CineView';
import { preferredBackend, recommendedPreset, setPreferredBackend } from '@/engine/Engine';
import { clearWebgpuFailure, webgpuFailure } from '@/engine/RendererHealth';
import { RESOLUTION_PRESETS, renderImageSequence, renderStill, renderVideo, sizeForCamera, videoSupport } from '@/export/Exporters';
import { Button, Modal, NumberField, Select, Slider, Tabs, Toggle, cx } from '../components/ui';
import { Icon } from '../components/Icon';
import { ImportDropZone } from '../panels/AssetPanels';
import { CloudSync } from './CloudSync';
import { UpscalingSection, useNativeState } from './UpscalingSection';

const S = () => useEditor.getState();
const close = () => S().setUi({ dialog: null });

function TemplateGrid() {
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
      {PROJECT_TEMPLATES.map((t) => (
        <button key={t.id} type="button" onClick={() => (!S().dirty || confirm('Discard unsaved changes in the current project?')) && loadTemplate(t.id)} className="rounded-lg border border-ink-700 bg-ink-800 p-3 text-left hover:border-accent/60 hover:bg-ink-750">
          <div className="text-[13px] font-semibold">{t.name}</div>
          <div className="mt-0.5 line-clamp-3 text-[11px] leading-4 text-ink-400">{t.description}</div>
        </button>
      ))}
    </div>
  );
}

function RecentProjects({ limit }: { limit?: number }) {
  const [list, setList] = useState<ProjectSummary[] | null>(null);
  useEffect(() => void Storage.listProjects().then(setList).catch(() => setList([])), []);
  if (!list?.length) return null;
  return (
    <div>
      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Recent projects</div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {list.slice(0, limit ?? list.length).map((p) => (
          <button key={p.id} type="button" onClick={() => void openProject(p.id).catch((e) => S().toast(e.message, 'error'))} className="overflow-hidden rounded-lg border border-ink-700 bg-ink-800 text-left hover:border-accent/60">
            {p.thumbnail ? <img src={p.thumbnail} alt="" className="aspect-video w-full object-cover" /> : <div className="aspect-video w-full bg-ink-900" />}
            <div className="p-2">
              <div className="truncate text-[12px] font-medium">{p.name}</div>
              <div className="text-[10px] text-ink-400">{new Date(p.updatedAt).toLocaleString()}</div>
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export function WelcomeDialog() {
  return (
    <Modal title="Virtual Cinematic Studio" onClose={close} wide>
      <div className="space-y-5">
        <div className="rounded-xl bg-gradient-to-br from-ink-800 to-ink-900 p-4">
          <div className="text-[18px] font-semibold">Plan your shots in 3D — before the shoot.</div>
          <p className="mt-1 max-w-2xl text-[12px] leading-5 text-ink-300">
            Place real camera bodies and lenses, actors, props and lights in a set, block the action on a timeline, frame through the exact sensor gate and focal length, and export storyboards, shot lists and animatics.
          </p>
          <div className="mt-3 grid gap-2 text-[11px] text-ink-300 sm:grid-cols-4">
            {[
              ['1', 'Pick a template or environment'],
              ['2', 'Add characters, props and lights from the left panels'],
              ['3', 'Add a camera, choose body + lens, frame the shot (C)'],
              ['4', 'Animate with keys (K), capture shots, render']
            ].map(([n, t]) => (
              <div key={n} className="flex gap-2 rounded-lg bg-ink-900/70 p-2">
                <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-accent text-[11px] font-bold text-ink-950">{n}</span>
                {t}
              </div>
            ))}
          </div>
        </div>
        <RecentProjects limit={3} />
        <div>
          <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-ink-400">Start from a template</div>
          <TemplateGrid />
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="primary" onClick={close}>
            Continue current project
          </Button>
          <Button onClick={() => S().setUi({ dialog: 'shortcuts' })}>
            <Icon name="help" size={14} /> Controls
          </Button>
          <Button onClick={() => S().setUi({ dialog: 'import' })}>
            <Icon name="upload" size={14} /> Import files
          </Button>
        </div>
      </div>
    </Modal>
  );
}

export function TemplatesDialog() {
  return (
    <Modal title="New project" onClose={close} wide>
      <TemplateGrid />
    </Modal>
  );
}

const QUALITY_LABELS: Record<Exclude<QualityPreset, 'custom'>, string> = {
  cinematic: 'Ultra Cinematic',
  ultra: 'Desktop Ultra',
  high: 'Desktop High',
  medium: 'Medium',
  low: 'Low',
  'tablet-high': 'iPad / Tablet High',
  'tablet-balanced': 'iPad / Tablet Balanced',
  'tablet-performance': 'iPad / Tablet Performance',
  mobile: 'Mobile Performance'
};

export function GraphicsDialog() {
  const e = engine();
  const [q, setQ] = useState<QualitySettings | null>(e ? { ...e.quality } : null);
  const [backend, setBackend] = useState(preferredBackend());
  if (!e || !q) return null;
  const apply = (p: Partial<QualitySettings>, custom = true) => {
    const nq = { ...q, ...p, ...(custom ? { preset: 'custom' as const } : {}) };
    setQ(nq);
    e.setQuality(nq);
  };
  const preset = (p: Exclude<QualityPreset, 'custom'>) => apply({ preset: p, ...QUALITY_PRESETS[p] }, false);
  const defaultPreset = recommendedPreset();
  return (
    <Modal
      title="Graphics settings"
      onClose={close}
      footer={
        <>
          <Button onClick={() => preset(defaultPreset)}>Restore default</Button>
          <Button variant="primary" onClick={close}>
            Done
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-[12px]">
        <div className="grid grid-cols-2 gap-1 sm:grid-cols-4">
          {(Object.keys(QUALITY_LABELS) as Array<Exclude<QualityPreset, 'custom'>>).map((p) => (
            <button key={p} type="button" onClick={() => preset(p)} className={cx('rounded-md px-2 py-1.5 font-medium leading-tight', q.preset === p ? 'bg-accent text-ink-950' : 'bg-ink-800 hover:bg-ink-700', p === defaultPreset && q.preset !== p && 'ring-1 ring-accent/50')} title={p === defaultPreset ? 'Recommended for this device' : undefined}>
              {QUALITY_LABELS[p]}
            </button>
          ))}
          <span className={cx('flex items-center justify-center rounded-md px-2 py-1.5 font-medium', q.preset === 'custom' ? 'bg-accent text-ink-950' : 'bg-ink-900 text-ink-500')} title="Any change below switches to Custom">
            Custom
          </span>
        </div>
        <div className="text-[11px] text-ink-400">Recommended for this device: {QUALITY_LABELS[defaultPreset]}</div>
        <div className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
          <label className="block">
            Render resolution ({Math.round(q.renderScale * 100)} %{(q.dynamicResolution ?? q.adaptive) && q.adaptive ? ', adaptive may lower it' : ''})
            <Slider value={q.renderScale} min={0.25} max={1.5} step={0.05} onChange={(v) => apply({ renderScale: v, dynamicResolution: q.adaptive && drsMode(q) === 'auto' })} />
            <span className="mt-1 flex gap-1">
              {[0.25, 0.5, 0.75, 1, 1.25].map((v) => (
                <button key={v} type="button" onClick={() => apply({ renderScale: v })} className={cx('flex-1 rounded px-1 py-0.5 text-[10px]', Math.abs(q.renderScale - v) < 0.01 ? 'bg-accent text-ink-950' : 'bg-ink-800 hover:bg-ink-700')}>
                  {v * 100}%
                </button>
              ))}
            </span>
          </label>
          <label className="block" title="Auto: adaptive quality lowers the resolution first when the frame rate drops (GPU time and FPS; on the native iPad app also the thermal state). A fixed value keeps the resolution; adaptive quality then only trims effects.">
            Render scale
            <Select
              value={drsMode(q)}
              onChange={(v: DrsMode) => apply(withDrsMode(q, v))}
              options={[{ value: 'auto' as DrsMode, label: 'Auto (adaptive)' }, ...DRS_FIXED.map((v) => ({ value: v as DrsMode, label: `${v} %` })), { value: 'custom' as DrsMode, label: `Custom (${Math.round(q.renderScale * 100)} %, slider)` }]}
            />
          </label>
          <label className="block">
            Frame-rate limit
            <Select value={q.fpsLimit ?? 0} onChange={(v) => apply({ fpsLimit: Number(v) })} options={[0, 24, 30, 60].map((n) => ({ value: n, label: n ? `${n} fps` : 'Off (display rate)' }))} />
          </label>
          <label className="block">
            Anisotropic filtering
            <Select value={q.anisotropy ?? 1} onChange={(v) => apply({ anisotropy: Number(v) })} options={[1, 2, 4, 8, 16].map((n) => ({ value: n, label: n === 1 ? 'Off' : `${n}×` }))} />
          </label>
          <label className="block" title="Real light components shared by LED strips, tubes and neon. Strips over budget keep their glow but light the scene with fewer lights.">
            LED strip lights (budget)
            <Select value={q.ledLights ?? 24} onChange={(v) => apply({ ledLights: Number(v) })} options={[4, 8, 12, 16, 24, 32, 48, 64].map((n) => ({ value: n, label: `${n} lights` }))} />
          </label>
          <label className="block">
            Max pixel ratio
            <Slider value={q.maxPixelRatio} min={0.5} max={3} step={0.25} onChange={(v) => apply({ maxPixelRatio: v })} />
          </label>
          <label className="block">
            Anti-aliasing (MSAA)
            <Select value={q.msaa} onChange={(v) => apply({ msaa: Number(v) as 1 | 2 | 4 })} options={[1, 2, 4].map((n) => ({ value: n, label: n === 1 ? 'Off' : `${n}×` }))} />
          </label>
          <label className="block">
            Shadow map size
            <Select value={q.shadowResolution} onChange={(v) => apply({ shadowResolution: Number(v) })} options={[512, 1024, 2048, 4096].map((n) => ({ value: n, label: String(n) }))} />
          </label>
          <label className="block">
            Clouds
            <Select
              value={q.clouds}
              onChange={(v) => apply({ clouds: v })}
              options={[
                { value: 'none', label: 'Off' },
                { value: 'flat', label: 'Flat' },
                { value: 'volumetric', label: 'Volumetric' }
              ]}
            />
          </label>
          <label className="block">
            Depth of field quality (preview)
            <Select
              value={q.dofQuality ?? 'balanced'}
              onChange={(v) => apply({ dofQuality: v })}
              options={[
                { value: 'performance', label: 'Performance' },
                { value: 'balanced', label: 'Balanced' },
                { value: 'cinematic', label: 'Cinematic' },
                { value: 'ultra', label: 'Ultra' }
              ]}
            />
          </label>
          <label className="block">
            Adaptive target FPS
            <NumberField value={q.targetFps} min={15} max={120} step={5} precision={0} onChange={(v) => apply({ targetFps: Math.round(v) })} />
          </label>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Toggle label="Temporal AA (TAA)" checked={q.taa} onChange={(v) => apply({ taa: v })} />
          <Toggle label="Ambient occlusion (SSAO)" checked={q.ssao} onChange={(v) => apply({ ssao: v })} />
          <Toggle label="Bloom" checked={q.bloom} onChange={(v) => apply({ bloom: v })} />
          <Toggle label="Depth of field" checked={q.dof} onChange={(v) => apply({ dof: v })} />
          <Toggle label="Shadows" checked={q.shadows} onChange={(v) => apply({ shadows: v })} />
          <Toggle label="Sky lighting (env. probe)" checked={q.skyLighting} onChange={(v) => apply({ skyLighting: v })} />
          <Toggle label="Lens flares" checked={q.lensFlares} onChange={(v) => apply({ lensFlares: v })} />
          <Toggle label="Film grain" checked={q.grain} onChange={(v) => apply({ grain: v })} />
          <Toggle label="Adaptive quality (gradual)" checked={q.adaptive} onChange={(v) => apply({ adaptive: v })} />
          <Toggle label="Render on demand when idle" checked={q.onDemand ?? true} onChange={(v) => apply({ onDemand: v })} />
          <Toggle label="Performance overlay" checked={useEditor.getState().overlays.stats} onChange={(v) => S().setOverlay('stats', v)} />
        </div>
        <UpscalingSection e={e} q={q} apply={apply} />
        <div className="rounded-lg border border-ink-700 bg-ink-900 p-3">
          <div className="flex items-center justify-between">
            <span>
              Renderer: <b className="text-accent">{e.backend === 'webgpu' ? 'WebGPU' : 'WebGL 2'}</b>
            </span>
            <Select
              className="w-48"
              value={backend}
              onChange={(v) => {
                setBackend(v);
                setPreferredBackend(v);
              }}
              options={[
                { value: 'auto', label: 'Auto (WebGPU → WebGL 2)' },
                { value: 'webgpu', label: 'Prefer WebGPU' },
                { value: 'webgl2', label: 'Force WebGL 2' }
              ]}
            />
          </div>
          <div className="mt-2 space-y-0.5 text-[11px] text-ink-300" data-testid="renderer-info">
            <div>
              GPU: <span className="text-ink-100">{e.gpuInfo || (e.device as unknown as { unmaskedRenderer?: string }).unmaskedRenderer || 'not reported by the browser'}</span>
            </div>
            <div>
              Fallback:{' '}
              {e.backendNote ? <span className="text-amber-300">{e.backendNote}</span> : e.backend === 'webgpu' ? <span className="text-emerald-300">none — WebGPU running and healthy</span> : <span>WebGL 2 selected</span>}
            </div>
            {webgpuFailure() && (
              <div className="flex items-center gap-2">
                <span>WebGPU is skipped on this device after a failure.</span>
                <Button
                  size="sm"
                  onClick={() => {
                    clearWebgpuFailure();
                    setPreferredBackend('auto');
                    void (S().dirty ? saveProject() : Promise.resolve()).then(() => location.reload());
                  }}
                >
                  Try WebGPU again
                </Button>
              </div>
            )}
          </div>
          {backend !== preferredBackend() || (backend === 'webgl2' && e.backend === 'webgpu') || (backend !== 'webgl2' && e.backend === 'webgl2' && 'gpu' in navigator) ? (
            <div className="mt-2 flex items-center gap-2 text-[11px] text-ink-300">
              Backend changes apply after reload.
              <Button size="sm" onClick={() => (S().dirty ? void saveProject().then(() => location.reload()) : location.reload())}>
                Save & reload
              </Button>
            </div>
          ) : null}
        </div>
      </div>
    </Modal>
  );
}

export function RenderDialog() {
  const scene = useScene();
  const cams = scene.order.map((id) => scene.objects[id]).filter((o) => o?.kind === 'camera');
  const [tab, setTab] = useState<'still' | 'video' | 'sequence'>('still');
  const [camId, setCamId] = useState(scene.activeCameraId ?? '');
  const [res, setRes] = useState<number>(1920);
  const [fmt, setFmt] = useState<'png' | 'jpeg'>('png');
  const [fps, setFps] = useState(scene.timeline.fps === 23.976 ? 24 : Math.round(scene.timeline.fps));
  const [range, setRange] = useState<[number, number]>([0, scene.timeline.durationFrames]);
  const [container, setContainer] = useState<'mp4' | 'webm'>('mp4');
  const [quality, setQuality] = useState<'high' | 'very-high'>('high');
  const [audio, setAudio] = useState(true);
  const [blur, setBlur] = useState(1);
  const [rq, setRq] = useState<'preview' | 'final'>('final');
  const [progress, setProgress] = useState<{ p: number; label: string } | null>(null);
  const [support, setSupport] = useState<Awaited<ReturnType<typeof videoSupport>> | null>(null);
  const abort = useRef<AbortController | null>(null);
  const size = useMemo(() => sizeForCamera(res, camId || null), [res, camId]);
  const native = useNativeState();
  const [mfxScale, setMfxScale] = useState(1);
  const mfxOk = !!native.caps?.metalfx.spatial;
  const mfxWhy = !native.native ? 'browsers cannot access Apple MetalFX; it needs the native iPad app.' : native.caps ? (native.caps.metalfx.reason ?? 'MTLFXSpatialScaler is not supported on this GPU.') : (native.error ?? 'waiting for the native host…');
  useEffect(() => void videoSupport(size.width, size.height).then(setSupport), [size.width, size.height]);
  const seconds = (range[1] - range[0]) / scene.timeline.fps;
  const run = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setProgress({ p: 0, label: 'Preparing…' });
    try {
      if (tab === 'still') {
        await renderStill({ width: size.width, height: size.height, format: fmt, cameraId: camId || null, motionBlur: blur, renderQuality: rq, metalFxScale: mfxOk ? mfxScale : 1 });
        S().toast('Image saved', 'success');
      } else if (tab === 'video') {
        const r = await renderVideo({ width: size.width, height: size.height, fps, startFrame: range[0], endFrame: range[1], cameraId: camId || null, container, includeAudio: audio, quality, motionBlur: blur, renderQuality: rq, signal: ac.signal, onProgress: (p, label) => setProgress({ p, label }) });
        S().toast(`Video saved (${r.method}, ${(r.blob.size / 1048576).toFixed(1)} MB)`, 'success');
      } else {
        await renderImageSequence({ width: size.width, height: size.height, fps, startFrame: range[0], endFrame: range[1], cameraId: camId || null, motionBlur: blur, renderQuality: rq, signal: ac.signal, onProgress: (p, label) => setProgress({ p, label }) });
        S().toast('Image sequence saved', 'success');
      }
    } catch (e) {
      if ((e as Error).name !== 'AbortError') S().toast(`Render failed: ${(e as Error).message}`, 'error');
      else S().toast('Render cancelled', 'warning');
    } finally {
      setProgress(null);
    }
  };
  return (
    <Modal
      title="Render"
      onClose={() => !progress && close()}
      footer={
        progress ? (
          <Button variant="danger" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        ) : (
          <>
            <Button onClick={close}>Close</Button>
            <Button variant="primary" disabled={!cams.length} onClick={() => void run()}>
              <Icon name={tab === 'still' ? 'image' : 'video'} size={14} /> Render {tab === 'still' ? 'image' : tab === 'video' ? 'video' : 'frames'}
            </Button>
          </>
        )
      }
    >
      <div className="space-y-3 text-[12px]">
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={[
            { value: 'still', label: 'Still image' },
            { value: 'video', label: 'Video' },
            { value: 'sequence', label: 'PNG sequence' }
          ]}
        />
        {!cams.length && <div className="rounded bg-amber-500/10 p-2 text-amber-200">Add a camera first — renders always come from a scene camera, never the editor view.</div>}
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            Camera
            <Select value={camId} onChange={setCamId} options={cams.map((c) => ({ value: c.id, label: c.name }))} />
          </label>
          <label className="block">
            Resolution
            <Select value={res} onChange={(v) => setRes(Number(v))} options={RESOLUTION_PRESETS.map((r) => ({ value: r.width, label: r.label }))} />
          </label>
        </div>
        <div className="text-ink-400">
          Output {size.width} × {size.height} px (camera delivery aspect {size.aspect.toFixed(2)}:1, no letterbox bars). Editor helpers, gizmos and overlays are never rendered.
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            Render quality
            <Select
              value={rq}
              onChange={setRq}
              options={[
                { value: 'final', label: 'Final (Ultra Cinematic settings)' },
                { value: 'preview', label: 'Preview (current editor settings)' }
              ]}
            />
          </label>
          <label className="block">
            Motion blur
            <Select
              value={blur}
              onChange={(v) => setBlur(Number(v))}
              options={[
                { value: 1, label: 'Off' },
                { value: 4, label: '4 samples / frame' },
                { value: 8, label: '8 samples / frame' },
                { value: 16, label: '16 samples / frame' }
              ]}
            />
          </label>
        </div>
        <div className="text-ink-400">
          {rq === 'final' ? 'Final renders with TAA, SSAO, 4096 shadows and 16× filtering for this render only; your editor graphics settings are restored afterwards.' : 'Preview uses the graphics settings of the editor (faster).'}
          {blur > 1 && ` Motion blur averages ${blur} renders spread over each camera's shutter (angle ÷ fps, e.g. 180° at 24 fps = 1/48 s), so rendering takes about ${blur}× longer.`}
        </div>
        {tab === 'still' ? (
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="block">
              Format
              <Select
                value={fmt}
                onChange={setFmt}
                options={[
                  { value: 'png', label: 'PNG (lossless)' },
                  { value: 'jpeg', label: 'JPEG' }
                ]}
              />
            </label>
            <label className="block" title={mfxOk ? 'Renders the still smaller and lets MTLFXSpatialScaler in the iPad app upscale it once to the output size.' : mfxWhy}>
              MetalFX Spatial upscale
              {mfxOk ? (
                <Select
                  value={mfxScale}
                  onChange={(v) => setMfxScale(Number(v))}
                  options={[
                    { value: 1, label: 'Off (render at output size)' },
                    { value: 0.75, label: 'Render 75 % → MetalFX' },
                    { value: 0.67, label: 'Render 67 % → MetalFX' },
                    { value: 0.5, label: 'Render 50 % → MetalFX' }
                  ]}
                />
              ) : (
                <div className="mt-0.5 rounded bg-ink-900 px-1.5 py-1 text-[11px] text-ink-400">Unavailable — {mfxWhy}</div>
              )}
            </label>
          </div>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-3">
              <label className="block">
                Frame rate
                <Select value={fps} onChange={(v) => setFps(Number(v))} options={[24, 25, 30, 60].map((f) => ({ value: f, label: `${f} fps` }))} />
              </label>
              <label className="block">
                From frame
                <NumberField value={range[0]} step={1} precision={0} min={0} onChange={(v) => setRange([Math.max(0, Math.round(v)), range[1]])} />
              </label>
              <label className="block">
                To frame
                <NumberField value={range[1]} step={1} precision={0} onChange={(v) => setRange([range[0], Math.min(scene.timeline.durationFrames, Math.max(range[0] + 1, Math.round(v)))])} />
              </label>
            </div>
            <div className="flex flex-wrap gap-1">
              {scene.shots.map((s) => (
                <button key={s.id} type="button" className="rounded bg-ink-800 px-2 py-0.5 text-[11px] hover:bg-ink-700" onClick={() => (setRange([s.startFrame, s.endFrame]), s.cameraObjectId && setCamId(s.cameraObjectId))}>
                  {s.number} {s.title}
                </button>
              ))}
            </div>
            <div className="text-ink-400">
              {seconds.toFixed(2)} s · {Math.round(seconds * fps)} frames
            </div>
            {tab === 'video' && (
              <>
                <div className="grid gap-2 sm:grid-cols-3">
                  <label className="block">
                    Container
                    <Select
                      value={container}
                      onChange={setContainer}
                      options={[
                        { value: 'mp4', label: 'MP4' },
                        { value: 'webm', label: 'WebM' }
                      ]}
                    />
                  </label>
                  <label className="block">
                    Quality
                    <Select
                      value={quality}
                      onChange={setQuality}
                      options={[
                        { value: 'high', label: 'High' },
                        { value: 'very-high', label: 'Very high' }
                      ]}
                    />
                  </label>
                  <div className="pt-4">
                    <Toggle label="Include timeline audio" checked={audio} onChange={setAudio} />
                  </div>
                </div>
                {support && (
                  <div className="rounded bg-ink-900 p-2 text-[11px] text-ink-300">
                    {support.hasWebCodecs ? (
                      <>
                        WebCodecs encoders at this size — MP4: {support.mp4.join(', ') || 'none'} · WebM: {support.webm.join(', ') || 'none'}. Rendering is offline and frame-accurate.
                      </>
                    ) : support.recorder ? (
                      'WebCodecs unavailable: falls back to MediaRecorder (real-time capture, WebM/MP4 depending on browser, no audio).'
                    ) : (
                      'This browser cannot encode video. Use PNG sequence instead.'
                    )}
                  </div>
                )}
              </>
            )}
          </>
        )}
        {progress && (
          <div>
            <div className="h-2 overflow-hidden rounded bg-ink-800">
              <div className="h-full bg-accent transition-all" style={{ width: `${Math.round(progress.p * 100)}%` }} />
            </div>
            <div className="mt-1 text-[11px] text-ink-300">{progress.label}</div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function ProjectDialog() {
  const project = useEditor((s) => s.project);
  const [list, setList] = useState<ProjectSummary[]>([]);
  const [versions, setVersions] = useState<VersionEntry[]>([]);
  const [tab, setTab] = useState<'projects' | 'versions' | 'cloud'>('projects');
  const file = useRef<HTMLInputElement>(null);
  const refresh = () => {
    void Storage.listProjects().then(setList);
    void Storage.listVersions(project.id).then(setVersions).catch(() => setVersions([]));
  };
  useEffect(refresh, [project.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Modal title="Projects" onClose={close} wide>
      <Tabs
        value={tab}
        onChange={setTab}
        tabs={[
          { value: 'projects', label: 'Local projects' },
          { value: 'versions', label: `Version history (${versions.length})` },
          { value: 'cloud', label: 'Cloud sync' }
        ]}
      />
      <div className="mt-3 text-[12px]">
        {tab === 'projects' && (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => S().setUi({ dialog: 'templates' })}>
                <Icon name="plus" size={14} /> New project
              </Button>
              <Button onClick={() => void saveProject().then(refresh)}>
                <Icon name="save" size={14} /> Save current
              </Button>
              <Button onClick={() => file.current?.click()}>
                <Icon name="upload" size={14} /> Open project file…
              </Button>
              <Button onClick={exportProjectJson}>Export JSON</Button>
              <Button onClick={() => void exportProjectZip()}>Export ZIP (with assets)</Button>
              <input ref={file} type="file" accept={pickerAccept('.json,.zip')} className="hidden" onChange={(e) => e.target.files?.[0] && void importProjectFile(e.target.files[0]).catch((err) => S().toast(err.message, 'error'))} />
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
              {list.map((p) => (
                <div key={p.id} className={cx('overflow-hidden rounded-lg border bg-ink-800', p.id === project.id ? 'border-accent' : 'border-ink-700')}>
                  {p.thumbnail ? <img src={p.thumbnail} alt="" className="aspect-video w-full object-cover" /> : <div className="aspect-video w-full bg-ink-900" />}
                  <div className="space-y-1 p-2">
                    <div className="truncate font-medium">{p.name}</div>
                    <div className="text-[10px] text-ink-400">
                      {p.scenes} scene(s) · {new Date(p.updatedAt).toLocaleString()}
                    </div>
                    <div className="flex gap-1">
                      <Button size="sm" disabled={p.id === project.id} onClick={() => void openProject(p.id)}>
                        Open
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={p.id === project.id}
                        onClick={() => {
                          if (confirm(`Delete “${p.name}” and its local assets? This cannot be undone.`)) void Storage.deleteProject(p.id).then(refresh);
                        }}
                      >
                        Delete
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            {!list.length && <div className="text-ink-400">No saved projects yet — your work autosaves every 30 seconds once changed.</div>}
          </div>
        )}
        {tab === 'versions' && (
          <div className="space-y-2">
            <div className="flex gap-2">
              <Button
                onClick={() => {
                  const l = prompt('Version label', `Version ${new Date().toLocaleString()}`);
                  if (l) void saveProject(l).then(refresh);
                }}
              >
                Save version now
              </Button>
              <span className="self-center text-ink-400">Autosave keeps a version every 10 minutes; the last 30 are kept.</span>
            </div>
            {versions.map((v) => (
              <div key={v.key} className="flex items-center gap-2 rounded border border-ink-700 bg-ink-800 p-2">
                <div className="flex-1">
                  <div className="font-medium">{v.label}</div>
                  <div className="text-[10px] text-ink-400">
                    {new Date(v.savedAt).toLocaleString()} · {v.doc.scenes.length} scene(s) · {v.doc.scenes.reduce((a, s) => a + Object.keys(s.objects).length, 0)} objects
                  </div>
                </div>
                <Button
                  size="sm"
                  onClick={() => {
                    if (!confirm(`Restore “${v.label}”? The current state is saved as a version first.`)) return;
                    void saveProject('Before restore').then(() => {
                      S().loadProject(validateProject(structuredClone(v.doc)));
                      S().toast(`Restored ${v.label}`, 'success');
                      close();
                    });
                  }}
                >
                  Restore
                </Button>
              </div>
            ))}
            {!versions.length && <div className="text-ink-400">No versions yet.</div>}
          </div>
        )}
        {tab === 'cloud' && <CloudSync />}
      </div>
    </Modal>
  );
}

export function ImportDialog() {
  const rows: Array<[string, string]> = [
    ['GLB / glTF', 'Native, including Draco, meshopt and KTX2/Basis compression. Multi-file glTF: drop the .gltf with its .bin and textures (or a ZIP). Animations and PBR materials are kept.'],
    ['OBJ (+MTL)', 'Converted to GLB in the browser; MTL diffuse colours applied.'],
    ['STL', 'Converted to GLB (Z-up → Y-up, mm → m when large).'],
    ['PLY', 'Mesh PLY → GLB; Gaussian-splat PLY → splat object.'],
    ['SOG', 'Compressed Gaussian splats.'],
    ['HDR', 'Radiance HDRI → environment lighting & sky.'],
    ['PNG / JPG / WebP / AVIF / KTX2 / Basis', 'Textures for the material editor (KTX2 / Basis stay GPU-compressed).'],
    ['MP3 / WAV / OGG / M4A / FLAC', 'Audio clips on the timeline (music, dialogue, SFX).'],
    ['ZIP', 'Expanded and imported; a ZIP with project.json opens as a project.'],
    ['JSON', 'Virtual Cinematic Studio project file.'],
    ['FBX / USD(Z) / EXR / BVH', 'Not decodable in the browser — the importer explains how to convert (e.g. Blender → GLB / HDR).']
  ];
  return (
    <Modal title="Import files" onClose={close} wide>
      <div className="grid gap-4 md:grid-cols-2">
        <ImportDropZone />
        <table className="text-[11px]">
          <tbody>
            {rows.map(([f, d]) => (
              <tr key={f} className="border-b border-ink-800 align-top">
                <td className="py-1 pr-2 font-medium text-ink-100">{f}</td>
                <td className="py-1 text-ink-400">{d}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-[11px] text-ink-400">Files stay on this device (IndexedDB) unless you export the project or use cloud sync. Make sure you have the rights to use imported assets.</p>
    </Modal>
  );
}

export function ShortcutsDialog() {
  return (
    <Modal title="Controls & shortcuts" onClose={close} wide>
      <div className="grid gap-4 md:grid-cols-2">
        {SHORTCUTS.map(([title, rows]) => (
          <div key={title}>
            <div className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-ink-400">{title}</div>
            <table className="w-full text-[12px]">
              <tbody>
                {rows.map(([k, d]) => (
                  <tr key={k} className="border-b border-ink-800">
                    <td className="py-1 pr-3">
                      <kbd className="rounded bg-ink-700 px-1.5 py-0.5 font-mono text-[11px]">{k}</kbd>
                    </td>
                    <td className="py-1 text-ink-300">{d}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ))}
      </div>
    </Modal>
  );
}

export function AboutDialog() {
  return (
    <Modal title="About Virtual Cinematic Studio" onClose={close}>
      <div className="space-y-3 text-[12px] leading-5 text-ink-300">
        <p>A browser-based cinematic previsualization tool built on the PlayCanvas Engine (MIT), React, Zustand and Tailwind CSS.</p>
        <div>
          <div className="font-semibold text-ink-100">What is simulated — and what is not</div>
          <ul className="list-disc pl-5">
            <li>Field of view, crop, gate, depth of field and exposure are computed from the sensor, focal length, focus distance, T-stop, ISO, shutter and ND with standard thin-lens / EV formulas.</li>
            <li>Bokeh, distortion, vignetting, chromatic aberration, flares and anamorphic streaks are real-time screen-space approximations, not ray-traced lens models.</li>
            <li>Lighting is real-time direct light with shadows plus sky / ambient lighting; there is no full global illumination.</li>
            <li>Fixture outputs are generic class values; camera and lens specs come from manufacturer data and are marked “verified” only after re-checking against the linked official page.</li>
            <li>Physics is a simple drop-and-settle simulation baked to keyframes.</li>
          </ul>
        </div>
        <div>
          <div className="font-semibold text-ink-100">Online content</div>
          <p>Poly Haven (CC0, “Powered by Poly Haven”), Sketchfab (per-model licences; downloads with your own connected Sketchfab account), ambientCG (CC0, via backend). Kenney, Smithsonian 3D, NASA and CGTrader are linked to their official sites; the app does not scrape them. No provider endorses this app.</p>
        </div>
        <p className="text-ink-400">Brand and product names of cameras, lenses and lights belong to their owners and are used only to identify the equipment being simulated.</p>
      </div>
    </Modal>
  );
}

export function Dialogs() {
  return (
    <>
      <MainDialog />
      <EnvironmentImportDialog />
    </>
  );
}

function MainDialog() {
  const d = useEditor((s) => s.ui.dialog);
  switch (d) {
    case 'customizeUi':
      return <CustomizeUiDialog />;
    case 'welcome':
      return <WelcomeDialog />;
    case 'templates':
      return <TemplatesDialog />;
    case 'graphics':
      return <GraphicsDialog />;
    case 'render':
    case 'export':
      return <RenderDialog />;
    case 'project':
      return <ProjectDialog />;
    case 'import':
      return <ImportDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'about':
      return <AboutDialog />;
    case 'projectSettings':
      return <ProjectSettingsDialog />;
    case 'profile':
      return <ProfileDialog />;
    case 'renderPreview':
      return <RenderPreviewDialog />;
    case 'sketchfab':
      return <SketchfabBrowser />;
    default:
      return null;
  }
}
