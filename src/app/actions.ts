import { useEditor } from './store';
import { engine } from './engineRef';
import type { CameraData, LightData, SceneObject, Shot, Transform, Vec3T } from '@/project/types';
import { createId, makeObject, transform, uniqueName } from '@/project/defaults';
import { envPreset, locationDefaults, wrapHour, type EnvPreset } from '@/environments/TimeOfDay';
import { aimEuler, newCamera, newCharacter, newLight, newProp } from '@/project/Builders';
import { getProp } from '@/engine/PropLibrary';
import { LIGHTING_TEMPLATES, buildLightingTemplate, type LightingTemplate } from '@/lighting/LightingTemplates';
import { RELIGHT_PRESET_LABELS, defaultEnvLighting, relightPresetEnv, type EnvLighting, type RelightPreset } from '@/lighting/EnvironmentRelight';
import { PROJECT_TEMPLATES } from '@/project/Templates';
import { getFixture } from '@/lighting/Fixtures';
import { STAGE_RIGS, buildStageRig, followTargets } from '@/lighting/StageRigs';
import { applyConsole, consoleTargets, type ConsoleOp, type ConsoleScope } from '@/lighting/StageConsole';
import { resolveOptics } from '@/camera/CameraOptics';
import { getCamera } from '@/camera/CameraDatabase';
import { getLens, lensMaxAperture, lensMinAperture } from '@/camera/LensDatabase';

const S = () => useEditor.getState();

/** Where new objects go: drop point, else in front of the editor camera. */
function placement(point?: Vec3T | null): Vec3T {
  if (point) return point;
  return engine()?.placementPoint() ?? [0, 0, 0];
}

function finishAdd(obj: SceneObject) {
  const s = S();
  obj.name = uniqueName(s.scene(), obj.name);
  s.addObject(obj);
  s.toast(`Added ${obj.name}`, 'success');
  return obj;
}

export function addCharacter(presetId: string, point?: Vec3T | null) {
  const p = placement(point);
  const nav = engine()?.nav;
  // face the viewer
  const yaw = nav ? (Math.atan2(nav.position.x - p[0], nav.position.z - p[2]) * 180) / Math.PI : 0;
  return finishAdd(newCharacter(presetId, p, Math.round(yaw)));
}

export function addProp(presetId: string, point?: Vec3T | null) {
  const def = getProp(presetId);
  return finishAdd(newProp(presetId, placement(point), 0, null, def?.name));
}

export function addLight(fixtureId: string, point?: Vec3T | null) {
  const f = getFixture(fixtureId);
  const target = placement(point);
  if (f.lightType === 'directional') return finishAdd(newLight(fixtureId, [target[0], 8, target[2]], [target[0] - 2, 0, target[2] - 2], f.name, { showFixture: false }));
  const nav = engine()?.nav;
  const dir = nav ? [nav.position.x - target[0], nav.position.z - target[2]] : [1, 1];
  const len = Math.hypot(dir[0], dir[1]) || 1;
  if (f.head && !f.mount) {
    // moving head: on the floor (or the dropped-on surface) upstage of the subject, yoke aimed at it
    const ground = point ? point[1] : 0;
    const p: Vec3T = point ? [round(point[0]), round(ground), round(point[2])] : [round(target[0] - (dir[0] / len) * 2.5 + (dir[1] / len) * 1.2), round(ground), round(target[2] - (dir[1] / len) * 2.5 - (dir[0] / len) * 1.2)];
    const aimAt: Vec3T = point ? [round(point[0] + dir[0] / len), round(ground + 1.5), round(point[2] + dir[1] / len)] : [target[0], 1.5, target[2]];
    return finishAdd(newLight(fixtureId, p, aimAt));
  }
  if (f.mount) {
    // LED strips, practicals and lamps: at their mounting height, facing the subject (or a fixed pitch)
    const ground = point ? point[1] : 0;
    const near = point ? 0 : 1.6;
    const p: Vec3T = point ? [round(point[0]), round(ground + f.mount.y), round(point[2])] : [round(target[0] + (dir[0] / len) * near), round(ground + f.mount.y), round(target[2] + (dir[1] / len) * near)];
    const yaw = (Math.atan2(-(target[0] - p[0]), -(target[2] - p[2])) * 180) / Math.PI;
    const facing = Math.hypot(target[0] - p[0], target[2] - p[2]) > 0.05 ? yaw : (Math.atan2(dir[0], dir[1]) * 180) / Math.PI + 180;
    const o = newLight(fixtureId, p, [target[0], 1.5, target[2]]);
    o.transform.rotation = [f.mount.pitch ?? 0, round(facing), 0];
    return finishAdd(o);
  }
  const pos: Vec3T = [round(target[0] + (dir[0] / len) * 2.5 + 1.2), 2.3, round(target[2] + (dir[1] / len) * 2.5)];
  return finishAdd(newLight(fixtureId, pos, [target[0], 1.5, target[2]]));
}

