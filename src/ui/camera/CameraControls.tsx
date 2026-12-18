import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useEditor, useScene, navSpeed, SPEED_VALUES, type CameraControlMode, type SpeedPreset } from '@/app/store';
import { engine } from '@/app/engineRef';
import {
  addCameraKeyframe,
  cameraKeyFrames,
  clearFocusTarget,
  controlledCameraId,
  deleteCameraKeyframe,
  duplicateCameraKeyframe,
  focusDistanceTo,
  fullCameraReset,
  gotoCameraKeyframe,
  patchFocus,
  previewFocusPull,
  recordFocusPull,
  resetCameraPosition,
  resetSpeed,
  saveCameraHome,
  setCameraKeyInterp,
  setCameraMode,
  setFocusLocked,
  setFocusMode,
  setFocusTarget,
  stepCameraKeyframe,
  trackSelectedObject,
  updateCameraKeyframe
} from '@/app/cameraActions';
import { FOCUS_AREA_LABELS, FOCUS_MODE_LABELS, focusSettings } from '@/camera/Autofocus';
import { INTERPOLATION_LABELS } from '@/animation/Interpolation';
import { getLens } from '@/camera/LensDatabase';
import { formatDistance } from '@/camera/Optics';
import { RIG_LABELS } from '@/camera/CameraRig';
import { FOCUS_PRIORITY_LABELS, type FocusKeyPriority } from '@/camera/FocusAnimation';
import { EaseCurveEditor, FocusTrackCurve } from './FocusCurveEditor';
import type { FocusSettings, Interpolation, ObjectOfKind } from '@/project/types';
import { Icon } from '../components/Icon';
import { Button, NumberField, Select, Slider, Toggle, cx } from '../components/ui';
import { ObjectPicker } from '../components/ObjectPicker';
import { useUiCustom, type CameraBarGroup } from '../adaptive/uiCustom';

const INTERPS = Object.keys(INTERPOLATION_LABELS) as Interpolation[];
const MODE_LABEL: Record<CameraControlMode, string> = { manual: 'Manual', preview: 'Animation Preview', keyframe: 'Keyframe Edit' };
export const FOCUS_STATE_COLOR: Record<string, string> = { idle: '#9aa4b2', searching: '#e5e7eb', focusing: '#f5a524', locked: '#34d399', failed: '#f87171' };

function useControlledCamera(): ObjectOfKind<'camera'> | null {
  const scene = useScene();
  const id = controlledCameraId(scene);
  const o = id ? scene.objects[id] : null;
  return o?.kind === 'camera' ? (o as ObjectOfKind<'camera'>) : null;
}

/** A panel floating under its trigger, outside any scrolling strip (so it is never clipped). */
function Floating({ anchor, onClose, children, width = 320, label }: { anchor: { rect: DOMRect; el: HTMLElement }; onClose: () => void; children: ReactNode; width?: number; label: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor.el.contains(t)) return;
      // selects open native pickers outside the panel: keep the panel
      if ((t as HTMLElement).closest?.('[data-floating-keep]')) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('pointerdown', down, true);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [anchor, onClose]);
  const w = Math.min(width, window.innerWidth - 16);
  const left = Math.max(8, Math.min(anchor.rect.left, window.innerWidth - w - 8));
  const top = anchor.rect.bottom + 4;
  // portalled: the toolbar is its own stacking context, and the panel must sit above the
  // viewport's joysticks and touch tool strips
  return createPortal(
    <div ref={ref} role="dialog" aria-label={label} data-testid={`cam-panel-${label.toLowerCase().replace(/\s+/g, '-')}`} className="fixed z-[60] space-y-2 overflow-y-auto rounded-lg border border-ink-600 bg-ink-850 p-3 text-[12px] text-ink-100 shadow-2xl" style={{ left, top, width: w, maxHeight: `calc(100dvh - ${top + 8}px)` }}>
      {children}
    </div>,
    document.body
  );
}

/** Toolbar button: icon + short label, clear active / inactive state. */
function TB({ icon, label, title, active, onClick, disabled, testid, tone, short, children }: { icon?: string; label?: string; title: string; active?: boolean; onClick: (e: React.MouseEvent<HTMLButtonElement>) => void; disabled?: boolean; testid?: string; tone?: string; short?: boolean; children?: ReactNode }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      aria-pressed={active}
      disabled={disabled}
      data-testid={testid}
      onClick={onClick}
      className={cx(
        'ib flex h-8 shrink-0 items-center justify-center gap-1 rounded-md border px-2 text-[12px] transition-colors disabled:opacity-35',
        active ? 'border-accent bg-accent/20 text-accent' : 'border-transparent text-ink-200 hover:bg-ink-700'
      )}
      style={tone ? { color: tone } : undefined}
    >
      {icon && <Icon name={icon} size={15} />}
      {label && <span className={cx('whitespace-nowrap', short && 'sr-only')}>{label}</span>}
      {children}
    </button>
  );
}

const Sep = () => <div className="mx-0.5 h-5 w-px shrink-0 bg-ink-700" />;

/**
 * Camera Controls: one strip at the top of the viewport (above the work area, never over it)
 * with the camera selector, control modes, focus, keyframes, reset and settings, plus status.
 * Desktop shows labels; tablets get finger-sized buttons and scroll sideways if needed; phones
 * keep the main controls and put the rest under "More".
 */
/**
 * Camera Controls. Desktop: a full-width bar under the top bar. `floating` (tablet, phone): a
 * rounded strip over the viewport that scrolls sideways; on the phone it also shows Add Key
 * and the focus distance / exposure read-out (aperture · ISO · shutter).
 */
