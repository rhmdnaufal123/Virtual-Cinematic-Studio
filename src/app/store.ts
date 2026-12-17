import { dropCutsTo } from '@/animation/cuts';
import { create } from 'zustand';
import { immer } from 'zustand/middleware/immer';
import { enableMapSet, type Draft } from 'immer';
import type { AssetMeta, FocusSettings, Interpolation, Keyframe, ProjectDoc, SceneDoc, SceneObject, Shot, Track, TrackProperty, Transform, VegetationKind } from '@/project/types';
import type { MeterMode } from '@/rendering/ExposureMeter';
import { createId, newProject, newScene, uniqueName } from '@/project/defaults';

enableMapSet();

export type GizmoMode = 'select' | 'translate' | 'rotate' | 'scale';
export type ViewMode = 'perspective' | 'camera' | 'top' | 'front' | 'side';
export type LeftPanel =
  | 'hierarchy'
  | 'characters'
  | 'props'
  | 'environments'
  | 'cameras'
  | 'lenses'
  | 'lighting'
  | 'materials'
  | 'animation'
  | 'effects'
  | 'assets'
  | 'online';

export interface Overlays {
  grid: boolean;
  axes: boolean;
  safeFrame: boolean;
  actionSafe: boolean;
  titleSafe: boolean;
  thirds: boolean;
  goldenRatio: boolean;
  goldenSpiral: boolean;
  symmetry: boolean;
  crosshair: boolean;
  horizon: boolean;
  frustums: boolean;
  lightHelpers: boolean;
  cameraPath: boolean;
  focusPlane: boolean;
  /** Camera view only: edges inside the depth of field highlighted. */
  focusPeaking: boolean;
  /** Camera view only: stripes where the displayed level reaches 95 %. */
  zebras: boolean;
  /** Camera view only: exposure meter read from the rendered frame. */
  exposureMeter: boolean;
  /** Camera view only: small viewfinder-style meter scale (−3 … +3) in the HUD, same reading. */
  meterMini: boolean;
  /** Camera view only: luminance + RGB histogram of the displayed frame. */
  histogram: boolean;
  /** Camera view only: false-colour bands of the displayed signal. */
  falseColor: boolean;
  /** Camera view only: blinking warning on clipped channels. */
  clipWarning: boolean;
  stats: boolean;
  letterbox: boolean;
}

export interface TerrainBrush {
  mode: 'raise' | 'lower' | 'flatten' | 'smooth' | 'plant' | 'erase';
  /** metres */
  radius: number;
  /** raise / lower: metres per dab at the centre; flatten / smooth: blend 0–1 */
  strength: number;
  plant: VegetationKind;
  /** plants per dab */
  density: number;
}

export type SpeedPreset = 'very-slow' | 'slow' | 'normal' | 'fast' | 'very-fast' | 'custom';
export const SPEED_VALUES: Record<Exclude<SpeedPreset, 'custom'>, number> = {
  'very-slow': 0.5,
  slow: 1.5,
  normal: 4,
  fast: 9,
  'very-fast': 20
};

export interface NavSettings {
  mode: 'fly' | 'orbit';
  speed: SpeedPreset;
  customSpeed: number;
  sensitivityH: number;
  sensitivityV: number;
  invertY: boolean;
  collision: boolean;
  smoothing: number;
  /** When in camera view, navigation drives the active cine camera ("pilot" mode). */
  pilotCamera: boolean;
}

/** Navigation defaults (Full Camera Reset restores these; Reset Speed restores the speed). */
export const DEFAULT_NAV: NavSettings = { mode: 'fly', speed: 'normal', customSpeed: 4, sensitivityH: 1, sensitivityV: 1, invertY: false, collision: false, smoothing: 0.5, pilotCamera: false };

/** Movement speed in m/s for the navigation settings — the one value every control reads. */
export function navSpeed(n: Pick<NavSettings, 'speed' | 'customSpeed'>): number {
  return n.speed === 'custom' ? n.customSpeed : SPEED_VALUES[n.speed];
}

/**
 * How the active camera responds to the user and to its animation:
 *  manual   – the user drives it; its own keyframes don't move it (Update Keyframe writes them)
 *  preview  – it follows its animation at the playhead; manual moves are temporary
 *  keyframe – it shows its animation at the playhead; manual moves hold until the playhead moves
 *             or are written with Add / Update Keyframe
 */
export type CameraControlMode = 'manual' | 'preview' | 'keyframe';

