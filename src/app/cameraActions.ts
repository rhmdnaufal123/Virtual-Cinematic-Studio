import { useEditor, DEFAULT_NAV, type CameraControlMode } from './store';
import { engine } from './engineRef';
import { focusSettings } from '@/camera/Autofocus';
import type { FocusKeyMeta, FocusSettings, Interpolation, SceneDoc, TrackProperty } from '@/project/types';
import { formatDistance } from '@/camera/Optics';
import { createId } from '@/project/defaults';

/**
 * Camera Controls: control modes, the three resets, camera keyframes and focus. Everything goes
 * through the store (one source of truth) and the engine (the camera actually rendered).
 */

const S = () => useEditor.getState();

/** Camera properties written together by a camera keyframe. */
export const CAMERA_TRACKS: TrackProperty[] = ['transform', 'focusDistance', 'focalLength', 'aperture'];

/** The camera the controls act on: the active camera, else the first one. */
export function controlledCameraId(scene: SceneDoc = S().scene()): string | null {
  const id = scene.activeCameraId;
  if (id && scene.objects[id]?.kind === 'camera') return id;
  return scene.order.find((x) => scene.objects[x]?.kind === 'camera') ?? null;
}

// ───────────────────────── modes ─────────────────────────

/**
 * Manual / Keyframe Edit: look through the camera and drive it (joysticks, keys, mouse, gamepad).
 * Preview: play the animation (the camera follows its keys); pressing it while playing pauses.
 */
export function setCameraMode(mode: CameraControlMode) {
  const s = S();
  const id = controlledCameraId();
  if (!id) {
    s.toast('Add a camera first', 'warning');
    return;
  }
  if (s.scene().activeCameraId !== id) s.setActiveCamera(id);
  if (s.viewMode !== 'camera') s.setViewMode('camera');
  if (mode === 'preview') {
    if (s.playback.playing) s.setPlaying(false);
    else {
      const tl = s.scene().timeline;
      if (s.playback.frame >= tl.durationFrames - 1) s.setFrame(0);
      s.setPlaying(true);
    }
    return;
  }
  if (!s.nav.pilotCamera) s.setNav({ pilotCamera: true });
  s.setCamControl({ mode });
}

// ───────────────────────── resets ─────────────────────────

/** Reset Speed: movement speed back to its default; the camera stays where it is. */
export function resetSpeed() {
  S().setNav({ speed: DEFAULT_NAV.speed, customSpeed: DEFAULT_NAV.customSpeed });
  S().toast('Speed reset to Normal (4 m/s)', 'success', 1500);
}

/**
 * Reset Camera Position: the camera (in camera view) or the editor view eases back to its home
 * pose, on its rig; the speed is untouched.
 */
export function resetCameraPosition(opts: { instant?: boolean } = {}) {
  const s = S();
  if (s.playback.playing) s.setPlaying(false);
  if (s.camControl.mode === 'preview') s.setCamControl({ mode: 'keyframe' });
  const e = engine();
  if (!e) return;
  const what = e.resetCameraPose(opts);
  s.toast(what === 'camera' ? 'Camera returning to its home position' : 'View reset', 'success', 1500);
}

/** Full Camera Reset: position, rotation, speed and every navigation setting back to default. */
export function fullCameraReset(opts: { instant?: boolean } = {}) {
  const s = S();
  s.setNav({ ...DEFAULT_NAV, pilotCamera: s.nav.pilotCamera });
  if (s.camControl.mode === 'preview') s.setCamControl({ mode: 'manual' });
  resetCameraPosition(opts);
}

/** Saves the controlled camera's current pose as its home (used by Reset Camera Position). */
export function saveCameraHome() {
  const id = controlledCameraId();
  if (!id) return;
  engine()?.flushPilot();
  S().updateObject(id, (o) => {
    if (o.kind === 'camera') o.data.home = { position: [...o.transform.position], rotation: [...o.transform.rotation] };
  });
  S().toast('Home position saved', 'success', 1500);
}

// ───────────────────────── keyframes ─────────────────────────

/** Frames that hold a key on any of the camera's tracks. */
export function cameraKeyFrames(scene: SceneDoc, id: string | null): number[] {
  if (!id) return [];
  const set = new Set<number>();
  for (const t of scene.timeline.tracks) if (t.targetId === id && CAMERA_TRACKS.includes(t.property)) for (const k of t.keys) set.add(k.frame);
  return [...set].sort((a, b) => a - b);
}

function liveValues(id: string): Partial<Record<TrackProperty, number[]>> | null {
  const o = S().scene().objects[id];
  if (o?.kind !== 'camera') return null;
  const st = engine()?.cameraKeyState(id);
  const t = st?.transform ?? o.transform;
  return {
    transform: [...t.position, ...t.rotation, ...t.scale],
    focusDistance: [st?.focus ?? o.data.settings.focusDistanceM],
    focalLength: [st?.focal ?? o.data.settings.focalLengthMm],
    aperture: [st?.aperture ?? o.data.settings.aperture]
  };
}