export function CameraControlsBar({ layout, floating = false }: { layout: 'desktop' | 'tablet' | 'phone'; floating?: boolean }) {
  const cam = useControlledCamera();
  const scene = useScene();
  const viewMode = useEditor((s) => s.viewMode);
  const mode = useEditor((s) => s.camControl.mode);
  const playing = useEditor((s) => s.playback.playing);
  const frame = useEditor((s) => Math.round(s.playback.frame));
  const unkeyed = useEditor((s) => s.unkeyed);
  const fui = useEditor((s) => s.focusUi);
  const [open, setOpen] = useState<{ id: string; rect: DOMRect; el: HTMLElement } | null>(null);
  const toggle = (id: string) => (e: React.MouseEvent<HTMLButtonElement>) => {
    const el = e.currentTarget;
    setOpen((o) => (o?.id === id ? null : { id, rect: el.getBoundingClientRect(), el }));
  };
  const close = () => setOpen(null);
  const cams = scene.order.map((id) => scene.objects[id]).filter((o) => o?.kind === 'camera');
  const keys = useMemo(() => cameraKeyFrames(scene, cam?.id ?? null), [scene, cam?.id]);
  const onKey = keys.includes(frame);
  const f = focusSettings(cam?.data.focus);
  const live = viewMode === 'camera';
  const isUnkeyed = !!cam && unkeyed.includes(cam.id);
  const phone = layout === 'phone';
  const short = layout !== 'desktop';
  const afOn = f.mode !== 'manual';
  const afState = fui && fui.cameraId === cam?.id ? fui : null;
  const hidden = useUiCustom((s) => s.custom.hiddenGroups);
  const show = (g: CameraBarGroup) => !hidden.includes(g);

  return (
    <div className={floating ? 'ui-scale pointer-events-auto relative max-w-full overflow-hidden rounded-xl border border-ink-700 bg-ink-900/90 shadow-lg backdrop-blur' : 'ui-scale relative z-20 shrink-0 border-b border-ink-700 bg-ink-900'} data-testid="camera-controls" data-floating={floating || undefined}>
      <div className="flex items-center gap-0.5 overflow-x-auto px-1.5 py-1 [scrollbar-width:thin]" role="toolbar" aria-label="Camera Controls">
        {layout === 'desktop' && <span className="mr-1 shrink-0 text-[10px] font-semibold uppercase tracking-wider text-ink-400">Camera Controls</span>}
        {/* 1. camera select + live status */}
        {show('camera') && (<>
        <TB icon="camera" label={cam ? cam.name : 'No camera'} title="Camera Select — the camera these controls act on" onClick={toggle('camera')} active={open?.id === 'camera'} testid="cc-camera" short={phone}>
          <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: live && cam ? '#34d399' : '#4b5563' }} title={live ? 'Looking through this camera' : 'Not looking through it'} />
          <Icon name="chevdown" size={11} />
        </TB>
        <Sep />
        </>)}
        {/* 2–4. control modes */}
        {show('modes') && (<>
        <TB icon="hand" label="Manual" title="Manual Mode — drive the camera with joysticks, keys, mouse or gamepad; its keys don't move it" active={mode === 'manual'} onClick={() => setCameraMode('manual')} disabled={!cam} testid="cc-manual" short={short} />
        <TB icon={playing ? 'pause' : 'play'} label="Preview" title={playing ? 'Animation Preview — pause' : 'Animation Preview — play the animation; the camera follows its keys'} active={mode === 'preview'} onClick={() => setCameraMode('preview')} disabled={!cam} testid="cc-preview" short={short} />
        <TB icon="keyedit" label="Keyframe Edit" title="Keyframe Edit — show the animation at the playhead, move the camera and update the key" active={mode === 'keyframe'} onClick={() => setCameraMode('keyframe')} disabled={!cam} testid="cc-keyframe" short={short} />
        <Sep />
        </>)}
        {/* 5–6. focus */}
        {show('focus') && (<>
        <TB title={`Autofocus (${afOn ? FOCUS_MODE_LABELS[f.mode] : 'off'}) — turns autofocus on; choose AF / AF-C / AF-S, area and tracking`} active={afOn} onClick={(e) => (cam && !afOn && setFocusMode(cam.id, 'af'), toggle('af')(e))} disabled={!cam} testid="cc-af">
          <span className="text-[11px] font-bold tracking-wide">{afOn ? FOCUS_MODE_LABELS[f.mode] : 'AF'}</span>
          {afOn && <span className="h-2 w-2 rounded-full" style={{ background: FOCUS_STATE_COLOR[afState?.state ?? 'idle'] }} data-testid="cc-af-state" data-state={afState?.state ?? 'idle'} />}
          {afOn && f.locked && <Icon name="lock" size={12} />}
        </TB>
        {!phone && (
          <TB title="Manual Focus — set the focus distance yourself (autofocus stops)" active={!afOn} onClick={(e) => (cam && afOn && setFocusMode(cam.id, 'manual'), toggle('mf')(e))} disabled={!cam} testid="cc-mf">
            <span className="text-[11px] font-bold tracking-wide">MF</span>
            {cam && <span className="tabular-nums text-[11px] text-ink-300">{formatDistance(afState?.distance ?? cam.data.settings.focusDistanceM)}</span>}
          </TB>
        )}
        <Sep />
        </>)}
        {/* keyframes */}
        {!phone && show('keys') && (
          <>
            <TB icon="stepb" title="Previous camera keyframe" onClick={() => stepCameraKeyframe(-1)} disabled={!cam || !keys.length} testid="cc-key-prev" />
            <TB icon="keyadd" label="Add Key" title="Add Keyframe — the camera's pose, focus, focal length and aperture at the playhead (control stays manual)" onClick={addCameraKeyframe} disabled={!cam} testid="cc-key-add" short={short} />
            <TB icon="key" label="Update" title={onKey ? 'Update Keyframe — write what the camera shows now into the key at the playhead' : 'Update Keyframe — go to a camera keyframe first'} onClick={updateCameraKeyframe} disabled={!cam || !onKey} testid="cc-key-update" short={short} tone={isUnkeyed && onKey ? '#f5a524' : undefined} />
            <TB icon="stepf" title="Next camera keyframe" onClick={() => stepCameraKeyframe(1)} disabled={!cam || !keys.length} testid="cc-key-next" />
            <TB icon="more" title="More keyframe tools: duplicate, delete, go to, interpolation" onClick={toggle('keys')} active={open?.id === 'keys'} disabled={!cam} testid="cc-keys-more" />
            <Sep />
          </>
        )}
        {phone && show('keys') && (
          <>
            <TB icon="keyadd" title="Add Keyframe — the camera's pose, focus, focal length and aperture at the playhead" onClick={addCameraKeyframe} disabled={!cam} testid="cc-key-add" />
            {cam && (
              <button type="button" onClick={toggle('mf')} className="chip shrink-0 rounded border border-ink-600 px-1.5 py-0.5 text-[10px] tabular-nums text-ink-200" title="Focus distance · aperture · ISO · shutter — tap for manual focus" data-testid="cc-readout">
                {formatDistance(afState?.distance ?? cam.data.settings.focusDistanceM)} · T{cam.data.settings.aperture} · ISO {cam.data.settings.iso} · {cam.data.settings.shutterBySpeed ? `1/${Math.round(1 / Math.max(1e-4, cam.data.settings.shutterSpeed))}` : `${cam.data.settings.shutterAngle}°`}
              </button>
            )}
            <Sep />
          </>
        )}
        {/* 7–8. reset + settings */}
        {show('reset') && <TB icon="reset" label="Reset" title="Reset Camera — speed, position or everything" onClick={toggle('reset')} active={open?.id === 'reset'} testid="cc-reset" short={short} />}
        {show('settings') && <TB icon="settings" label={phone ? undefined : 'Settings'} title="Camera Settings — movement, reset, keyframes, focus and focus pull" onClick={toggle('settings')} active={open?.id === 'settings'} testid="cc-settings" short={short} />}
        {phone && show('settings') && <TB icon="more" title="More: keyframes and manual focus" onClick={toggle('more')} active={open?.id === 'more'} testid="cc-more" />}
        {/* status */}
        {show('status') ? (
        <div className="ml-auto flex shrink-0 items-center gap-1 pl-2 text-[10px]" data-testid="cc-status">
          {cam && <StatusChip tone={mode === 'manual' ? 'ok' : mode === 'preview' ? 'info' : 'accent'}>{phone ? MODE_LABEL[mode].split(' ')[0] : MODE_LABEL[mode]}</StatusChip>}
          {playing && <StatusChip tone="info">Playing</StatusChip>}
          {afState?.animated && <StatusChip tone="accent">{afState.animated.transitioning ? 'Focus pull (keys)' : 'Focus keys'}</StatusChip>}
          {afOn && afState && !afState.animated && <StatusChip tone={afState.state === 'locked' ? 'ok' : afState.state === 'failed' ? 'bad' : afState.state === 'focusing' ? 'accent' : 'muted'}>{afState.lost ? 'Target lost' : afState.locked ? 'Focus locked' : afState.state === 'searching' ? 'Searching' : afState.state === 'focusing' ? 'Focusing' : afState.state === 'failed' ? 'No focus' : 'In focus'}</StatusChip>}
          {isUnkeyed && (
            <button type="button" className="chip rounded border border-amber-400/50 px-1.5 py-0.5 text-amber-300 hover:bg-amber-400/10" title={onKey ? 'Changes not in the key — click to Update Keyframe' : 'Changes not keyed — Add Keyframe to keep them in the animation'} onClick={onKey ? updateCameraKeyframe : addCameraKeyframe} data-testid="cc-unkeyed">
              Unkeyed
            </button>
          )}
          {!phone && keys.length > 0 && (
            <span className="tabular-nums text-ink-400" title="Camera keyframes / at the playhead">
              ◆ {keys.length}
              {onKey ? ' · on key' : ''}
            </span>
          )}
        </div>
        ) : <div className="ml-auto" />}
      </div>

      {open?.id === 'camera' && (
        <Floating anchor={open} onClose={close} label="Camera select" width={280}>
          <div className="font-semibold">Camera</div>
          {cams.length === 0 && <div className="text-ink-400">No camera in this scene.</div>}
          {cams.map((c) => (
            <button
              key={c!.id}
              type="button"
              className={cx('menu-item flex w-full items-center gap-2 rounded px-2 py-1.5 text-left hover:bg-ink-700', c!.id === cam?.id && 'bg-ink-800 text-accent')}
              onClick={() => {
                const s = useEditor.getState();
                s.setActiveCamera(c!.id);
                s.setViewMode('camera');
                close();
              }}
            >
              <Icon name="camera" size={14} />
              <span className="flex-1">{c!.name}</span>
              {c!.kind === 'camera' && <span className="text-[10px] text-ink-400">{RIG_LABELS[c!.data.rig]}</span>}
            </button>
          ))}
          <div className="flex gap-1 border-t border-ink-700 pt-2">
            <Button size="sm" onClick={() => (useEditor.getState().setViewMode(viewMode === 'camera' ? 'perspective' : 'camera'), close())}>
              {viewMode === 'camera' ? 'Back to editor view' : 'Look through camera'}
            </Button>
          </div>
        </Floating>
      )}
      {open?.id === 'af' && cam && (
        <Floating anchor={open} onClose={close} label="Autofocus" width={330}>
          <FocusPanel cam={cam} />
        </Floating>
      )}
      {open?.id === 'mf' && cam && (
        <Floating anchor={open} onClose={close} label="Manual focus" width={300}>
          <ManualFocus cam={cam} />
        </Floating>
      )}
      {open?.id === 'keys' && cam && (
        <Floating anchor={open} onClose={close} label="Keyframes" width={300}>
          <KeyframeTools camId={cam.id} keys={keys} frame={frame} />
        </Floating>
      )}
      {open?.id === 'reset' && (
        <Floating anchor={open} onClose={close} label="Reset camera" width={300}>
          <ResetPanel onDone={close} />
        </Floating>
      )}
      {open?.id === 'settings' && (
        <Floating anchor={open} onClose={close} label="Camera settings" width={360}>
          <CameraSettingsPanel cam={cam} keys={keys} frame={frame} />
        </Floating>
      )}
      {open?.id === 'more' && cam && (
        <Floating anchor={open} onClose={close} label="More camera controls" width={340}>
          <KeyframeTools camId={cam.id} keys={keys} frame={frame} />
          <div className="border-t border-ink-700 pt-2">
            <ManualFocus cam={cam} />
          </div>
        </Floating>
      )}
    </div>
  );
}