export interface CameraControlSettings {
  mode: CameraControlMode;
  /** Seconds for Reset Camera Position (eased in and out). */
  resetDuration: number;
  /** Reset jumps without a transition. */
  resetInstant: boolean;
  /** Interpolation given to new keys. */
  defaultInterp: Interpolation;
  /** Manual moves of animated objects write a key at the playhead right away. */
  autoKey: boolean;
}

export const DEFAULT_CAM_CONTROL: CameraControlSettings = { mode: 'manual', resetDuration: 0.8, resetInstant: false, defaultInterp: 'smooth', autoKey: false };

/** Live autofocus readout for the viewport indicator and the toolbar (runtime only). */
export interface FocusUi {
  cameraId: string;
  mode: FocusSettings['mode'];
  state: 'idle' | 'searching' | 'focusing' | 'locked' | 'failed';
  distance: number;
  /** Area rectangle / circle in gate coordinates (−1..1, y up). */
  area: { kind: 'box' | 'circle'; cx: number; cy: number; hx: number; hy: number } | null;
  /** Subject marker in gate coordinates, or null. */
  marker: [number, number] | null;
  subject: string | null;
  locked: boolean;
  tracking: boolean;
  /** The tracked target disappeared (focus held). */
  lost: boolean;
  /** Why it is lost: out of the frame, hidden behind something, or gone from the scene. */
  lostReason?: 'frame' | 'occluded' | 'missing' | null;
  /** A large imported mesh in the focus area is still being prepared for exact ray casts (focus holds). */
  preparing?: boolean;
  /** Focus keys drive the lens now (animated focus): the key's target, pulling or holding. */
  animated?: { target: string | null; transitioning: boolean; fallback: boolean };
}

export interface Toast {
  id: string;
  kind: 'info' | 'success' | 'error' | 'warning';
  message: string;
}

interface History {
  past: SceneDoc[];
  future: SceneDoc[];
  lastKey: string | null;
  lastTime: number;
}

export type SnapModeId = 'auto' | 'surface' | 'grid' | 'vertex' | 'edge' | 'center' | 'object' | 'floor' | 'wall' | 'ceiling';

export interface SnapSettings {
  /** gizmo increments (position = gridSize, rotation = angle, scale) */
  grid: boolean;
  gridSize: number;
  angle: number;
  scale: number;
  /** live surface snapping while moving objects */
  surface: boolean;
  /** Auto | Surface, plus target filters (floor / wall / ceiling / object) and point refinements (vertex / edge / center / grid) */
  modes: SnapModeId[];
  /** furthest the snapped position may be from where the gizmo would put the object (m) */
  distance: number;
  /** gap kept between the contact and the surface (m) */
  offset: number;
  /** turn the object to suit the surface (face out of walls, stay upright on floors) */
  alignRotation: boolean;
  /** tilt with the surface normal (slopes, angled faces) instead of staying upright */
  alignNormal: boolean;
  /** 0 = sticky (holds a surface past its edge), 1 = switches surfaces at once */
  sensitivity: number;
}

export const DEFAULT_SNAP: SnapSettings = {
  grid: false,
  gridSize: 0.25,
  angle: 15,
  scale: 0.1,
  surface: false,
  modes: ['auto'],
  distance: 3,
  offset: 0,
  alignRotation: true,
  alignNormal: false,
  sensitivity: 0.6
};

