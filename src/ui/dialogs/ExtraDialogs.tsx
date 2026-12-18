import { useEffect, useRef, useState } from 'react';
import { useEditor, useScene } from '@/app/store';
import { engine } from '@/app/engineRef';
import { Storage } from '@/project/Storage';
import { Cloud, type CloudUser } from '@/project/CloudClient';
import { sizeForCamera } from '@/export/Exporters';
import { downloadBlob } from '@/project/ProjectIO';
import { recommendedPreset } from '@/engine/Engine';
import { Button, Modal, NumberField, Select, TextField } from '../components/ui';
import { Icon } from '../components/Icon';
import { SketchfabConnect } from '../panels/SketchfabConnect';
import { CloudSync } from './CloudSync';

const S = () => useEditor.getState();
const close = () => S().setUi({ dialog: null });
const FPS = [23.976, 24, 25, 29.97, 30, 48, 50, 60];

/** Project-wide settings: name, scenes, the active scene's timeline, library and storage. */
export function ProjectSettingsDialog() {
  const project = useEditor((s) => s.project);
  const lastSavedAt = useEditor((s) => s.lastSavedAt);
  const scene = useScene();
  const [usage, setUsage] = useState<{ usage: number; quota: number } | null>(null);
  useEffect(() => void Storage.estimate().then(setUsage), []);
  const tl = scene.timeline;
  const assetBytes = project.assets.reduce((n, a) => n + a.size, 0);
  const third = project.assets.filter((a) => a.provider).length;
  return (
    <Modal title="Project settings" onClose={close} footer={<Button variant="primary" onClick={close}>Done</Button>}>
      <div className="space-y-4 text-[12px]" data-testid="project-settings">
        <label className="block">
          Project name
          <TextField value={project.name} onChange={(v) => v.trim() && S().renameProject(v)} />
        </label>
        <div>
          <div className="mb-1 font-medium">Scenes ({project.scenes.length})</div>
          <div className="space-y-1">
            {project.scenes.map((sc) => (
              <div key={sc.id} className="flex items-center gap-2">
                <TextField value={sc.name} onChange={(v) => v.trim() && S().renameScene(sc.id, v)} className="flex-1" />
                <span className="w-28 shrink-0 text-[11px] text-ink-400">
                  {Object.keys(sc.objects).length} objects · {sc.shots.length} shots
                </span>
                {sc.id === project.activeSceneId ? (
                  <span className="w-14 shrink-0 text-[11px] text-accent">active</span>
                ) : (
                  <Button size="sm" className="w-14 shrink-0" onClick={() => S().switchScene(sc.id)}>
                    Open
                  </Button>
                )}
              </div>
            ))}
          </div>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            Timeline frame rate ({scene.name})
            <Select value={tl.fps} onChange={(v) => S().mutateScene((sc) => void (sc.timeline.fps = Number(v)))} options={FPS.map((f) => ({ value: f, label: `${f} fps` }))} />
          </label>
          <label className="block">
            Duration (seconds)
            <NumberField value={tl.durationFrames / tl.fps} min={1} step={1} precision={2} unit="s" onChange={(v) => S().mutateScene((sc) => void (sc.timeline.durationFrames = Math.max(1, Math.round(v * sc.timeline.fps))))} />
          </label>
        </div>
        <p className="text-[11px] text-ink-400">
          Changing the frame rate keeps keyframes on their frame numbers (their time in seconds changes). Units are metric throughout: metres, millimetres for focal length, lux / candela for light.
        </p>
        <div className="grid grid-cols-2 gap-x-4 gap-y-1 rounded-md bg-ink-900 p-2 text-[11px]">
          <span className="text-ink-400">Assets</span>
          <span>
            {project.assets.length} ({(assetBytes / 1048576).toFixed(1)} MB) · {third} from online libraries
          </span>
          <span className="text-ink-400">Prefabs</span>
          <span>{project.prefabs?.length ?? 0}</span>
          <span className="text-ink-400">Created</span>
          <span>{new Date(project.createdAt).toLocaleString()}</span>
          <span className="text-ink-400">Last saved</span>
          <span>{lastSavedAt ? new Date(lastSavedAt).toLocaleString() : 'not yet this session'} · autosaves every 30 s</span>
          <span className="text-ink-400">Browser storage</span>
          <span>{usage ? `${(usage.usage / 1048576).toFixed(0)} MB used of ${(usage.quota / 1073741824).toFixed(1)} GB` : 'unknown'}</span>
          <span className="text-ink-400">Project id</span>
          <span className="truncate font-mono">{project.id}</span>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => S().setUi({ dialog: 'project' })}>
            <Icon name="folder" size={14} /> Projects & versions…
          </Button>
          <Button onClick={() => S().setUi({ dialog: 'graphics' })}>
            <Icon name="settings" size={14} /> Graphics settings…
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/** The person using the app: cloud account, connected services, this device. */
export function ProfileDialog() {
  const [user, setUser] = useState<CloudUser | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (!Cloud.token()) return setChecked(true);
    Cloud.me()
      .then(setUser)
      .catch(() => setUser(null))
      .finally(() => setChecked(true));
  }, []);
  const device = recommendedPreset();
  return (
    <Modal title="Profile & accounts" onClose={close} wide footer={<Button variant="primary" onClick={close}>Done</Button>}>
      <div className="space-y-4 text-[12px]" data-testid="profile">
        <section className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-full bg-ink-700 text-[14px] font-semibold">{user ? user.email[0].toUpperCase() : <Icon name="user" size={16} />}</div>
            <div>
              <div className="font-medium">{user ? user.email : checked ? 'Not signed in' : 'Checking…'}</div>
              <div className="text-[11px] text-ink-400">{user ? 'Cloud account on the companion server: projects and assets sync across devices.' : 'Projects are stored in this browser. Sign in below to sync with the companion server.'}</div>
            </div>
          </div>
          <CloudSync />
        </section>
        <section className="space-y-2">
          <div className="font-medium">Connected services</div>
          <SketchfabConnect />
          <div className="text-[11px] text-ink-400">Poly Haven and ambientCG need no account. Tokens are never shown again after saving.</div>
        </section>
        <section className="space-y-1">
          <div className="font-medium">This device</div>
          <div className="text-[11px] text-ink-400">
            Recommended graphics preset: {device} · renderer: {engine()?.backend === 'webgpu' ? 'WebGPU' : 'WebGL 2'} · {navigator.hardwareConcurrency || '?'} CPU threads
          </div>
        </section>
      </div>
    </Modal>
  );
}