function StatusChip({ children, tone }: { children: ReactNode; tone: 'ok' | 'info' | 'accent' | 'bad' | 'muted' }) {
  const c = { ok: 'border-emerald-400/50 text-emerald-300', info: 'border-cyan/50 text-cyan', accent: 'border-accent/60 text-accent', bad: 'border-red-400/60 text-red-300', muted: 'border-ink-600 text-ink-300' }[tone];
  return <span className={cx('whitespace-nowrap rounded border px-1.5 py-0.5', c)}>{children}</span>;
}

// ───────────────────────── panels ─────────────────────────

export function KeyframeTools({ camId, keys, frame }: { camId: string; keys: number[]; frame: number }) {
  const onKey = keys.includes(frame);
  const scene = useScene();
  const interpAt = scene.timeline.tracks.find((t) => t.targetId === camId && t.property === 'transform')?.keys.find((k) => k.frame === frame)?.interp;
  const defaultInterp = useEditor((s) => s.camControl.defaultInterp);
  const autoKey = useEditor((s) => s.camControl.autoKey);
  const setCC = useEditor((s) => s.setCamControl);
  return (
    <div className="space-y-2" data-testid="cc-keyframe-tools">
      <div className="font-semibold">Camera keyframes</div>
      <div className="grid grid-cols-3 gap-1">
        <Button size="sm" onClick={addCameraKeyframe} title="Add Keyframe at the playhead">
          Add
        </Button>
        <Button size="sm" onClick={updateCameraKeyframe} disabled={!onKey} title="Update the key at the playhead">
          Update
        </Button>
        <Button size="sm" onClick={duplicateCameraKeyframe} disabled={!onKey} title="Duplicate the key at the playhead one second later">
          Duplicate
        </Button>
        <Button size="sm" onClick={() => stepCameraKeyframe(-1)} disabled={!keys.length}>
          ◀ Previous
        </Button>
        <Button size="sm" variant="danger" onClick={deleteCameraKeyframe} disabled={!onKey}>
          Delete
        </Button>
        <Button size="sm" onClick={() => stepCameraKeyframe(1)} disabled={!keys.length}>
          Next ▶
        </Button>
      </div>
      <label className="grid grid-cols-[96px_1fr] items-center gap-2">
        <span className="text-ink-300">Go to keyframe</span>
        <Select value={onKey ? frame : -1} onChange={(v) => v >= 0 && gotoCameraKeyframe(Number(v))} options={[{ value: -1, label: keys.length ? 'Choose…' : 'No keys yet' }, ...keys.map((k) => ({ value: k, label: `Frame ${k}` }))]} />
      </label>
      <label className="grid grid-cols-[96px_1fr] items-center gap-2">
        <span className="text-ink-300">This key</span>
        <Select value={interpAt ?? defaultInterp} onChange={(v) => setCameraKeyInterp(v as Interpolation)} options={INTERPS.map((i) => ({ value: i, label: INTERPOLATION_LABELS[i] }))} />
      </label>
      <label className="grid grid-cols-[96px_1fr] items-center gap-2">
        <span className="text-ink-300">New keys</span>
        <Select value={defaultInterp} onChange={(v) => setCC({ defaultInterp: v as Interpolation })} options={INTERPS.map((i) => ({ value: i, label: INTERPOLATION_LABELS[i] }))} />
      </label>
      <Toggle label="Auto key (manual moves write the key at the playhead right away)" checked={autoKey} onChange={(v) => setCC({ autoKey: v })} />
      <p className="text-[10px] leading-4 text-ink-400">Interpolation applies to position, rotation, focal length (FOV), focus distance and aperture. Moving the camera never changes other keys.</p>
    </div>
  );
}

