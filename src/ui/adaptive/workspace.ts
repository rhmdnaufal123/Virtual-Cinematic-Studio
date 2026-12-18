import { create } from 'zustand';
import type { Platform } from './layoutMode';

/**
 * Workspace state of the tablet and phone presentations: which panels are open, where and how
 * big, sheet heights, joystick layout. Kept per platform on this device (localStorage) and
 * restored on the next visit; it is UI state only — nothing here touches the scene or the project,
 * and changing it records no undo step. (The desktop workstation keeps its own panel prefs in
 * the editor store's `ui`, as before.)
 */

/** Panels reachable on every platform (the content is the same component; the container differs). */
export type WsPanel =
  | 'scene'
  | 'inspector'
  | 'assets'
  | 'online'
  | 'characters'
  | 'props'
  | 'environment'
  | 'lighting'
  | 'camera'
  | 'animation'
  | 'materials'
  | 'effects'
  | 'shots'
  | 'settings';

export type SheetSnap = 'peek' | 'half' | 'full';
export type SplitPreset = 'viewport' | 'inspector' | 'scene' | 'timeline' | 'custom';
export type InspectorPresentation = 'side' | 'floating' | 'sheet';
export type PhoneTab = 'scene' | 'assets' | 'camera' | 'lighting' | 'animation' | 'more';

export interface StickLayout {
  /** stick centres as fractions of the viewport (null = default corner) */
  left: { fx: number; fy: number } | null;
  right: { fx: number; fy: number } | null;
  /** one-handed: both sticks stacked on one side, buttons beside them */
  oneHanded: boolean;
  hand: 'left' | 'right';
  /** 0.75 – 1.25 */
  scale: number;
}

export interface TabletWorkspace {
  split: SplitPreset;
  /** left dock (library / scene) */
  left: WsPanel | null;
  /** inspector open (landscape); shown docked, floating or as a sheet per `inspectorAs` */
  right: boolean;
  /** timeline docked under the viewport */
  bottom: boolean;
  leftW: number;
  rightW: number;
  timelineH: number;
  inspectorAs: InspectorPresentation;
  floating: { x: number; y: number; w: number; h: number };
  /** portrait (and inspector-as-sheet): the panel shown in the bottom sheet */
  sheet: WsPanel | 'timeline' | null;
  sheetSnap: SheetSnap;
  /** floating camera strip shown (collapsed to a button otherwise) */
  camBar: boolean;
  /** the custom split the user built (restored when "Custom" is chosen) */
  custom: { left: WsPanel | null; right: boolean; bottom: boolean };
  sticks: StickLayout;
}

export interface PhoneWorkspace {
  tab: PhoneTab | null;
  snap: SheetSnap;
  /** Scene tab: list of objects or the selection's inspector */
  sceneView: 'objects' | 'inspector';
  /** Assets tab category */
  assetCat: string;
  /** More tab: the panel opened from it */
  morePanel: WsPanel | null;
  /** floating camera strip shown (collapsed to a button otherwise) */
  camBar: boolean;
  sticks: StickLayout;
  /** landscape: height of the Animation dock under the viewport (px, 0 = automatic) */
  animH: number;
  /** Animation tab: timeline & keys or the camera-move generator */
  animView: 'timeline' | 'moves';
}

export const DEFAULT_STICKS: StickLayout = { left: null, right: null, oneHanded: false, hand: 'right', scale: 1 };

export const DEFAULT_TABLET: TabletWorkspace = {
  split: 'inspector',
  left: null,
  right: true,
  bottom: false,
  leftW: 300,
  rightW: 320,
  timelineH: 200,
  inspectorAs: 'side',
  floating: { x: 0.62, y: 0.12, w: 340, h: 520 },
  sheet: null,
  sheetSnap: 'half',
  camBar: true,
  custom: { left: 'scene', right: true, bottom: true },
  sticks: DEFAULT_STICKS
};

export const DEFAULT_PHONE: PhoneWorkspace = { tab: null, snap: 'half', sceneView: 'objects', assetCat: 'characters', morePanel: null, camBar: true, sticks: { ...DEFAULT_STICKS, scale: 0.9 }, animH: 0, animView: 'timeline' };