export interface EditorState {
  project: ProjectDoc;
  selection: string[];
  gizmoMode: GizmoMode;
  gizmoSpace: 'world' | 'local';
  /** touch layout: bigger gizmo with wider grab zones (set by the adaptive layout, UI only) */
  gizmoTouch: boolean;
  /** precision mode: fine fixed steps (1 cm, 1°, 1 %) while dragging the gizmo */
  gizmoPrecision: boolean;
  snap: SnapSettings;
  /** "Import as environment" dialog for a stored model asset */
  envImport: { assetId: string } | null;
  setEnvImport: (v: { assetId: string } | null) => void;
  /** live snap read-out while dragging (surface + contact), null when idle */
  snapHint: { kind: string; contact: string; valid: boolean } | null;
  viewMode: ViewMode;
  overlays: Overlays;
  multiView: boolean;
  pip: boolean;
  /**
   * PiP render quality: 'match' = the Camera Preview pipeline and quality at the PiP's displayed
   * size; 'performance' = half resolution, no TAA / SSAO, lower DOF quality (shown as reduced);
   * 'custom' = the Camera Preview quality at a chosen width (height from the gate aspect).
   */
  pipQuality: PipQuality;
  setPipQuality: (p: Partial<PipQuality>) => void;
  /** Active terrain / vegetation brush (Environment → Terrain & vegetation); null = normal editing. */
  terrainBrush: TerrainBrush | null;
  /** Character being driven with WASD / joystick (Inspector → Drive); recording writes keys while the timeline plays. */
  drive: { id: string; recording: boolean } | null;
  /** Time-of-day playback: running clock (speed in clock minutes per second) and an eased jump target. */
  tod: { playing: boolean; speed: number; target: number | null };
  /** Light waiting for its aim target to be tapped in the viewport (null = not picking). */
  aimPick: string | null;
  /** Exposure meter mode; spot in frame uv (y down); picking = the next viewport tap sets the spot. */
  meter: { mode: MeterMode; spot: [number, number] | null; picking: boolean };
  setMeter: (p: Partial<EditorState['meter']>) => void;
  /** Viewport shading (editor only; renders and exports are always lit). */
  shading: 'lit' | 'clay' | 'wireframe';
  nav: NavSettings;
  playback: { playing: boolean; frame: number; speed: number };
  /** Camera currently looked through during playback (camera cuts) — runtime only. */
  playbackCameraId: string | null;
  /** Global-illumination bake status (engine/gi) — runtime only. */
  giStatus: { state: 'off' | 'waiting' | 'baking' | 'ready' | 'unsupported'; progress: number; probes: number; dims: [number, number, number] | null; bakeMs: number };
  camControl: CameraControlSettings;
  /** Autofocus status of the active camera (runtime only). */
  focusUi: FocusUi | null;
  /** Objects with manual changes not written to their keys at the playhead (runtime only). */
  unkeyed: string[];
  ui: {
    leftPanel: LeftPanel;
    leftOpen: boolean;
    rightOpen: boolean;
    timelineOpen: boolean;
    timelineHeight: number;
    storyboardOpen: boolean;
    dialog: null | 'customizeUi' | 'welcome' | 'graphics' | 'export' | 'project' | 'import' | 'shortcuts' | 'render' | 'about' | 'templates' | 'projectSettings' | 'profile' | 'renderPreview' | 'sketchfab';
    joysticks: boolean;
    sheet: null | 'inspector' | 'library' | 'timeline' | 'storyboard';
    /** Interface density: auto (finger-sized on touch screens), touch (always) or compact. */
    density: UiDensity;
    /** Viewport fills the window: panels, timeline and top bar hidden. */
    focusView: boolean;
    /** Performance Monitor panel over the viewport. */
    perfMonitor?: boolean;
  };
  toasts: Toast[];
  dirty: boolean;
  lastSavedAt: number | null;
  history: History;
  /** Monotonic counter used by the engine to know when to resync everything (load/undo). */
  revision: number;

  // ── actions ──
  scene: () => SceneDoc;
  mutateScene: (recipe: (s: Draft<SceneDoc>) => void, opts?: { record?: boolean; key?: string }) => void;
  undo: () => void;
  redo: () => void;
  addObject: (obj: SceneObject, opts?: { select?: boolean }) => void;
  addObjects: (objs: SceneObject[]) => void;
  removeObjects: (ids: string[]) => void;
  duplicateObjects: (ids: string[]) => string[];
  updateObject: (id: string, recipe: (o: Draft<SceneObject>) => void, key?: string) => void;
  setTransform: (id: string, t: Transform, record?: boolean) => void;
  setTransforms: (entries: Array<[string, Transform]>) => void;
  groupObjects: (ids: string[]) => void;
  ungroup: (groupId: string) => void;
  setParent: (id: string, parentId: string | null) => void;
  reorder: (id: string, beforeId: string | null) => void;
  select: (ids: string[], mode?: 'set' | 'add' | 'toggle') => void;
  setActiveCamera: (id: string | null) => void;
  setGizmoMode: (m: GizmoMode) => void;
  setViewMode: (v: ViewMode) => void;
  setOverlay: (k: keyof Overlays, v: boolean) => void;
  setUi: (p: Partial<EditorState['ui']>) => void;
  setNav: (p: Partial<NavSettings>) => void;
  setCamControl: (p: Partial<CameraControlSettings>) => void;
  setSnap: (p: Partial<EditorState['snap']>) => void;
  setFrame: (f: number) => void;
  setPlaying: (p: boolean) => void;
  setPlaybackSpeed: (s: number) => void;
  loadProject: (p: ProjectDoc) => void;
  newProject: (name?: string) => void;
  renameProject: (name: string) => void;
  switchScene: (id: string) => void;
  addScene: (name?: string) => void;
  duplicateScene: (id: string) => void;
  deleteScene: (id: string) => void;
  renameScene: (id: string, name: string) => void;
  addAsset: (a: AssetMeta) => void;
  updateAsset: (id: string, recipe: (a: Draft<AssetMeta>) => void) => void;
  removeAsset: (id: string) => void;
  /** Writes (or overwrites) a key; new keys get `interp` or the default interpolation. */
  setKey: (targetId: string, property: TrackProperty, frame: number, value: number[], interp?: Interpolation) => void;
  removeKey: (trackId: string, frame: number) => void;
  updateKey: (trackId: string, frame: number, recipe: (k: Draft<Keyframe>) => void) => void;
  removeTrack: (trackId: string) => void;
  addShot: (shot: Shot) => void;
  updateShot: (id: string, recipe: (s: Draft<Shot>) => void) => void;
  removeShot: (id: string) => void;
  moveShot: (id: string, dir: -1 | 1) => void;
  toast: (message: string, kind?: Toast['kind'], ms?: number) => void;
  dismissToast: (id: string) => void;
  markSaved: () => void;
}