function ManualFocus({ cam }: { cam: ObjectOfKind<'camera'> }) {
  const f = focusSettings(cam.data.focus);
  const lens = getLens(cam.data.lensId);
  const min = lens.minFocusM ?? 0.1;
  const fui = useEditor((s) => s.focusUi);
  const shown = f.mode === 'manual' ? cam.data.settings.focusDistanceM : (fui?.cameraId === cam.id ? fui.distance : cam.data.settings.focusDistanceM);
  const set = (v: number) => {
    if (f.mode !== 'manual') setFocusMode(cam.id, 'manual');
    useEditor.getState().updateObject(cam.id, (o) => void (o.kind === 'camera' && (o.data.settings.focusDistanceM = Math.max(min, Math.round(v * 1000) / 1000))), `focus-${cam.id}`);
  };
  // slider in diopters-ish (log distance) for fine near control
  const lg = Math.log10(Math.max(min, shown));
  return (
    <div className="space-y-2" data-testid="cc-manual-focus">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Manual focus</span>
        <Button size="sm" variant={f.mode === 'manual' ? 'primary' : 'default'} onClick={() => setFocusMode(cam.id, 'manual')}>
          {f.mode === 'manual' ? 'MF on' : 'Switch to MF'}
        </Button>
      </div>
      <input type="range" aria-label="Focus distance" className="w-full accent-[var(--color-accent,#f5a524)]" min={Math.log10(min)} max={Math.log10(200)} step={0.001} value={lg} onChange={(e) => set(Math.pow(10, Number(e.target.value)))} />
      <label className="grid grid-cols-[96px_1fr] items-center gap-2">
        <span className="text-ink-300">Distance</span>
        <NumberField value={Math.round(shown * 1000) / 1000} min={min} step={0.05} unit="m" precision={3} onChange={set} />
      </label>
      <p className="text-[10px] leading-4 text-ink-400">Tap the frame in camera view for a one-shot focus pull to what is there (stays manual).</p>
    </div>
  );
}

