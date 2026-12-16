import { createId } from '@/project/defaults';
import type { Marker, SceneDoc, Timeline } from '@/project/types';

/**
 * Camera cuts on the timeline: each marker with a `cameraId` switches the shown camera from its
 * frame on (see `cameraAtFrame`). These helpers edit them as shot segments — A Cam 0–72, B Cam
 * 72–150, … — for the timeline's Cameras lane, playback and rendering.
 */

export interface CutSegment {
  /** first frame of the segment */
  start: number;
  /** frame the next segment starts at (or the timeline's end) */
  end: number;
  cameraId: string | null;
  /** the cut marker that starts this segment; null for the part before the first cut */
  markerId: string | null;
}

export const CUT_COLOR = '#4cc9f0';

export const cutMarkers = (tl: Timeline) => tl.markers.filter((m) => m.cameraId).sort((a, b) => a.frame - b.frame);

/** Shot segments over the timeline. Before the first cut the active camera is shown (`fallback`). */
export function cutSegments(tl: Timeline, fallback: string | null): CutSegment[] {
  const cuts = cutMarkers(tl).filter((m) => m.frame < tl.durationFrames);
  const out: CutSegment[] = [];
  if (!cuts.length || cuts[0].frame > 0) out.push({ start: 0, end: cuts[0]?.frame ?? tl.durationFrames, cameraId: fallback, markerId: null });
  cuts.forEach((m, i) => out.push({ start: m.frame, end: cuts[i + 1]?.frame ?? tl.durationFrames, cameraId: m.cameraId, markerId: m.id }));
  return out.filter((s) => s.end > s.start);
}

const label = (scene: SceneDoc, cameraId: string | null) => `Cut → ${(cameraId && scene.objects[cameraId]?.name) || 'camera'}`;

/**
 * Cut to `cameraId` at `frame`. The first cut of a timeline also pins what plays before it: a cut
 * at frame 0 to `from` (the camera shown until now), so "A then B" stays A then B whichever
 * camera is active later. A cut already at that frame is replaced. Turns cuts on.
 */
export function addCut(scene: SceneDoc, frame: number, cameraId: string, from: string | null): Marker {
  const tl = scene.timeline;
  const f = Math.max(0, Math.min(tl.durationFrames - 1, Math.round(frame)));
  if (!cutMarkers(tl).length && f > 0 && from && scene.objects[from]) tl.markers.push({ id: createId('mk'), frame: 0, label: label(scene, from), color: CUT_COLOR, cameraId: from });
  tl.markers = tl.markers.filter((m) => !(m.cameraId && m.frame === f));
  const m: Marker = { id: createId('mk'), frame: f, label: label(scene, cameraId), color: CUT_COLOR, cameraId };
  tl.markers.push(m);
  tl.markers.sort((a, b) => a.frame - b.frame);
  tl.useCameraCuts = true;
  return m;
}

export function setCutCamera(scene: SceneDoc, markerId: string, cameraId: string) {
  const m = scene.timeline.markers.find((x) => x.id === markerId);
  if (!m) return;
  m.cameraId = cameraId;
  m.label = label(scene, cameraId);
}

export function removeCut(scene: SceneDoc, markerId: string) {
  scene.timeline.markers = scene.timeline.markers.filter((m) => m.id !== markerId);
}

/** Frames a cut can move to: after the previous cut and before the next one (never onto them). */
export function cutRange(tl: Timeline, markerId: string): [number, number] {
  const cuts = cutMarkers(tl);
  const i = cuts.findIndex((m) => m.id === markerId);
  const lo = i > 0 ? cuts[i - 1].frame + 1 : 0;
  const hi = i >= 0 && i < cuts.length - 1 ? cuts[i + 1].frame - 1 : tl.durationFrames - 1;
  return [lo, Math.max(lo, hi)];
}

export function moveCut(scene: SceneDoc, markerId: string, frame: number) {
  const m = scene.timeline.markers.find((x) => x.id === markerId);
  if (!m) return;
  const [lo, hi] = cutRange(scene.timeline, markerId);
  m.frame = Math.max(lo, Math.min(hi, Math.round(frame)));
  scene.timeline.markers.sort((a, b) => a.frame - b.frame);
}

/** Removes the cuts to a camera that no longer exists. */
export function dropCutsTo(tl: Timeline, gone: Set<string>) {
  tl.markers = tl.markers.filter((m) => !(m.cameraId && gone.has(m.cameraId)));
}

// ─────────────────────────── duration ───────────────────────────

export const MIN_DURATION_FRAMES = 1;
export const MAX_DURATION_FRAMES = 24 * 60 * 60 * 2; // two hours at 24 fps

/** Last frame anything is placed at: keys, markers / cuts, audio starts. */
export function contentEndFrame(tl: Timeline): number {
  let end = 0;
  for (const t of tl.tracks) for (const k of t.keys) end = Math.max(end, k.frame);
  for (const m of tl.markers) end = Math.max(end, m.frame);
  for (const a of tl.audio) end = Math.max(end, a.startFrame);
  return end;
}

/** What lies after a given end: kept in the project, not played or rendered. */
export function pastEnd(tl: Timeline, frames: number) {
  let keys = 0;
  for (const t of tl.tracks) for (const k of t.keys) if (k.frame > frames) keys++;
  const cuts = tl.markers.filter((m) => m.cameraId && m.frame >= frames).length;
  const markers = tl.markers.filter((m) => !m.cameraId && m.frame > frames).length;
  return { keys, cuts, markers };
}

/** Sets the length; keys and cuts past the new end are kept (lengthening again brings them back). */
export function setDurationFrames(tl: Timeline, frames: number) {
  if (!Number.isFinite(frames)) return;
  tl.durationFrames = Math.max(MIN_DURATION_FRAMES, Math.min(MAX_DURATION_FRAMES, Math.round(frames)));
}