/** Writes keys of several tracks at one frame as one undo step (existing keys keep their interpolation). */
function writeKeys(id: string, frame: number, values: Partial<Record<TrackProperty, number[]>>, interp: Interpolation) {
  const meta = focusKeyMeta(id);
  S().mutateScene((sc) => {
    for (const [prop, value] of Object.entries(values) as Array<[TrackProperty, number[]]>) {
      let track = sc.timeline.tracks.find((t) => t.targetId === id && t.property === prop);
      if (!track) {
        track = { id: createId('trk'), targetId: id, property: prop, keys: [], muted: false };
        sc.timeline.tracks.push(track);
      }
      const k = track.keys.find((x) => x.frame === frame);
      if (k) {
        k.value = [...value];
        if (prop === 'focusDistance') k.focus = { ...(k.focus ?? {}), ...meta };
      } else {
        track.keys.push({ frame, value: [...value], interp, ...(interp === 'bezier' ? { ease: [0.42, 0, 0.58, 1] as [number, number, number, number] } : {}), ...(prop === 'focusDistance' ? { focus: { ...meta } } : {}) });
        track.keys.sort((a, b) => a.frame - b.frame);
      }
    }
  });
}

/**
 * Focus data of a key written now: the camera's focus mode, and its focus target while autofocus
 * tracks one (the key then follows that subject at every frame instead of a fixed distance).
 */
function focusKeyMeta(id: string): FocusKeyMeta {
  const o = S().scene().objects[id];
  if (o?.kind !== 'camera') return {};
  const f = focusSettings(o.data.focus);
  const tracking = f.mode !== 'manual' && !!f.targetId && (f.track || f.area === 'object');
  return { mode: f.mode, targetId: tracking ? f.targetId : null, offsetM: 0 };
}

/** Add Keyframe: the camera's pose, focus, focal length and aperture at the playhead. Control stays manual. */
export function addCameraKeyframe() {
  const s = S();
  const id = controlledCameraId();
  if (!id) return s.toast('Add a camera first', 'warning');
  if (s.playback.playing) s.setPlaying(false);
  const v = liveValues(id);
  if (!v) return;
  const frame = Math.round(S().playback.frame);
  writeKeys(id, frame, v, S().camControl.defaultInterp);
  engine()?.clearHold(id);
  s.toast(`Camera keyframe at frame ${frame}`, 'success', 1500);
}

/** Update Keyframe: rewrites the camera's key at the playhead with what it shows now (other keys untouched). */
export function updateCameraKeyframe() {
  const s = S();
  const id = controlledCameraId();
  if (!id) return;
  const frame = Math.round(s.playback.frame);
  if (!cameraKeyFrames(s.scene(), id).includes(frame)) return s.toast('No camera keyframe here — go to one, or use Add Keyframe', 'warning', 2500);
  const v = liveValues(id);
  if (!v) return;
  writeKeys(id, frame, v, s.camControl.defaultInterp);
  engine()?.clearHold(id);
  s.toast(`Updated camera keyframe at frame ${frame}`, 'success', 1500);
}

export function deleteCameraKeyframe() {
  const s = S();
  const id = controlledCameraId();
  const frame = Math.round(s.playback.frame);
  if (!id || !cameraKeyFrames(s.scene(), id).includes(frame)) return s.toast('No camera keyframe at the playhead', 'warning', 2000);
  s.mutateScene((sc) => {
    for (const t of sc.timeline.tracks) if (t.targetId === id && CAMERA_TRACKS.includes(t.property)) t.keys = t.keys.filter((k) => k.frame !== frame);
    sc.timeline.tracks = sc.timeline.tracks.filter((t) => t.keys.length);
  });
  engine()?.clearHold(id);
  s.toast(`Deleted camera keyframe at frame ${frame}`, 'success', 1500);
}