const LOST_TEXT = { frame: 'Target out of frame', occluded: 'Target hidden behind something', missing: 'Target lost' } as const;

/** Focus mode, area, tracking and the autofocus parameters (toolbar and inspector). */
export function FocusPanel({ cam }: { cam: ObjectOfKind<'camera'> }) {
  const f = focusSettings(cam.data.focus);
  const fui = useEditor((s) => s.focusUi);
  const selection = useEditor((s) => s.selection);
  const scene = useScene();
  const id = cam.id;
  const p = (patch: Partial<FocusSettings>, key?: string) => patchFocus(id, patch, key);
  const st = fui?.cameraId === id ? fui : null;
  const selName = selection.filter((x) => x !== id).map((x) => scene.objects[x]?.name)[0];
  const target = f.targetId ? scene.objects[f.targetId] : null;
  return (
    <div className="space-y-2" data-testid="focus-panel">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Focus</span>
        {st && f.mode !== 'manual' && (
          <span className="flex items-center gap-1 text-[11px]" style={{ color: FOCUS_STATE_COLOR[st.state] }}>
            ● {st.lost ? LOST_TEXT[st.lostReason ?? 'missing'] : st.preparing ? 'preparing surfaces' : st.state} · {formatDistance(st.distance)}
            {st.subject ? ` · ${st.subject}` : ''}
          </span>
        )}
      </div>
      <div className="grid grid-cols-4 gap-1" role="radiogroup" aria-label="Focus mode">
        {(['manual', 'af', 'af-c', 'af-s'] as const).map((m) => (
          <button key={m} type="button" role="radio" aria-checked={f.mode === m} onClick={() => setFocusMode(id, m)} className={cx('chip rounded px-1 py-1 text-[11px] font-semibold', f.mode === m ? 'bg-accent text-ink-950' : 'bg-ink-800 hover:bg-ink-700')} data-testid={`focus-mode-${m}`} title={m === 'manual' ? 'Manual focus' : m === 'af' ? 'Auto focus: refocuses when the subject changes' : m === 'af-c' ? 'Continuous AF: follows moving subjects' : 'Single AF: focuses once (tap or AF), then locks'}>
            {FOCUS_MODE_LABELS[m]}
          </button>
        ))}
      </div>
      {f.mode !== 'manual' && (
        <>
          <div className="flex flex-wrap gap-1">
            <Button size="sm" variant={f.locked ? 'primary' : 'default'} onClick={() => setFocusLocked(id, !f.locked)} title="Lock / unlock focus">
              <Icon name={f.locked ? 'lock' : 'unlock'} size={12} /> {f.locked ? 'Unlock focus' : 'Lock focus'}
            </Button>
            <Button size="sm" onClick={() => engine()?.triggerAutofocus()} title="Focus again now (AF-S: once more)">
              Refocus
            </Button>
          </div>
          <label className="grid grid-cols-[96px_1fr] items-center gap-2">
            <span className="text-ink-300">Focus area</span>
            <Select value={f.area} onChange={(v) => p({ area: v as FocusSettings['area'] })} options={(Object.keys(FOCUS_AREA_LABELS) as FocusSettings['area'][]).map((a) => ({ value: a, label: FOCUS_AREA_LABELS[a] }))} />
          </label>
          {(f.area === 'zone' || f.area === 'wide') && (
            <label className="grid grid-cols-[96px_1fr] items-center gap-2">
              <span className="text-ink-300">Area size</span>
              <Slider value={f.areaSize} min={0.1} max={1} onChange={(v) => p({ areaSize: v }, `fa-${id}`)} />
            </label>
          )}
          {(f.area === 'zone' || f.area === 'touch') && <p className="text-[10px] text-ink-400">Tap the frame in camera view to place the {f.area === 'zone' ? 'zone' : 'focus point'}.</p>}
        </>
      )}
      <div className="space-y-1 rounded border border-ink-700 p-2">
        <div className="text-ink-300">Focus target {target ? <b className="text-ink-100">· {target.name}</b> : <span className="text-ink-500">· none</span>}</div>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" onClick={() => setFocusTarget(id)} disabled={!selName} title="Use the selected object as the focus target">
            Focus target{selName ? `: ${selName}` : ''}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => clearFocusTarget(id)} disabled={!f.targetId}>
            Clear target
          </Button>
        </div>
        <ObjectPicker value={f.targetId} exclude={id} placeholder="Pick a focus target…" onChange={(v) => (v ? setFocusTarget(id, v) : clearFocusTarget(id))} />
        <Toggle label="Track focus target (follow it anywhere in the frame)" checked={f.track} onChange={(v) => trackSelectedObject(id, v)} />
        <p className="text-[10px] leading-4 text-ink-400" data-testid="focus-target-help">
          {!f.targetId
            ? 'No target: autofocus uses the focus area. Pick a target, or tap a subject in AF-C to track it.'
            : f.track && (f.mode === 'af' || f.mode === 'af-c')
              ? `Tracking ${target?.name ?? 'the target'} at ${f.trackPoint ? 'the point you tapped' : target && (target.kind === 'character' || target.kind === 'model') ? 'its eyes / head (or middle)' : 'its middle'}; it is held when it leaves the frame or is hidden.`
              : f.track && f.mode === 'af-s'
                ? 'AF-S focuses on the target once, then locks. Use AF or AF-C to keep tracking it.'
                : f.track
                  ? 'Tracking needs AF or AF-C (switching on tracking selects AF-C).'
                  : f.mode === 'manual'
                    ? 'In MF the target is used by focus pulls and keys only.'
                    : 'The target wins whenever it is inside the focus area (priority: Focus target first).'}
        </p>
        {st?.lost && <div className="text-[11px] text-red-300" data-testid="focus-lost">{LOST_TEXT[st.lostReason ?? 'missing']} — holding the last focus.</div>}
        {st?.preparing && !st.lost && (
          <div className="text-[11px] text-amber-300" data-testid="focus-preparing">
            A large imported mesh in the focus area is still being prepared for exact surface tests (in the background) — holding focus until its real surfaces can be measured.
          </div>
        )}
      </div>
      {f.mode !== 'manual' && (
        <details className="rounded border border-ink-700 p-2" open>
          <summary className="cursor-pointer text-ink-300">Autofocus settings</summary>
          <div className="mt-2 space-y-1.5">
            <label className="grid grid-cols-[96px_1fr] items-center gap-2">
              <span className="text-ink-300">Focus speed</span>
              <Select value={f.speed} onChange={(v) => p({ speed: v as FocusSettings['speed'] })} options={[{ value: 'slow', label: 'Slow' }, { value: 'normal', label: 'Normal' }, { value: 'fast', label: 'Fast' }, { value: 'custom', label: 'Custom' }]} />
            </label>
            {f.speed === 'custom' && (
              <label className="grid grid-cols-[96px_1fr] items-center gap-2">
                <span className="text-ink-300">Pull time</span>
                <NumberField value={f.customSeconds} min={0.02} step={0.05} unit="s" onChange={(v) => p({ customSeconds: Math.max(0.02, v) })} />
              </label>
            )}
            <label className="grid grid-cols-[96px_1fr] items-center gap-2">
              <span className="text-ink-300">Transition</span>
              <Select value={f.transition} onChange={(v) => p({ transition: v as FocusSettings['transition'] })} options={[{ value: 'smooth', label: 'Smooth (no overshoot)' }, { value: 'ease', label: 'Ease in / out' }, { value: 'linear', label: 'Linear (constant)' }]} />
            </label>
            <label className="grid grid-cols-[96px_1fr] items-center gap-2" title="How small a change in subject distance makes the lens refocus">
              <span className="text-ink-300">Sensitivity</span>
              <Slider value={f.sensitivity} min={0} max={1} onChange={(v) => p({ sensitivity: v }, `fs-${id}`)} />
            </label>
            <label className="grid grid-cols-[96px_1fr] items-center gap-2" title="Seconds a new (or lost) subject must persist before focus moves">
              <span className="text-ink-300">Focus hold</span>
              <Slider value={f.hold} min={0} max={2} unit="s" onChange={(v) => p({ hold: v }, `fh-${id}`)} />
            </label>
            <label className="grid grid-cols-[96px_1fr] items-center gap-2">
              <span className="text-ink-300">Priority</span>
              <Select value={f.priority} onChange={(v) => p({ priority: v as FocusSettings['priority'] })} options={[{ value: 'nearest', label: 'Nearest subject' }, { value: 'center', label: 'Closest to centre' }, { value: 'target', label: 'Focus target first' }]} />
            </label>
            <label className="grid grid-cols-[96px_1fr] items-center gap-2">
              <span className="text-ink-300">Min distance</span>
              <NumberField value={f.minM} min={0} step={0.1} unit="m" onChange={(v) => p({ minM: Math.max(0, v) })} />
            </label>
            <label className="grid grid-cols-[96px_1fr] items-center gap-2">
              <span className="text-ink-300">Max distance</span>
              <NumberField value={f.maxM} min={0.2} step={1} unit="m" onChange={(v) => p({ maxM: Math.max(0.2, v) })} />
            </label>
          </div>
        </details>
      )}
      <p className="text-[10px] leading-4 text-ink-400">Focus drives the lens' depth of field (aperture, focal length, sensor and bokeh quality), shown in camera view and renders.</p>
    </div>
  );
}