export function addCamera(opts: { fromView?: boolean; bodyId?: string; lensId?: string } = {}) {
  const e = engine();
  const s = S();
  const name = uniqueName(s.scene(), `Camera ${String.fromCharCode(65 + Object.values(s.scene().objects).filter((o) => o.kind === 'camera').length)}`);
  let cam: SceneObject;
  if (opts.fromView && e) {
    const pose = e.editorPose();
    const pos: Vec3T = [round(pose.position.x), round(pose.position.y), round(pose.position.z)];
    cam = makeObject('camera', newCamera(pos, [0, 0, 0], name, { bodyId: opts.bodyId, lensId: opts.lensId }).data as CameraData, { name, transform: transform(pos, [round(pose.pitch), round(pose.yaw), 0]) });
  } else {
    const target = placement();
    const nav = e?.nav;
    const pos: Vec3T = nav ? [round(nav.position.x), Math.max(1.5, round(nav.position.y * 0.6)), round(nav.position.z)] : [0, 1.6, 4];
    cam = newCamera(pos, [target[0], 1.5, target[2]], name, { bodyId: opts.bodyId, lensId: opts.lensId });
  }
  finishAdd(cam);
  if (!s.scene().activeCameraId) s.setActiveCamera(cam.id);
  e?.autoExposeCameras([cam.id]);
  return cam;
}

export function addGroup() {
  const s = S();
  if (s.selection.length) return s.groupObjects(s.selection);
  return finishAdd(makeObject('group', {}, { name: 'Group', transform: transform(placement()) }));
}

export function applyLightingTemplate(t: LightingTemplate) {
  const s = S();
  const scene = s.scene();
  // subject: selected character, else first character, else placement point
  const selected = s.selection.map((id) => scene.objects[id]).find((o) => o?.kind === 'character' || o?.kind === 'prop' || o?.kind === 'model');
  const subjectObj = selected ?? Object.values(scene.objects).find((o) => o.kind === 'character');
  const subject: Vec3T = subjectObj ? [...subjectObj.transform.position] as Vec3T : placement();
  const camObj = scene.activeCameraId ? scene.objects[scene.activeCameraId] : null;
  const cameraPos: Vec3T = camObj ? ([...camObj.transform.position] as Vec3T) : [subject[0], 1.6, subject[2] + 4];
  const lights = buildLightingTemplate(t, subject, cameraPos);
  const group = makeObject('group', {}, { name: uniqueName(scene, `${t.name} Lighting`), transform: transform([0, 0, 0]) });
  for (const l of lights) l.parentId = group.id;
  s.addObjects([group, ...lights]);
  if (t.timeOfDay !== undefined && scene.environment.sky.mode === 'dynamic')
    s.mutateScene((sc) => {
      sc.environment.sky.useTimeOfDay = true;
      sc.environment.sky.timeOfDay = t.timeOfDay!;
    });
  s.select([group.id]);
  s.toast(`Applied ${t.name} lighting (${lights.length} lights)`, 'success');
}

/** Adds a stage rig (truss + fixtures in console groups, already moving) around the subject; one undo step. */
export function applyStageRig(rigId: string) {
  const s = S();
  const scene = s.scene();
  const rig = STAGE_RIGS.find((r) => r.id === rigId);
  if (!rig) return;
  const selected = s.selection.map((id) => scene.objects[id]).find((o) => o?.kind === 'character' || o?.kind === 'prop' || o?.kind === 'model');
  const subjectObj = selected ?? Object.values(scene.objects).find((o) => o.kind === 'character');
  const subject: Vec3T = subjectObj ? ([subjectObj.transform.position[0], 0, subjectObj.transform.position[2]] as Vec3T) : placement();
  const camObj = scene.activeCameraId ? scene.objects[scene.activeCameraId] : null;
  const cameraPos: Vec3T = camObj ? ([...camObj.transform.position] as Vec3T) : [subject[0], 1.6, subject[2] + 6];
  const { objects, haze } = buildStageRig(rig.id, subject, cameraPos);
  followTargets(objects, subjectObj?.id ?? null);
  const group = makeObject('group', {}, { name: uniqueName(scene, rig.name), transform: transform([0, 0, 0]) });
  for (const o of objects) o.parentId = group.id;
  s.mutateScene((sc) => {
    sc.objects[group.id] = group;
    sc.order.push(group.id);
    for (const o of objects) {
      sc.objects[o.id] = o;
      sc.order.push(o.id);
    }
    if (!(sc.environment.stageHaze! > 0)) sc.environment.stageHaze = haze;
  });
  s.select([group.id]);
  s.toast(`Added ${rig.name} (${objects.filter((o) => o.kind === 'light').length} fixtures)`, 'success');
}