/** One frame from the active camera at final quality, shown in the app (nothing is downloaded until Save). */
export function RenderPreviewDialog() {
  const scene = useScene();
  const [url, setUrl] = useState<string | null>(null);
  const [blob, setBlob] = useState<Blob | null>(null);
  const [busy, setBusy] = useState(false);
  const [blur, setBlur] = useState(1);
  const [ms, setMs] = useState(0);
  // closing the dialog cancels a render still running (the editor's quality comes back at once)
  const abort = useRef<AbortController | null>(null);
  useEffect(() => () => abort.current?.abort(), []);
  const run = async () => {
    const e = engine();
    if (!e || !scene.activeCameraId) return;
    setBusy(true);
    abort.current?.abort();
    const ctl = (abort.current = new AbortController());
    try {
      const { width, height } = sizeForCamera(1280);
      const t0 = performance.now();
      const b = await e.screenshot(width, height, 'image/png', 0.92, null, { quality: 'final', motionBlur: blur, signal: ctl.signal });
      if (ctl.signal.aborted) return;
      setMs(performance.now() - t0);
      setBlob(b);
      setUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return URL.createObjectURL(b);
      });
    } catch (err) {
      if (!ctl.signal.aborted) S().toast((err as Error).message, 'error');
    } finally {
      if (!ctl.signal.aborted) setBusy(false);
    }
  };
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return; // React dev mode mounts effects twice
    started.current = true;
    void run();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);
  return (
    <Modal
      title="Render preview"
      onClose={() => !busy && close()}
      wide
      footer={
        <>
          <Button onClick={close} disabled={busy}>
            Close
          </Button>
          <Button onClick={() => void run()} disabled={busy}>
            Re-render
          </Button>
          <Button variant="primary" disabled={!blob || busy} onClick={() => blob && downloadBlob(blob, `${scene.name.replace(/[^\w-]+/g, '_')}-frame${Math.round(S().playback.frame)}.png`)}>
            <Icon name="download" size={14} /> Save PNG
          </Button>
        </>
      }
    >
      <div className="space-y-2 text-[12px]" data-testid="render-preview">
        {!scene.activeCameraId ? (
          <div className="rounded bg-amber-500/10 p-2 text-amber-200">Add a camera first.</div>
        ) : (
          <div className="grid min-h-48 place-items-center overflow-hidden rounded-md bg-black">
            {url ? <img src={url} alt="Render preview" className={busy ? 'opacity-40' : ''} /> : <span className="p-8 text-ink-400">Rendering…</span>}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 text-ink-400">
          <span>Active camera, current frame, Final quality (as the Render dialog), 1280 px wide.</span>
          <label className="flex items-center gap-1">
            Motion blur
            <Select
              value={blur}
              onChange={(v) => setBlur(Number(v))}
              options={[
                { value: 1, label: 'Off' },
                { value: 8, label: '8 samples' }
              ]}
            />
          </label>
          {ms > 0 && !busy && <span>rendered in {(ms / 1000).toFixed(1)} s</span>}
        </div>
      </div>
    </Modal>
  );
}