/**
 * Focus Pull editor: from A (a target or a distance) to B over a duration, after an optional hold,
 * with an ease curve (Bezier handles editable). Target keys are measured at every frame, so a pull
 * lands on a subject that moves. Preview plays the lens move live; Record writes the keys.
 */
export function FocusPullPanel({ camId }: { camId: string }) {
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState<string | null>(null);
  const [startM, setStartM] = useState<number | null>(null);
  const [endM, setEndM] = useState<number | null>(null);
  const [offA, setOffA] = useState(0);
  const [offB, setOffB] = useState(0);
  const [seconds, setSeconds] = useState(2);
  const [hold, setHold] = useState(0);
  const [ease, setEase] = useState<Interpolation>('ease-in-out');
  const [handles, setHandles] = useState<[number, number, number, number]>([0.42, 0, 0.58, 1]);
  const tl = useScene().timeline;
  const fps = tl.fps;
  const frame = useEditor((s) => Math.round(s.playback.frame));
  const priority = useEditor((s) => {
    const o = s.scene().objects[camId];
    return o?.kind === 'camera' ? focusSettings(o.data.focus).keyPriority ?? 'animated' : 'animated';
  });
  const endFrame = frame + Math.round((hold + seconds) * fps);
  const measuredA = a ? focusDistanceTo(a, frame) : null;
  const measuredB = b ? focusDistanceTo(b, endFrame) : null;
  const start = a ? (measuredA !== null ? measuredA + offA : null) : startM ?? engine()?.liveFocusDistance(camId) ?? null;
  const end = b ? (measuredB !== null ? measuredB + offB : null) : endM;
  const ok = start !== null && end !== null && start > 0 && end > 0;
  const hasKeys = tl.tracks.some((t) => t.targetId === camId && t.property === 'focusDistance' && t.keys.length);
  const row = 'grid grid-cols-[84px_1fr] items-center gap-2';
  return (
    <div className="space-y-1.5" data-testid="focus-pull">
      <div className="font-semibold">Focus pull</div>
      <label className={row}>
        <span className="text-ink-300">Target A</span>
        <ObjectPicker value={a} exclude={camId} placeholder="None (distance)" onChange={(v) => (setA(v), setStartM(null))} />
      </label>
      {a ? (
        <label className={row} title="Added to the measured distance: − front focus, + back focus">
          <span className="text-ink-300">Offset A</span>
          <NumberField value={offA} step={0.05} unit="m" onChange={setOffA} />
        </label>
      ) : (
        <label className={row}>
          <span className="text-ink-300">Start focus</span>
          <NumberField value={start !== null ? Math.round(start * 100) / 100 : 0} min={0.05} step={0.05} unit="m" onChange={(v) => setStartM(Math.max(0.05, v))} />
        </label>
      )}
      <label className={row}>
        <span className="text-ink-300">Target B</span>
        <ObjectPicker value={b} exclude={camId} placeholder="None (distance)" onChange={(v) => (setB(v), setEndM(null))} />
      </label>
      {b ? (
        <label className={row} title="Added to the measured distance: − front focus, + back focus">
          <span className="text-ink-300">Offset B</span>
          <NumberField value={offB} step={0.05} unit="m" onChange={setOffB} />
        </label>
      ) : (
        <label className={row}>
          <span className="text-ink-300">End focus</span>
          <NumberField value={end !== null ? Math.round(end * 100) / 100 : 0} min={0.05} step={0.05} unit="m" onChange={(v) => setEndM(Math.max(0.05, v))} />
        </label>
      )}
      <label className={row} title="Focus stays on A this long before the pull starts">
        <span className="text-ink-300">Hold</span>
        <NumberField value={hold} min={0} step={0.25} unit="s" onChange={(v) => setHold(Math.max(0, v))} />
      </label>
      <label className={row}>
        <span className="text-ink-300">Duration</span>
        <NumberField value={seconds} min={0.1} step={0.25} unit="s" onChange={(v) => setSeconds(Math.max(0.1, v))} />
      </label>
      <label className={row}>
        <span className="text-ink-300">Focus ease</span>
        <Select value={ease} onChange={(v) => setEase(v as Interpolation)} options={INTERPS.filter((i) => i !== 'step').map((i) => ({ value: i, label: INTERPOLATION_LABELS[i] }))} />
      </label>
      <div className="flex items-start gap-2">
        <EaseCurveEditor interp={ease} ease={handles} onChange={(h) => (setHandles(h), setEase('bezier'))} testid="pull-ease-curve" />
        <div className="text-[10px] leading-4 text-ink-400">
          {ok ? (
            <>
              {formatDistance(start!)} → {formatDistance(end!)}
              <br />
              frames {frame}
              {hold > 0 ? `, hold to ${frame + Math.round(hold * fps)}` : ''} → {endFrame}
            </>
          ) : (
            'Choose A and B'
          )}
          <br />
          Drag the orange handles for a custom (Bezier) curve.
        </div>
      </div>
      <div className="flex flex-wrap gap-1">
        <Button size="sm" disabled={!ok} onClick={() => ok && previewFocusPull(start!, end!, seconds, ease, ease === 'bezier' ? handles : undefined, hold)} title="Play the lens move live (ends in manual focus at the end distance)" data-testid="pull-preview">
          Preview pull
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={!ok}
          onClick={() => ok && recordFocusPull({ fromM: start!, toM: end!, seconds, interp: ease, ease: ease === 'bezier' ? handles : undefined, holdS: hold, targetA: a, targetB: b, offsetA: offA, offsetB: offB })}
          title={`Key focus at frames ${frame} and ${endFrame}`}
          data-testid="pull-record"
        >
          <Icon name="key" size={12} /> Record to timeline
        </Button>
      </div>
      <label className={row} title="Which focus source wins inside the keyed range">
        <span className="text-ink-300">Priority</span>
        <Select value={priority} onChange={(v) => patchFocus(camId, { keyPriority: v as FocusKeyPriority })} options={(Object.keys(FOCUS_PRIORITY_LABELS) as FocusKeyPriority[]).map((k) => ({ value: k, label: FOCUS_PRIORITY_LABELS[k] }))} />
      </label>
      {hasKeys && <FocusTrackCurve camId={camId} />}
      <p className="text-[10px] leading-4 text-ink-400">Target keys follow their subject at every frame (camera and target animation included). Focus blends in focus-ring space (1/distance). After the last key an autofocus camera returns to AF.</p>
    </div>
  );
}