/** Stage console: applies one operation to the chosen fixtures as one undo step. */
export function stageConsole(scope: ConsoleScope, op: ConsoleOp, key?: string) {
  const s = S();
  const ids = consoleTargets(s.scene(), scope, s.selection);
  if (!ids.length) {
    s.toast('No stage fixtures to control in that scope', 'warning', 2000);
    return 0;
  }
  let n = 0;
  s.mutateScene((sc) => void (n = applyConsole(sc as never, ids, op)), key ? { key } : undefined);
  return n;
}

export function deleteSelection() {
  const s = S();
  if (!s.selection.length) return;
  const n = s.selection.length;
  s.removeObjects(s.selection);
  s.select([]);
  s.toast(`Deleted ${n} object${n > 1 ? 's' : ''}`);
}

export function duplicateSelection() {
  const s = S();
  if (!s.selection.length) return;
  const ids = s.duplicateObjects(s.selection);
  s.select(ids);
}

export function focusSelection() {
  engine()?.focusSelection();
}

export type SnapAction = 'floor' | 'surface' | 'object' | 'wall' | 'ceiling' | 'grid';

/** Snap the selected objects by their real shape (Engine.snapObjects). */
/** Eases the sun to an hour (one undo step); turns the time-of-day sun on. */
export function animateTimeOfDay(hour: number) {
  const s = S();
  s.mutateScene((sc) => {
    sc.environment.sky.useTimeOfDay = true;
    if (sc.environment.sky.mode === 'color') sc.environment.sky.mode = 'dynamic';
  }, { key: 'tod-jump' });
  useEditor.setState((st) => {
    st.tod.playing = false;
    st.tod.target = wrapHour(hour);
  });
}

export function setTimePlaying(playing: boolean) {
  const s = S();
  if (playing) {
    const sky = s.scene().environment.sky;
    if (!sky.useTimeOfDay || sky.mode === 'color') {
      s.mutateScene((sc) => {
        sc.environment.sky.useTimeOfDay = true;
        if (sc.environment.sky.mode === 'color') sc.environment.sky.mode = 'dynamic';
      });
    }
  }
  useEditor.setState((st) => {
    st.tod.playing = playing;
    st.tod.target = null;
  });
}

const PRESET_LABELS: Record<EnvPreset, string> = { reset: 'Environment reset', realistic: 'Realistic daylight', cinematic: 'Cinematic golden hour', studio: 'Studio lighting' };

/** Reset Environment / Realistic / Cinematic / Studio Lighting (one undo step, eased time). */
export function applyEnvPreset(p: EnvPreset) {
  const s = S();
  const env = s.scene().environment;
  const r = envPreset(p, env, locationDefaults(env.presetId));
  s.mutateScene((sc) => {
    sc.environment.sky = r.env.sky;
    sc.environment.weather = r.env.weather;
    sc.environment.exposure = r.env.exposure;
  });
  useEditor.setState((st) => {
    st.tod.playing = false;
    st.tod.target = r.hour;
  });
  s.toast(PRESET_LABELS[p], 'success', 1500);
}

/** Changes the relighting of an imported environment (one undo step; parts update live). */
export function setEnvLighting(groupId: string, patch: Partial<EnvLighting>, key?: string) {
  S().mutateScene((sc) => {
    const g = sc.objects[groupId];
    if (g?.kind !== 'group' || !g.data.env) return;
    g.data.env.lighting = { ...(g.data.env.lighting ?? defaultEnvLighting('preserve')), ...patch };
    if (patch.mode && patch.ownLights === undefined) g.data.env.lighting.ownLights = patch.mode === 'preserve';
  }, key ? { key } : undefined);
}