/** Duplicate Keyframe: copies the key at the playhead one second later (the next free frame). */
export function duplicateCameraKeyframe() {
  const s = S();
  const id = controlledCameraId();
  const scene = s.scene();
  const frame = Math.round(s.playback.frame);
  const frames = cameraKeyFrames(scene, id);
  if (!id || !frames.includes(frame)) return s.toast('No camera keyframe at the playhead to duplicate', 'warning', 2000);
  const tl = scene.timeline;
  let to = Math.min(tl.durationFrames, frame + Math.round(tl.fps));
  while (frames.includes(to) && to < tl.durationFrames) to++;
  if (frames.includes(to)) {
    to = frame - 1;
    while (frames.includes(to) && to > 0) to--;
  }
  if (to < 0 || frames.includes(to)) return s.toast('No free frame to duplicate to', 'warning');
  s.mutateScene((sc) => {
    for (const t of sc.timeline.tracks) {
      if (t.targetId !== id || !CAMERA_TRACKS.includes(t.property)) continue;
      const k = t.keys.find((x) => x.frame === frame);
      if (!k) continue;
      t.keys.push({ ...k, frame: to, value: [...k.value], ...(k.ease ? { ease: [...k.ease] as [number, number, number, number] } : {}) });
      t.keys.sort((a, b) => a.frame - b.frame);
    }
  });
  gotoCameraKeyframe(to);
  s.toast(`Duplicated keyframe ${frame} → ${to}`, 'success', 1500);
}

/** Go to Keyframe: playhead to the key, the camera shows it, editing on (Keyframe Edit). */
export function gotoCameraKeyframe(frame: number) {
  const s = S();
  if (s.playback.playing) s.setPlaying(false);
  s.setFrame(frame);
  if (s.camControl.mode !== 'keyframe') s.setCamControl({ mode: 'keyframe' });
}

export function stepCameraKeyframe(dir: 1 | -1) {
  const s = S();
  const frames = cameraKeyFrames(s.scene(), controlledCameraId());
  const f = Math.round(s.playback.frame);
  const k = dir > 0 ? frames.find((x) => x > f) : [...frames].reverse().find((x) => x < f);
  if (k === undefined) return s.toast(dir > 0 ? 'No later camera keyframe' : 'No earlier camera keyframe', 'info', 1200);
  gotoCameraKeyframe(k);
}

/** Interpolation of the camera's keys at the playhead (all of its tracks). */
export function setCameraKeyInterp(interp: Interpolation) {
  const s = S();
  const id = controlledCameraId();
  const frame = Math.round(s.playback.frame);
  s.mutateScene((sc) => {
    for (const t of sc.timeline.tracks) {
      if (t.targetId !== id || !CAMERA_TRACKS.includes(t.property)) continue;
      const k = t.keys.find((x) => x.frame === frame);
      if (!k) continue;
      k.interp = interp;
      if (interp === 'bezier' && !k.ease) k.ease = [0.42, 0, 0.58, 1];
    }
  });
}

// ───────────────────────── focus ─────────────────────────

export function patchFocus(id: string, patch: Partial<FocusSettings>, key?: string) {
  S().updateObject(
    id,
    (o) => {
      if (o.kind === 'camera') o.data.focus = { ...(o.data.focus ?? {}), ...patch };
    },
    key
  );
}

/**
 * Focus mode. Leaving autofocus keeps the distance it reached (MF starts there, like a real
 * lens); entering it starts from the current distance. MF stops every automatic change.
 */
export function setFocusMode(id: string, mode: FocusSettings['mode']) {
  const s = S();
  const o = s.scene().objects[id];
  if (o?.kind !== 'camera') return;
  const prev = focusSettings(o.data.focus).mode;
  const live = engine()?.liveFocusDistance(id);
  s.updateObject(id, (d) => {
    if (d.kind !== 'camera') return;
    if (prev !== 'manual' && mode === 'manual' && live) d.data.settings.focusDistanceM = Math.round(live * 1000) / 1000;
    d.data.focus = { ...(d.data.focus ?? {}), mode, locked: false };
  });
  if (mode !== 'manual') engine()?.triggerAutofocus();
}

export function setFocusLocked(id: string, locked: boolean) {
  patchFocus(id, { locked });
  if (!locked) engine()?.triggerAutofocus();
}

/**
 * Focus Target = the selected object (or a given one). Choosing a target means autofocus focuses on
 * it: without tracking the target wins whenever it is inside the focus area (priority "Focus target
 * first"); with tracking it is followed anywhere in the frame. A new target forgets a tapped point.
 */
export function setFocusTarget(id: string, targetId?: string | null, track?: boolean) {
  const t = targetId ?? S().selection.find((x) => x !== id) ?? null;
  if (!t) return S().toast('Select the object to focus on first', 'warning', 2000);
  const o = S().scene().objects[id];
  const f = focusSettings(o?.kind === 'camera' ? o.data.focus : undefined);
  const tracking = track ?? f.track;
  patchFocus(id, { targetId: t, trackPoint: null, ...(track !== undefined ? { track } : {}), ...(!tracking ? { priority: 'target' as const } : {}) });
  engine()?.triggerAutofocus();
}

export function clearFocusTarget(id: string) {
  const o = S().scene().objects[id];
  const f = focusSettings(o?.kind === 'camera' ? o.data.focus : undefined);
  patchFocus(id, { targetId: null, track: false, trackPoint: null, ...(f.priority === 'target' ? { priority: 'nearest' as const } : {}) });
  engine()?.triggerAutofocus();
}