function ResetPanel({ onDone }: { onDone: () => void }) {
  const cc = useEditor((s) => s.camControl);
  const setCC = useEditor((s) => s.setCamControl);
  const viewMode = useEditor((s) => s.viewMode);
  const cam = useControlledCamera();
  const target = viewMode === 'camera' && cam ? `${cam.name} (${RIG_LABELS[cam.data.rig]})` : 'the editor view';
  return (
    <div className="space-y-2" data-testid="cc-reset-panel">
      <div className="font-semibold">Reset camera</div>
      <button type="button" className="menu-item w-full rounded border border-ink-700 px-2 py-1.5 text-left hover:border-accent" onClick={() => (resetSpeed(), onDone())} data-testid="reset-speed">
        <div className="font-medium">Reset Speed</div>
        <div className="text-[10px] text-ink-400">Movement speed back to Normal (4 m/s). Position, rotation and rig stay.</div>
      </button>
      <button type="button" className="menu-item w-full rounded border border-ink-700 px-2 py-1.5 text-left hover:border-accent" onClick={() => (resetCameraPosition(), onDone())} data-testid="reset-position">
        <div className="font-medium">Reset Camera Position</div>
        <div className="text-[10px] text-ink-400">Returns {target} to its home position and orientation{viewMode === 'camera' ? ', within its rig' : ''}. Speed stays.</div>
      </button>
      <button type="button" className="menu-item w-full rounded border border-ink-700 px-2 py-1.5 text-left hover:border-accent" onClick={() => (fullCameraReset(), onDone())} data-testid="reset-full">
        <div className="font-medium">Full Camera Reset</div>
        <div className="text-[10px] text-ink-400">Position, rotation, speed and every control setting (sensitivity, smoothing, invert, collision, fly mode) to default.</div>
      </button>
      <div className="space-y-1 border-t border-ink-700 pt-2">
        <label className="grid grid-cols-[96px_1fr] items-center gap-2">
          <span className="text-ink-300">Duration</span>
          <Slider value={cc.resetDuration} min={0.1} max={3} unit="s" onChange={(v) => setCC({ resetDuration: v })} />
        </label>
        <Toggle label="Instant reset (no transition)" checked={cc.resetInstant} onChange={(v) => setCC({ resetInstant: v })} />
        {viewMode === 'camera' && cam && (
          <Button size="sm" onClick={() => (saveCameraHome(), onDone())} title="Use the camera's current pose as its home">
            Save current as home
          </Button>
        )}
      </div>
    </div>
  );
}