/**
 * Relight preset for an imported environment: Match Scene keeps the scene lighting; Daylight,
 * Golden Hour, Sunset, Night and Custom set the scene's sky, sun, exposure and time of day (eased);
 * Studio a dark studio sky plus a studio softbox setup of real lights; HDRI the scene's HDRI sky.
 * The environment switches to Use Scene Lighting unless it is in Hybrid.
 */
export function applyRelightPreset(groupId: string, preset: RelightPreset) {
  const s = S();
  const g = s.scene().objects[groupId];
  if (g?.kind !== 'group' || !g.data.env) return;
  const cur = g.data.env.lighting ?? defaultEnvLighting('preserve');
  const r = relightPresetEnv(preset, s.scene().environment, cur.custom);
  if (r.error) return s.toast(r.error, 'warning', 3500);
  s.mutateScene((sc) => {
    sc.environment.sky = r.env.sky;
    sc.environment.weather = r.env.weather;
    sc.environment.exposure = r.env.exposure;
    const e = (sc.objects[groupId] as typeof g).data.env!;
    const mode = cur.mode === 'hybrid' ? 'hybrid' : 'scene';
    e.lighting = { ...cur, preset, mode, ownLights: mode === 'scene' ? false : cur.ownLights };
  });
  if (r.hour !== null)
    useEditor.setState((st) => {
      st.tod.playing = false;
      st.tod.target = r.hour;
    });
  if (r.template) {
    const t = LIGHTING_TEMPLATES.find((x) => x.id === r.template);
    if (t) applyLightingTemplate(t);
  }
  s.toast(`Relight: ${RELIGHT_PRESET_LABELS[preset]}`, 'success', 1500);
}

export function snapSelection(mode: SnapAction) {
  const s = useEditor.getState();
  if (!s.selection.length) return s.toast('Select objects to snap first.', 'info');
  const n = engine()?.snapObjects(s.selection, mode) ?? 0;
  if (n) s.toast(`Snapped ${n} object${n > 1 ? 's' : ''} to ${mode}.`, 'success', 1500);
}

/** Keyframe the transform of each selected object at the current frame. */
export function keySelection() {
  const s = S();
  const frame = Math.round(s.playback.frame);
  let n = 0;
  // a camera still settling after a joystick / keyboard move is committed first, and keyed as
  // it is shown (its animation at the playhead or the held manual pose), so keying never jumps it
  const e = engine();
  e?.flushPilot();
  for (const id of s.selection) {
    const o = S().scene().objects[id];
    if (!o) continue;
    const live = o.kind === 'camera' ? e?.cameraKeyState(id) : null;
    const t = live?.transform ?? o.transform;
    s.setKey(id, 'transform', frame, [...t.position, ...t.rotation, ...t.scale]);
    e?.clearHold(id);
    n++;
  }
  if (n) s.toast(`Keyed ${n} transform${n > 1 ? 's' : ''} at frame ${frame}`, 'success');
  else s.toast('Select an object to set a keyframe', 'warning');
}

export function keyProperty(id: string, property: 'focalLength' | 'focusDistance' | 'aperture' | 'lightOutput' | 'lightKelvin', value: number) {
  const s = S();
  s.setKey(id, property, Math.round(s.playback.frame), [value]);
}

export function keySunTime(hour: number) {
  const s = S();
  s.setKey('__environment__', 'sunTime', Math.round(s.playback.frame), [hour]);
}

export function lookThrough(id: string) {
  const s = S();
  s.setActiveCamera(id);
  s.setViewMode('camera');
}

/** Aim a camera or light at a point (or object). */
export function aimAt(id: string, target: Vec3T) {
  const s = S();
  const o = s.scene().objects[id];
  if (!o) return;
  s.setTransform(id, { ...o.transform, rotation: aimEuler(o.transform.position, target) }, true);
}

export function focusOnObject(cameraId: string, targetId: string) {
  const e = engine();
  const s = S();
  const cam = s.scene().objects[cameraId];
  if (!e || cam?.kind !== 'camera') return;
  const v = e.views.get(targetId);
  const cv = e.views.get(cameraId);
  if (!v || !cv) return;
  const p = v.focusPoint();
  const c = (cv as unknown as { head: { getPosition(): { distance(x: unknown): number } } }).head.getPosition();
  const d = Math.round(c.distance(p) * 100) / 100;
  s.updateObject(cameraId, (o) => {
    if (o.kind === 'camera') o.data.settings.focusDistanceM = d;
  });
}