const KEY = (p: 'tablet' | 'phone') => `vcs.ws.${p}`;
const LAST_KEY = 'vcs.ws.last';

function load<T extends object>(key: string, def: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return structuredClone(def);
    const v = JSON.parse(raw) as Partial<T>;
    // shallow-merge over the defaults so a field added later gets its default
    const out = { ...structuredClone(def), ...v } as T;
    for (const k of Object.keys(def) as Array<keyof T>) {
      const d = def[k];
      if (d && typeof d === 'object' && !Array.isArray(d) && out[k] && typeof out[k] === 'object') out[k] = { ...(d as object), ...(out[k] as object) } as T[keyof T];
    }
    return out;
  } catch {
    return structuredClone(def);
  }
}

function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode / quota: the layout just isn't remembered */
  }
}

export interface WorkspaceState {
  tablet: TabletWorkspace;
  phone: PhoneWorkspace;
  /** last platform the workspace was used on (restored first on reopen) */
  last: Platform | null;
  /** sticks / floating controls are being arranged (drag moves them instead of driving the camera); not saved */
  arranging: boolean;
  setArranging: (v: boolean) => void;
  setTablet: (p: Partial<TabletWorkspace>) => void;
  setPhone: (p: Partial<PhoneWorkspace>) => void;
  setSticks: (platform: 'tablet' | 'phone', p: Partial<StickLayout>) => void;
  markPlatform: (p: Platform) => void;
  resetWorkspace: (p: 'tablet' | 'phone') => void;
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  tablet: typeof localStorage !== 'undefined' ? load(KEY('tablet'), DEFAULT_TABLET) : structuredClone(DEFAULT_TABLET),
  phone: typeof localStorage !== 'undefined' ? load(KEY('phone'), DEFAULT_PHONE) : structuredClone(DEFAULT_PHONE),
  last: (typeof localStorage !== 'undefined' ? (localStorage.getItem(LAST_KEY) as Platform | null) : null) ?? null,
  arranging: false,
  setArranging: (v) => set({ arranging: v }),
  setTablet: (p) => {
    set((s) => ({ tablet: { ...s.tablet, ...p } }));
    save(KEY('tablet'), get().tablet);
  },
  setPhone: (p) => {
    set((s) => ({ phone: { ...s.phone, ...p } }));
    save(KEY('phone'), get().phone);
  },
  setSticks: (platform, p) => {
    if (platform === 'tablet') get().setTablet({ sticks: { ...get().tablet.sticks, ...p } });
    else get().setPhone({ sticks: { ...get().phone.sticks, ...p } });
  },
  markPlatform: (p) => {
    if (get().last === p) return;
    set({ last: p });
    try {
      localStorage.setItem(LAST_KEY, p);
    } catch {
      /* not kept */
    }
  },
  resetWorkspace: (p) => {
    if (p === 'tablet') get().setTablet(structuredClone(DEFAULT_TABLET));
    else get().setPhone(structuredClone(DEFAULT_PHONE));
  }
}));

/** What each split preset opens (the custom one restores what the user arranged). */
export function applySplit(ws: TabletWorkspace, split: SplitPreset): Partial<TabletWorkspace> {
  switch (split) {
    case 'viewport':
      return { split, left: null, right: false, bottom: false };
    case 'inspector':
      return { split, left: null, right: true, bottom: false };
    case 'scene':
      return { split, left: 'scene', right: false, bottom: false };
    case 'timeline':
      return { split, left: null, right: false, bottom: true };
    case 'custom':
      return { split, ...ws.custom };
  }
}

/** After a manual panel change: the arrangement becomes the custom split unless it equals a preset. */
export function splitFor(left: WsPanel | null, right: boolean, bottom: boolean): SplitPreset {
  if (!left && !right && !bottom) return 'viewport';
  if (!left && right && !bottom) return 'inspector';
  if (left === 'scene' && !right && !bottom) return 'scene';
  if (!left && !right && bottom) return 'timeline';
  return 'custom';
}