const HISTORY_LIMIT = 150;

function sceneOf(p: ProjectDoc | Draft<ProjectDoc>): SceneDoc {
  return (p.scenes.find((s) => s.id === p.activeSceneId) ?? p.scenes[0]) as SceneDoc;
}

function collectDescendants(scene: SceneDoc, ids: string[]): Set<string> {
  const out = new Set(ids);
  let grew = true;
  while (grew) {
    grew = false;
    for (const o of Object.values(scene.objects)) {
      if (o.parentId && out.has(o.parentId) && !out.has(o.id)) {
        out.add(o.id);
        grew = true;
      }
    }
  }
  return out;
}

const isTouch = typeof window !== 'undefined' && ('ontouchstart' in window || navigator.maxTouchPoints > 0);

export type UiDensity = 'auto' | 'touch' | 'compact';

/** Layout preferences kept per device (not in the project): restored on the next visit. */
const UI_PREFS_KEY = 'vcs.ui';
const UI_PREF_FIELDS = ['leftPanel', 'leftOpen', 'rightOpen', 'timelineOpen', 'timelineHeight', 'storyboardOpen', 'joysticks', 'density'] as const;
type UiPrefs = Partial<Pick<EditorState['ui'], (typeof UI_PREF_FIELDS)[number]>>;

export function loadUiPrefs(): UiPrefs {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(UI_PREFS_KEY) : null;
    const v = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    const out: Record<string, unknown> = {};
    for (const k of UI_PREF_FIELDS) if (k in v) out[k] = v[k];
    return out as UiPrefs;
  } catch {
    return {};
  }
}

function saveUiPrefs(ui: EditorState['ui']) {
  try {
    const out: Record<string, unknown> = {};
    for (const k of UI_PREF_FIELDS) out[k] = ui[k];
    localStorage.setItem(UI_PREFS_KEY, JSON.stringify(out));
  } catch {
    /* private mode / quota: not kept */
  }
}

export type PipQuality = { mode: 'match' | 'performance' | 'custom'; width: number };
const PIP_PREFS_KEY = 'vcs.pipQuality';
export function loadPipQuality(): PipQuality {
  try {
    const v = JSON.parse((typeof localStorage !== 'undefined' && localStorage.getItem(PIP_PREFS_KEY)) || 'null');
    if (v && ['match', 'performance', 'custom'].includes(v.mode)) return { mode: v.mode, width: Math.min(3840, Math.max(160, Number(v.width) || 960)) };
  } catch {
    /* corrupt: default */
  }
  return { mode: 'match', width: 960 };
}

const CAM_PREFS_KEY = 'vcs.camControl';
function loadCamPrefs(): Partial<CameraControlSettings> {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(CAM_PREFS_KEY) : null;
    const v = raw ? (JSON.parse(raw) as Partial<CameraControlSettings>) : {};
    const { mode: _m, ...rest } = v;
    return rest;
  } catch {
    return {};
  }
}
function saveCamPrefs(c: CameraControlSettings) {
  try {
    const { mode: _m, ...rest } = c;
    localStorage.setItem(CAM_PREFS_KEY, JSON.stringify(rest));
  } catch {
    /* not kept */
  }
}

/** Finger-sized controls: density Touch, or Auto on a touch screen (iPad, phone, touch laptop in tablet use). */
export function touchUi(density: UiDensity): boolean {
  if (density === 'touch') return true;
  if (density === 'compact') return false;
  if (typeof window === 'undefined') return false;
  return matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
}