export function setLightData(id: string, recipe: (d: LightData) => void, key?: string) {
  S().updateObject(id, (o) => void (o.kind === 'light' && recipe(o.data as LightData)), key);
}

export function loadTemplate(id: string) {
  const t = PROJECT_TEMPLATES.find((x) => x.id === id) ?? PROJECT_TEMPLATES[0];
  const s = S();
  s.loadProject(t.build());
  s.setViewMode('perspective');
  engine()?.autoExposeCameras();
  s.setUi({ dialog: null });
  s.toast(`Template loaded: ${t.name}`, 'success');
}

/** Capture the active camera as a storyboard shot (with thumbnail + blocking). */
export async function captureShot(): Promise<Shot | null> {
  const s = S();
  const scene = s.scene();
  const camId = scene.activeCameraId;
  const cam = camId ? scene.objects[camId] : null;
  if (!cam || cam.kind !== 'camera') {
    s.toast('Add a camera first', 'warning');
    return null;
  }
  const e = engine();
  let thumb: string | null = null;
  try {
    thumb = e ? await e.thumbnail(cam.id, 480) : null;
  } catch (err) {
    console.warn(err);
  }
  const blocking: Record<string, Transform> = {};
  for (const o of Object.values(scene.objects)) if (o.kind !== 'light' && o.kind !== 'group') blocking[o.id] = o.transform;
  const optics = resolveOptics(cam.data);
  const focal = optics.focalMm;
  const shotType = focal >= 85 ? 'CU' : focal >= 50 ? 'MCU' : focal >= 35 ? 'MS' : focal >= 24 ? 'WS' : 'EWS';
  const n = scene.shots.length + 1;
  const fps = scene.timeline.fps;
  // Shot range: the camera-cut segment under the playhead, or the whole timeline without cuts.
  const playhead = s.playback.frame;
  const cuts = scene.timeline.markers.filter((m) => m.cameraId).map((m) => m.frame).sort((a, b) => a - b);
  const startFrame = cuts.length ? Math.max(0, ...cuts.filter((f) => f <= playhead)) : 0;
  const endFrame = cuts.find((f) => f > playhead) ?? scene.timeline.durationFrames;
  const shot: Shot = {
    id: createId('shot'),
    number: `${n}`,
    sceneName: scene.name,
    title: `Shot ${n}`,
    description: '',
    shotType,
    cameraObjectId: cam.id,
    camera: { data: JSON.parse(JSON.stringify(cam.data)), transform: JSON.parse(JSON.stringify(cam.transform)) },
    movement: scene.timeline.tracks.some((t) => t.targetId === cam.id) ? 'Animated (see timeline)' : 'Static',
    blocking,
    lighting: Object.values(scene.objects)
      .filter((o) => o.kind === 'light')
      .map((o) => o.name)
      .slice(0, 6)
      .join(', '),
    durationSec: Math.round(((endFrame - startFrame) / fps) * 10) / 10,
    fps,
    startFrame,
    endFrame,
    thumbnail: thumb,
    notes: ''
  };
  s.addShot(shot);
  s.toast(`Captured ${shot.title}`, 'success');
  return shot;
}

/** Restore a shot's camera (creating it again if it was deleted). */
export function gotoShot(shot: Shot) {
  const s = S();
  const scene = s.scene();
  if (!shot.camera) return;
  let id = shot.cameraObjectId;
  if (!id || !scene.objects[id]) {
    const obj = makeObject('camera', shot.camera.data, { name: `${shot.title} cam`, transform: shot.camera.transform });
    s.addObject(obj, { select: false });
    id = obj.id;
  } else {
    s.updateObject(id, (o) => {
      if (o.kind !== 'camera') return;
      o.data = JSON.parse(JSON.stringify(shot.camera!.data));
      o.transform = JSON.parse(JSON.stringify(shot.camera!.transform));
    });
  }
  s.setActiveCamera(id);
  s.setFrame(shot.startFrame);
  s.setViewMode('camera');
}

function round(v: number) {
  return Math.round(v * 100) / 100;
}

/** Target camera for library actions: selected camera, else the active one. */
export function targetCameraId(): string | null {
  const s = S();
  const sel = s.selection[0] ? s.scene().objects[s.selection[0]] : null;
  if (sel?.kind === 'camera') return sel.id;
  return s.scene().activeCameraId;
}