/**
 * Tracking on / off. It tracks the chosen focus target; with none chosen, the selected object
 * becomes the target. Tracking needs a continuously measuring mode: MF and AF-S switch to AF-C.
 */
export function trackSelectedObject(id: string, on: boolean) {
  const s = S();
  const f = focusSettings((s.scene().objects[id] as { data?: { focus?: Partial<FocusSettings> } })?.data?.focus);
  if (!on) {
    patchFocus(id, { track: false, trackPoint: null });
    engine()?.triggerAutofocus();
    return;
  }
  const t = f.targetId ?? s.selection.find((x) => x !== id) ?? null;
  if (!t) return s.toast('Choose a focus target (or select the object to track) first', 'warning', 2000);
  patchFocus(id, { track: true, targetId: t, locked: false, ...(t !== f.targetId ? { trackPoint: null } : {}), ...(f.mode === 'manual' || f.mode === 'af-s' ? { mode: 'af-c' as const } : {}) });
  engine()?.triggerAutofocus();
}

/** Distance from the controlled camera to an object at a frame (for focus pulls). */
export function focusDistanceTo(targetId: string, frame?: number): number | null {
  const id = controlledCameraId();
  return id ? (engine()?.focusDistanceTo(id, targetId, frame) ?? null) : null;
}

/** Live preview of a focus pull (ends in MF at the end distance). */
export function previewFocusPull(fromM: number, toM: number, seconds: number, interp: Interpolation, ease?: [number, number, number, number], holdS = 0) {
  const id = controlledCameraId();
  if (!id) return;
  engine()?.previewFocusPull(id, fromM, toM, seconds, interp, ease, holdS);
}

export interface FocusPullSpec {
  fromM: number;
  toM: number;
  /** pull time, s */
  seconds: number;
  interp: Interpolation;
  /** bezier handles for interp 'bezier' */
  ease?: [number, number, number, number];
  /** seconds focus holds on A before the pull starts */
  holdS?: number;
  /** focus targets: the keys measure them at every frame (a moving subject stays sharp) */
  targetA?: string | null;
  targetB?: string | null;
  /** front (−) / back (+) focus added to the measured target distance, m */
  offsetA?: number;
  offsetB?: number;
}

/**
 * Records a focus pull: a key at the playhead (A) and one after hold + pull time (B). With a hold,
 * B's transition time makes A hold first. Keys with targets measure them at every evaluated frame.
 * While the keys play (or the playhead is inside them, with focus priority Animated) they drive
 * the lens; autofocus steps aside and comes back after the last key.
 */
export function recordFocusPull(spec: FocusPullSpec) {
  const { fromM, toM, seconds, interp } = spec;
  const hold = Math.max(0, spec.holdS ?? 0);
  const s = S();
  // never write NaN keys: they break evaluation and every focus readout downstream
  if (![fromM, toM, seconds, hold].every(Number.isFinite) || seconds <= 0) {
    s.toast('Focus pull needs finite distances and a duration above 0 s', 'warning', 3000);
    return;
  }
  const id = controlledCameraId();
  if (!id) return;
  const o = s.scene().objects[id];
  const mode = o?.kind === 'camera' ? focusSettings(o.data.focus).mode : undefined;
  const tl = s.scene().timeline;
  const start = Math.round(s.playback.frame);
  const end = Math.min(tl.durationFrames, start + Math.max(1, Math.round((hold + seconds) * tl.fps)));
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  s.mutateScene((sc) => {
    let track = sc.timeline.tracks.find((t) => t.targetId === id && t.property === 'focusDistance');
    if (!track) {
      track = { id: createId('trk'), targetId: id, property: 'focusDistance', keys: [], muted: false };
      sc.timeline.tracks.push(track);
    }
    track.keys = track.keys.filter((k) => k.frame < start || k.frame > end);
    const ease = interp === 'bezier' ? spec.ease ?? ([0.42, 0, 0.58, 1] as [number, number, number, number]) : undefined;
    track.keys.push({ frame: start, value: [r3(fromM)], interp, ...(ease ? { ease: [...ease] as [number, number, number, number] } : {}), focus: { targetId: spec.targetA ?? null, offsetM: r3(spec.offsetA ?? 0), mode } });
    track.keys.push({ frame: end, value: [r3(toM)], interp: 'smooth', focus: { targetId: spec.targetB ?? null, offsetM: r3(spec.offsetB ?? 0), mode, ...(hold > 0 ? { transitionS: seconds } : {}) } });
    track.keys.sort((a, b) => a.frame - b.frame);
  });
  s.toast(`Focus pull ${formatDistance(fromM)} → ${formatDistance(toM)} keyed at frames ${start}–${end}`, 'success', 2500);
}