export const useEditor = create<EditorState>()(
  immer((set, get) => ({
    project: newProject(),
    selection: [],
    gizmoMode: 'translate',
    gizmoSpace: 'world',
    gizmoTouch: false,
    gizmoPrecision: false,
    snap: { ...DEFAULT_SNAP },
    snapHint: null,
    envImport: null,
    setEnvImport: (v) => set((st) => void (st.envImport = v)),
    viewMode: 'perspective',
    overlays: {
      grid: true,
      axes: true,
      safeFrame: false,
      actionSafe: false,
      titleSafe: false,
      thirds: true,
      goldenRatio: false,
      goldenSpiral: false,
      symmetry: false,
      crosshair: false,
      horizon: false,
      frustums: true,
      lightHelpers: true,
      cameraPath: true,
      focusPlane: false,
      focusPeaking: false,
      zebras: false,
      exposureMeter: false,
      meterMini: true,
      histogram: false,
      falseColor: false,
      clipWarning: false,
      stats: false,
      letterbox: true
    },
    multiView: false,
    pip: true,
    terrainBrush: null,
    drive: null,
    tod: { playing: false, speed: 15, target: null },
    aimPick: null,
    meter: { mode: 'evaluative', spot: null, picking: false },
    pipQuality: loadPipQuality(),
    shading: 'lit',
    nav: { ...DEFAULT_NAV },
    playback: { playing: false, frame: 0, speed: 1 },
    playbackCameraId: null,
    giStatus: { state: 'waiting', progress: 0, probes: 0, dims: null, bakeMs: 0 },
    camControl: { ...DEFAULT_CAM_CONTROL, ...loadCamPrefs() },
    focusUi: null,
    unkeyed: [],
    ui: {
      leftPanel: 'hierarchy',
      leftOpen: true,
      rightOpen: true,
      timelineOpen: true,
      timelineHeight: 210,
      storyboardOpen: false,
      dialog: 'welcome',
      joysticks: isTouch,
      sheet: null,
      density: 'auto',
      focusView: false
    },
    toasts: [],
    dirty: false,
    lastSavedAt: null,
    history: { past: [], future: [], lastKey: null, lastTime: 0 },
    revision: 0,

    scene: () => sceneOf(get().project),

    mutateScene: (recipe, opts = {}) => {
      const record = opts.record ?? true;
      const before = sceneOf(get().project);
      set((st) => {
        const scene = sceneOf(st.project) as Draft<SceneDoc>;
        recipe(scene);
        st.project.updatedAt = Date.now();
        st.dirty = true;
        if (record) {
          const now = Date.now();
          const coalesce = opts.key && st.history.lastKey === opts.key && now - st.history.lastTime < 1200;
          if (!coalesce) {
            st.history.past.push(before as Draft<SceneDoc>);
            if (st.history.past.length > HISTORY_LIMIT) st.history.past.shift();
          }
          st.history.future = [];
          st.history.lastKey = opts.key ?? null;
          st.history.lastTime = now;
        }
      });
    },

    undo: () =>
      set((st) => {
        const prev = st.history.past.pop();
        if (!prev) return;
        const idx = st.project.scenes.findIndex((s) => s.id === st.project.activeSceneId);
        st.history.future.push(st.project.scenes[idx]);
        st.project.scenes[idx] = prev;
        st.history.lastKey = null;
        st.selection = st.selection.filter((id) => prev.objects[id]);
        st.revision++;
        st.dirty = true;
      }),

    redo: () =>
      set((st) => {
        const next = st.history.future.pop();
        if (!next) return;
        const idx = st.project.scenes.findIndex((s) => s.id === st.project.activeSceneId);
        st.history.past.push(st.project.scenes[idx]);
        st.project.scenes[idx] = next;
        st.history.lastKey = null;
        st.selection = st.selection.filter((id) => next.objects[id]);
        st.revision++;
        st.dirty = true;
      }),

    addObject: (obj, opts = {}) => {
      get().mutateScene((s) => {
        const o = { ...obj, name: uniqueName(s as SceneDoc, obj.name) };
        s.objects[o.id] = o as Draft<SceneObject>;
        s.order.push(o.id);
        if (o.kind === 'camera' && !s.activeCameraId) s.activeCameraId = o.id;
      });
      if (opts.select !== false) set((st) => void (st.selection = [obj.id]));
    },

    addObjects: (objs) => {
      get().mutateScene((s) => {
        for (const obj of objs) {
          s.objects[obj.id] = obj as Draft<SceneObject>;
          s.order.push(obj.id);
          if (obj.kind === 'camera' && !s.activeCameraId) s.activeCameraId = obj.id;
        }
      });
    },

    removeObjects: (ids) => {
      const scene = get().scene();
      const all = collectDescendants(scene, ids.filter((id) => !scene.objects[id]?.locked));
      if (!all.size) return;
      get().mutateScene((s) => {
        for (const id of all) delete s.objects[id];
        s.order = s.order.filter((id) => !all.has(id));
        s.timeline.tracks = s.timeline.tracks.filter((t) => !all.has(t.targetId));
        // cuts to a deleted camera would show nothing: they go with it
        dropCutsTo(s.timeline, all);
        if (s.activeCameraId && all.has(s.activeCameraId)) {
          s.activeCameraId = Object.values(s.objects).find((o) => o.kind === 'camera')?.id ?? null;
        }
        for (const o of Object.values(s.objects)) {
          if (o.kind === 'camera' && o.data.targetId && all.has(o.data.targetId)) o.data.targetId = null;
          if (o.kind === 'character' && o.data.lookAtId && all.has(o.data.lookAtId)) o.data.lookAtId = null;
          if (o.kind === 'light' && o.data.aimTargetId && all.has(o.data.aimTargetId)) {
            // keep pointing where the deleted target was
            o.data.aimTargetId = null;
            o.data.aimFollow = false;
          }
        }
      });
      set((st) => void (st.selection = st.selection.filter((id) => !all.has(id))));
    },

    duplicateObjects: (ids) => {
      const scene = get().scene();
      const all = collectDescendants(scene, ids);
      const map = new Map<string, string>();
      for (const id of all) map.set(id, createId(scene.objects[id].kind));
      const created: string[] = [];
      get().mutateScene((s) => {
        for (const id of scene.order) {
          if (!all.has(id)) continue;
          const src = scene.objects[id];
          const copy = structuredClone(src) as SceneObject;
          copy.id = map.get(id)!;
          copy.name = uniqueName(s as SceneDoc, src.name);
          copy.locked = false;
          copy.parentId = src.parentId && map.has(src.parentId) ? map.get(src.parentId)! : src.parentId;
          if (ids.includes(id)) {
            copy.transform.position = [copy.transform.position[0] + 0.5, copy.transform.position[1], copy.transform.position[2] + 0.5];
            created.push(copy.id);
          }
          s.objects[copy.id] = copy as Draft<SceneObject>;
          s.order.push(copy.id);
        }
      });
      set((st) => void (st.selection = created));
      return created;
    },

    updateObject: (id, recipe, key) => {
      if (!get().scene().objects[id]) return;
      get().mutateScene(
        (s) => {
          const o = s.objects[id];
          if (o) recipe(o);
        },
        { key: key ?? `upd:${id}` }
      );
    },

    setTransform: (id, t, record = true) => {
      get().mutateScene(
        (s) => {
          const o = s.objects[id];
          if (o) o.transform = { position: [...t.position], rotation: [...t.rotation], scale: [...t.scale] };
        },
        { record, key: record ? undefined : `tr:${id}` }
      );
    },

    setTransforms: (entries) => {
      get().mutateScene((s) => {
        for (const [id, t] of entries) {
          const o = s.objects[id];
          if (o) o.transform = { position: [...t.position], rotation: [...t.rotation], scale: [...t.scale] };
        }
      });
    },

    groupObjects: (ids) => {
      if (!ids.length) return;
      const scene = get().scene();
      const objs = ids.map((id) => scene.objects[id]).filter(Boolean);
      const c = [0, 0, 0];
      for (const o of objs) for (let i = 0; i < 3; i++) c[i] += o.transform.position[i] / objs.length;
      const gid = createId('group');
      get().mutateScene((s) => {
        s.objects[gid] = {
          id: gid,
          name: uniqueName(s as SceneDoc, 'Group'),
          kind: 'group',
          parentId: objs[0].parentId,
          transform: { position: [c[0], 0, c[2]], rotation: [0, 0, 0], scale: [1, 1, 1] },
          visible: true,
          locked: false,
          tags: [],
          data: {}
        };
        s.order.push(gid);
        for (const o of objs) {
          const d = s.objects[o.id];
          d.parentId = gid;
          d.transform.position = [o.transform.position[0] - c[0], o.transform.position[1], o.transform.position[2] - c[2]];
        }
      });
      set((st) => void (st.selection = [gid]));
    },

    ungroup: (groupId) => {
      const scene = get().scene();
      const g = scene.objects[groupId];
      if (!g || g.kind !== 'group') return;
      get().mutateScene((s) => {
        for (const o of Object.values(s.objects)) {
          if (o.parentId === groupId) {
            o.parentId = g.parentId;
            // groups carry yaw/translation only in the common case; bake translation
            o.transform.position = [o.transform.position[0] + g.transform.position[0], o.transform.position[1] + g.transform.position[1], o.transform.position[2] + g.transform.position[2]];
          }
        }
        delete s.objects[groupId];
        s.order = s.order.filter((id) => id !== groupId);
      });
      set((st) => void (st.selection = []));
    },

    setParent: (id, parentId) => {
      const scene = get().scene();
      if (parentId && collectDescendants(scene, [id]).has(parentId)) return; // no cycles
      get().mutateScene((s) => {
        if (s.objects[id]) s.objects[id].parentId = parentId;
      });
    },

    reorder: (id, beforeId) => {
      get().mutateScene((s) => {
        s.order = s.order.filter((x) => x !== id);
        const idx = beforeId ? s.order.indexOf(beforeId) : -1;
        if (idx < 0) s.order.push(id);
        else s.order.splice(idx, 0, id);
      });
    },

    select: (ids, mode = 'set') =>
      set((st) => {
        if (mode === 'set') st.selection = [...ids];
        else if (mode === 'add') st.selection = Array.from(new Set([...st.selection, ...ids]));
        else {
          const cur = new Set(st.selection);
          for (const id of ids) {
            if (cur.has(id)) cur.delete(id);
            else cur.add(id);
          }
          st.selection = Array.from(cur);
        }
      }),

    setActiveCamera: (id) => get().mutateScene((s) => void (s.activeCameraId = id), { key: 'activeCam' }),
    setGizmoMode: (m) => set((st) => void (st.gizmoMode = m)),
    setViewMode: (v) => set((st) => void (st.viewMode = v)),
    setOverlay: (k, v) => set((st) => void (st.overlays[k] = v)),
    setMeter: (p) => set((st) => void Object.assign(st.meter, p)),
    setPipQuality: (p) => {
      set((st) => void Object.assign(st.pipQuality, p));
      try {
        localStorage.setItem(PIP_PREFS_KEY, JSON.stringify(get().pipQuality));
      } catch {
        /* not kept */
      }
    },
    setUi: (p) => {
      set((st) => void Object.assign(st.ui, p));
      if (UI_PREF_FIELDS.some((k) => k in p)) saveUiPrefs(get().ui);
    },
    setNav: (p) => set((st) => void Object.assign(st.nav, p)),
    setCamControl: (p) => {
      set((st) => {
        Object.assign(st.camControl, p);
        // leaving the preview stops it: manual / keyframe editing happen on a still frame
        if (p.mode && p.mode !== 'preview') st.playback.playing = false;
      });
      saveCamPrefs(get().camControl);
    },
    setSnap: (p) => set((st) => void Object.assign(st.snap, p)),
    setFrame: (f) =>
      set((st) => {
        const tl = sceneOf(st.project).timeline;
        st.playback.frame = Math.max(0, Math.min(tl.durationFrames, f));
      }),
    setPlaying: (p) =>
      set((st) => {
        st.playback.playing = p;
        // playing the timeline is the animation preview: the camera follows its keys
        if (p) st.camControl.mode = 'preview';
      }),
    setPlaybackSpeed: (s) => set((st) => void (st.playback.speed = s)),

    loadProject: (p) =>
      set((st) => {
        st.project = p as Draft<ProjectDoc>;
        st.selection = [];
        st.history = { past: [], future: [], lastKey: null, lastTime: 0 };
        st.playback.frame = 0;
        st.playback.playing = false;
        st.dirty = false;
        st.revision++;
      }),

    newProject: (name) => get().loadProject(newProject(name)),
    renameProject: (name) =>
      set((st) => {
        st.project.name = name;
        st.dirty = true;
      }),

    switchScene: (id) =>
      set((st) => {
        if (!st.project.scenes.some((s) => s.id === id)) return;
        st.project.activeSceneId = id;
        st.selection = [];
        st.history = { past: [], future: [], lastKey: null, lastTime: 0 };
        st.playback.frame = 0;
        st.revision++;
      }),
    addScene: (name) =>
      set((st) => {
        const sc = newScene(name ?? `Scene ${st.project.scenes.length + 1}`);
        st.project.scenes.push(sc as Draft<SceneDoc>);
        st.project.activeSceneId = sc.id;
        st.selection = [];
        st.history = { past: [], future: [], lastKey: null, lastTime: 0 };
        st.revision++;
        st.dirty = true;
      }),
    duplicateScene: (id) =>
      set((st) => {
        const src = st.project.scenes.find((s) => s.id === id);
        if (!src) return;
        const copy = structuredClone(JSON.parse(JSON.stringify(src))) as SceneDoc;
        copy.id = createId('scene');
        copy.name = `${src.name} copy`;
        st.project.scenes.push(copy as Draft<SceneDoc>);
        st.project.activeSceneId = copy.id;
        st.history = { past: [], future: [], lastKey: null, lastTime: 0 };
        st.revision++;
        st.dirty = true;
      }),
    deleteScene: (id) =>
      set((st) => {
        if (st.project.scenes.length <= 1) return;
        st.project.scenes = st.project.scenes.filter((s) => s.id !== id);
        if (st.project.activeSceneId === id) st.project.activeSceneId = st.project.scenes[0].id;
        st.selection = [];
        st.history = { past: [], future: [], lastKey: null, lastTime: 0 };
        st.revision++;
        st.dirty = true;
      }),
    renameScene: (id, name) =>
      set((st) => {
        const s = st.project.scenes.find((x) => x.id === id);
        if (s) s.name = name;
        st.dirty = true;
      }),

    addAsset: (a) =>
      set((st) => {
        st.project.assets = st.project.assets.filter((x) => x.id !== a.id);
        st.project.assets.unshift(a as Draft<AssetMeta>);
        st.dirty = true;
      }),
    updateAsset: (id, recipe) =>
      set((st) => {
        const a = st.project.assets.find((x) => x.id === id);
        if (a) recipe(a);
        st.dirty = true;
      }),
    removeAsset: (id) =>
      set((st) => {
        st.project.assets = st.project.assets.filter((x) => x.id !== id);
        st.dirty = true;
      }),

    setKey: (targetId, property, frame, value, interp) =>
      get().mutateScene((s) => {
        let track = s.timeline.tracks.find((t) => t.targetId === targetId && t.property === property);
        if (!track) {
          track = { id: createId('trk'), targetId, property, keys: [], muted: false } as Draft<Track>;
          s.timeline.tracks.push(track);
        }
        const existing = track.keys.find((k) => k.frame === frame);
        if (existing) existing.value = [...value];
        else {
          const it = interp ?? get().camControl.defaultInterp;
          track.keys.push({ frame, value: [...value], interp: it, ...(it === 'bezier' ? { ease: [0.42, 0, 0.58, 1] as [number, number, number, number] } : {}) });
          track.keys.sort((a, b) => a.frame - b.frame);
        }
      }),
    removeKey: (trackId, frame) =>
      get().mutateScene((s) => {
        const t = s.timeline.tracks.find((x) => x.id === trackId);
        if (!t) return;
        t.keys = t.keys.filter((k) => k.frame !== frame);
        if (!t.keys.length) s.timeline.tracks = s.timeline.tracks.filter((x) => x.id !== trackId);
      }),
    updateKey: (trackId, frame, recipe) =>
      get().mutateScene((s) => {
        const t = s.timeline.tracks.find((x) => x.id === trackId);
        const k = t?.keys.find((x) => x.frame === frame);
        if (k && t) {
          recipe(k);
          t.keys.sort((a, b) => a.frame - b.frame);
        }
      }),
    removeTrack: (trackId) => get().mutateScene((s) => void (s.timeline.tracks = s.timeline.tracks.filter((x) => x.id !== trackId))),

    addShot: (shot) => get().mutateScene((s) => void s.shots.push(shot as Draft<Shot>)),
    updateShot: (id, recipe) =>
      get().mutateScene(
        (s) => {
          const sh = s.shots.find((x) => x.id === id);
          if (sh) recipe(sh);
        },
        { key: `shot:${id}` }
      ),
    removeShot: (id) => get().mutateScene((s) => void (s.shots = s.shots.filter((x) => x.id !== id))),
    moveShot: (id, dir) =>
      get().mutateScene((s) => {
        const i = s.shots.findIndex((x) => x.id === id);
        const j = i + dir;
        if (i < 0 || j < 0 || j >= s.shots.length) return;
        const [it] = s.shots.splice(i, 1);
        s.shots.splice(j, 0, it);
      }),

    toast: (message, kind = 'info', ms) => {
      const id = createId('toast');
      set((st) => void st.toasts.push({ id, kind, message }));
      setTimeout(() => get().dismissToast(id), ms ?? (kind === 'error' ? 7000 : 3500));
    },
    dismissToast: (id) => set((st) => void (st.toasts = st.toasts.filter((t) => t.id !== id))),
    markSaved: () =>
      set((st) => {
        st.dirty = false;
        st.lastSavedAt = Date.now();
      })
  }))
);

/** Hook selecting the active scene document. */
export function useScene(): SceneDoc {
  return useEditor((s) => sceneOf(s.project));
}

export function useSelectedObject(): SceneObject | null {
  return useEditor((s) => {
    const id = s.selection[0];
    return id ? sceneOf(s.project).objects[id] ?? null : null;
  });
}

export function getScene(): SceneDoc {
  return sceneOf(useEditor.getState().project);
}