/** Movement (speed — the same value the joysticks use), reset, keyframes, focus and focus pull. */
export function CameraSettingsPanel({ cam, keys, frame }: { cam: ObjectOfKind<'camera'> | null; keys: number[]; frame: number }) {
  const nav = useEditor((s) => s.nav);
  const setNav = useEditor((s) => s.setNav);
  const speed = navSpeed(nav);
  return (
    <div className="space-y-3" data-testid="cc-settings-panel">
      <section className="space-y-1.5">
        <div className="flex items-center justify-between">
          <span className="font-semibold">Movement</span>
          <Button size="sm" variant="ghost" onClick={resetSpeed}>
            Reset speed
          </Button>
        </div>
        <SpeedControl />
        <div className="grid grid-cols-3 gap-1">
          {(['very-slow', 'slow', 'normal', 'fast', 'very-fast'] as SpeedPreset[]).map((p) => (
            <button key={p} type="button" onClick={() => setNav({ speed: p })} className={cx('chip rounded px-1 py-1 text-[11px] capitalize', nav.speed === p ? 'bg-accent text-ink-950' : 'bg-ink-800 hover:bg-ink-700')} title={`${SPEED_VALUES[p as Exclude<SpeedPreset, 'custom'>]} m/s`}>
              {p.replace('-', ' ')}
            </button>
          ))}
          <span className="self-center text-center text-[11px] tabular-nums text-ink-300" data-testid="cc-speed-value">
            {speed.toFixed(1)} m/s
          </span>
        </div>
        <label className="grid grid-cols-[96px_1fr] items-center gap-2">
          <span className="text-ink-300">Look sens. H</span>
          <Slider value={nav.sensitivityH} min={0.1} max={3} onChange={(v) => setNav({ sensitivityH: v })} />
        </label>
        <label className="grid grid-cols-[96px_1fr] items-center gap-2">
          <span className="text-ink-300">Look sens. V</span>
          <Slider value={nav.sensitivityV} min={0.1} max={3} onChange={(v) => setNav({ sensitivityV: v })} />
        </label>
        <label className="grid grid-cols-[96px_1fr] items-center gap-2">
          <span className="text-ink-300">Smoothing</span>
          <Slider value={nav.smoothing} min={0} max={0.95} onChange={(v) => setNav({ smoothing: v })} />
        </label>
        <Toggle label="Invert Y" checked={nav.invertY} onChange={(v) => setNav({ invertY: v })} />
        <Toggle label="Pilot the active camera in camera view" checked={nav.pilotCamera} onChange={(v) => setNav({ pilotCamera: v })} />
      </section>
      {cam && (
        <>
          <section className="border-t border-ink-700 pt-2">
            <KeyframeTools camId={cam.id} keys={keys} frame={frame} />
          </section>
          <section className="border-t border-ink-700 pt-2">
            <FocusPanel cam={cam} />
          </section>
          <section className="border-t border-ink-700 pt-2">
            <ManualFocus cam={cam} />
          </section>
          <section className="border-t border-ink-700 pt-2">
            <FocusPullPanel camId={cam.id} />
          </section>
        </>
      )}
    </div>
  );
}

/** Speed slider + number: both show and set the one navigation speed (no separate copies). */
export function SpeedControl({ compact }: { compact?: boolean }) {
  const nav = useEditor((s) => s.nav);
  const setNav = useEditor((s) => s.setNav);
  const speed = navSpeed(nav);
  const set = (v: number) => setNav({ speed: 'custom', customSpeed: Math.max(0.05, Math.min(50, Math.round(v * 100) / 100)) });
  return (
    <div className="flex items-center gap-1.5" data-testid="speed-control">
      <input type="range" aria-label="Movement speed" min={0.1} max={25} step={0.1} value={Math.min(25, speed)} onChange={(e) => set(Number(e.target.value))} className={cx('accent-[var(--color-accent,#f5a524)]', compact ? 'h-6 w-24' : 'min-w-0 flex-1')} />
      <NumberField value={Math.round(speed * 100) / 100} min={0.05} max={50} step={0.5} unit="m/s" onChange={set} className={compact ? 'w-[76px]' : 'w-24'} />
    </div>
  );
}