/** Swap the camera body, keeping lens and settings where they remain valid. */
export function applyBody(cameraId: string, bodyId: string) {
  const body = getCamera(bodyId);
  S().updateObject(cameraId, (o) => {
    if (o.kind !== 'camera') return;
    o.data.bodyId = bodyId;
    const st = o.data.settings;
    if (!body.sensorModes.some((m) => m.id === st.sensorModeId)) st.sensorModeId = body.sensorModes[0].id;
    if (body.isoRange) st.iso = Math.min(body.isoRange[1], Math.max(body.isoRange[0], st.iso));
    if (body.maxFrameRate && st.fps > body.maxFrameRate) st.fps = body.maxFrameRate;
  });
  S().toast(`${body.manufacturer} ${body.model} applied`, 'success');
}

/** Mount a different lens; clamps focal length / aperture into the lens' range. */
export function applyLens(cameraId: string, lensId: string) {
  const lens = getLens(lensId);
  S().updateObject(cameraId, (o) => {
    if (o.kind !== 'camera') return;
    o.data.lensId = lensId;
    const st = o.data.settings;
    st.focalLengthMm = Math.min(lens.focalMaxMm, Math.max(lens.focalMinMm, st.focalLengthMm));
    st.aperture = Math.min(lensMinAperture(lens), Math.max(lensMaxAperture(lens), st.aperture));
    st.anamorphicSqueeze = lens.anamorphicSqueeze;
    if (lens.minFocusM && st.focusDistanceM < lens.minFocusM) st.focusDistanceM = lens.minFocusM;
  });
  S().toast(`${lens.productName} mounted`, 'success');
}

/** Put every object back where it was when the shot was captured (continuity / blocking restore). */
export function restoreBlocking(shot: Shot) {
  const s = S();
  const scene = s.scene();
  const entries = Object.entries(shot.blocking).filter(([id]) => scene.objects[id]) as Array<[string, Transform]>;
  if (!entries.length) return;
  s.setTransforms(entries);
  s.toast(`Restored blocking of ${entries.length} object(s) from ${shot.title}`, 'success');
}

/** Continuity check: objects whose transform differs from the shot's snapshot. */
export function continuityDiff(shot: Shot): Array<{ id: string; name: string; moved: number; rotated: number; missing: boolean }> {
  const scene = S().scene();
  const out: Array<{ id: string; name: string; moved: number; rotated: number; missing: boolean }> = [];
  for (const [id, t] of Object.entries(shot.blocking)) {
    const o = scene.objects[id];
    if (!o) {
      out.push({ id, name: id, moved: 0, rotated: 0, missing: true });
      continue;
    }
    const p = o.transform.position;
    const moved = Math.hypot(p[0] - t.position[0], p[1] - t.position[1], p[2] - t.position[2]);
    const rotated = Math.max(...o.transform.rotation.map((r, i) => Math.abs(((r - t.rotation[i] + 540) % 360) - 180)));
    if (moved > 0.01 || rotated > 0.5) out.push({ id, name: o.name, moved, rotated, missing: false });
  }
  return out;
}

/** Re-render the thumbnail of a shot from its camera. */
export async function recaptureShot(shot: Shot) {
  const e = engine();
  if (!e || !shot.cameraObjectId) return;
  gotoShot(shot);
  const thumb = await e.thumbnail(shot.cameraObjectId, 480);
  S().updateShot(shot.id, (x) => void (x.thumbnail = thumb));
}

/**
 * Fullscreen viewport: hides the panels, timeline and top bar; where the browser allows it
 * (desktop, iPadOS Safari, installed app) the page also goes fullscreen. Toggles.
 */
export function toggleFocusView(on = !S().ui.focusView) {
  S().setUi({ focusView: on });
  const d = document as Document & { webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
  const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
  try {
    if (on && !(d.fullscreenElement ?? d.webkitFullscreenElement)) {
      if (el.requestFullscreen) void el.requestFullscreen().catch(() => {});
      else el.webkitRequestFullscreen?.();
    } else if (!on && (d.fullscreenElement ?? d.webkitFullscreenElement)) {
      if (d.exitFullscreen) void d.exitFullscreen().catch(() => {});
      else d.webkitExitFullscreen?.();
    }
  } catch {
    /* fullscreen not allowed here: the panels are still hidden */
  }
}
