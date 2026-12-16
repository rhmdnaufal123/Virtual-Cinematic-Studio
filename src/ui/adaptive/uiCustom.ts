import { create } from 'zustand';
import { layoutOverride, setLayoutOverride, type LayoutOverride } from './layoutMode';
import type { UiDensity } from '@/app/store';

/**
 * Interface customisation: colour theme and accent, panel scale, the desktop arrangement (which
 * side the library and the inspector dock on, their widths) and which bars / Camera Controls
 * groups are shown, plus named presets of all of it (with the presentation and density). UI only,
 * kept per device in localStorage: nothing here touches the scene or the project, and no change
 * records an undo step.
 */

export type ThemeId = 'studio' | 'midnight' | 'slate';
/** Camera Controls groups that can be hidden. */
export type CameraBarGroup = 'camera' | 'modes' | 'focus' | 'keys' | 'reset' | 'settings' | 'status';

export interface UiCustom {
  theme: ThemeId;
  /** accent colour, #rrggbb */
  accent: string;
  /** panel scale (top bar, camera bar, docked panels, timeline): 0.85 – 1.3 */
  scale: number;
  /** desktop: library on the right, inspector on the left */
  mirror: boolean;
  /** desktop docked widths in px (null = the default for the density) */
  leftW: number | null;
  rightW: number | null;
  cameraBar: boolean;
  viewportToolbar: boolean;
  /** Camera Controls groups hidden */
  hiddenGroups: CameraBarGroup[];
}

export interface UiPreset {
  id: string;
  name: string;
  custom: UiCustom;
  presentation: LayoutOverride;
  density: UiDensity;
}

export const DEFAULT_UI_CUSTOM: UiCustom = { theme: 'studio', accent: '#f5a524', scale: 1, mirror: false, leftW: null, rightW: null, cameraBar: true, viewportToolbar: true, hiddenGroups: [] };

export const THEMES: Record<ThemeId, { label: string; ink: Record<string, string> | null }> = {
  // the built-in palette (index.css)
  studio: { label: 'Studio (default)', ink: null },
  midnight: {
    label: 'Midnight (true black, OLED)',
    ink: { '950': '#000000', '900': '#050607', '850': '#090b0e', '800': '#0e1115', '750': '#13171c', '700': '#1a1f26', '600': '#252c35', '500': '#333c48', '400': '#56616f', '300': '#8a95a5', '200': '#bac3d0', '100': '#e8ecf2' }
  },
  slate: {
    label: 'Slate (softer grey)',
    ink: { '950': '#1b1f26', '900': '#21262f', '850': '#272d37', '800': '#2d343f', '750': '#343c48', '700': '#3c4551', '600': '#495361', '500': '#5a6575', '400': '#7a8595', '300': '#a3adbb', '200': '#cbd2dc', '100': '#eef1f5' }
  }
};

export const ACCENTS: Array<{ label: string; hex: string }> = [
  { label: 'Amber', hex: '#f5a524' },
  { label: 'Blue', hex: '#3b9eff' },
  { label: 'Green', hex: '#34d399' },
  { label: 'Red', hex: '#f2555a' },
  { label: 'Violet', hex: '#a78bfa' },
  { label: 'Pink', hex: '#f472b6' },
  { label: 'Cyan', hex: '#22d3ee' }
];

export const CAMERA_BAR_GROUPS: Array<{ id: CameraBarGroup; label: string }> = [
  { id: 'camera', label: 'Camera select' },
  { id: 'modes', label: 'Control modes (Manual / Preview / Keyframe Edit)' },
  { id: 'focus', label: 'Focus (AF / MF)' },
  { id: 'keys', label: 'Keyframe buttons' },
  { id: 'reset', label: 'Reset' },
  { id: 'settings', label: 'Settings' },
  { id: 'status', label: 'Status chips' }
];

export const SCALE_MIN = 0.85;
export const SCALE_MAX = 1.3;

const KEY = 'vcs.uiCustom';
const PRESETS_KEY = 'vcs.uiPresets';

const isHex = (v: unknown): v is string => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const clampW = (v: unknown, lo: number, hi: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(Math.max(lo, Math.min(hi, v))) : null);

/** Accepts anything (a stored value, an imported file) and returns a valid customisation. */
export function sanitizeUiCustom(v: unknown): UiCustom {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<Record<keyof UiCustom, unknown>>;
  const groups = new Set(CAMERA_BAR_GROUPS.map((g) => g.id));
  return {
    theme: o.theme === 'midnight' || o.theme === 'slate' || o.theme === 'studio' ? o.theme : DEFAULT_UI_CUSTOM.theme,
    accent: isHex(o.accent) ? o.accent.toLowerCase() : DEFAULT_UI_CUSTOM.accent,
    scale: typeof o.scale === 'number' && Number.isFinite(o.scale) ? Math.round(Math.max(SCALE_MIN, Math.min(SCALE_MAX, o.scale)) * 100) / 100 : 1,
    mirror: o.mirror === true,
    leftW: clampW(o.leftW, 220, 560),
    rightW: clampW(o.rightW, 240, 600),
    cameraBar: o.cameraBar !== false,
    viewportToolbar: o.viewportToolbar !== false,
    hiddenGroups: Array.isArray(o.hiddenGroups) ? [...new Set(o.hiddenGroups.filter((g): g is CameraBarGroup => groups.has(g as CameraBarGroup)))] : []
  };
}

function sanitizePreset(v: unknown): UiPreset | null {
  const o = (v && typeof v === 'object' ? v : null) as Partial<Record<keyof UiPreset, unknown>> | null;
  if (!o || typeof o.name !== 'string' || !o.name.trim()) return null;
  const pres = o.presentation === 'desktop' || o.presentation === 'tablet' || o.presentation === 'phone' ? o.presentation : 'auto';
  const density = o.density === 'touch' || o.density === 'compact' ? o.density : 'auto';
  return { id: typeof o.id === 'string' && o.id ? o.id : `uip_${Math.random().toString(36).slice(2, 10)}`, name: o.name.trim().slice(0, 40), custom: sanitizeUiCustom(o.custom), presentation: pres, density };
}

function load<T>(key: string, parse: (v: unknown) => T, def: T): T {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    return raw ? parse(JSON.parse(raw)) : def;
  } catch {
    return def;
  }
}

function save(key: string, v: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    /* private mode / quota: not remembered */
  }
}

/** #rrggbb darkened by a fraction (for the accent's pressed / hover shade). */
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (x: number) => Math.round(Math.max(0, Math.min(255, x * (1 - f))))
    .toString(16)
    .padStart(2, '0');
  return `#${c((n >> 16) & 255)}${c((n >> 8) & 255)}${c(n & 255)}`;
}

/** Writes the theme, accent and scale to the document (CSS variables the Tailwind colours use). */
export function applyUiCustom(c: UiCustom, root: HTMLElement | null = typeof document !== 'undefined' ? document.documentElement : null) {
  if (!root) return;
  const ink = THEMES[c.theme].ink;
  for (const k of ['950', '900', '850', '800', '750', '700', '600', '500', '400', '300', '200', '100']) {
    if (ink) root.style.setProperty(`--color-ink-${k}`, ink[k]);
    else root.style.removeProperty(`--color-ink-${k}`);
  }
  if (c.accent === DEFAULT_UI_CUSTOM.accent) {
    root.style.removeProperty('--color-accent');
    root.style.removeProperty('--color-accent-600');
  } else {
    root.style.setProperty('--color-accent', c.accent);
    root.style.setProperty('--color-accent-600', shade(c.accent, 0.12));
  }
  root.style.setProperty('--ui-scale', String(c.scale));
  root.dataset.theme = c.theme;
}

export interface UiCustomState {
  custom: UiCustom;
  presets: UiPreset[];
  set: (p: Partial<UiCustom>) => void;
  toggleGroup: (g: CameraBarGroup, shown: boolean) => void;
  reset: () => void;
  savePreset: (name: string) => UiPreset | null;
  applyPreset: (id: string) => void;
  deletePreset: (id: string) => void;
  /** JSON of the current customisation (with presentation and density) and the presets */
  exportJson: () => string;
  /** Loads an exported file; returns what it did or throws a readable error. */
  importJson: (text: string) => { presets: number };
}

/** Density lives in the editor store (it already drives touch sizing); passed in to avoid a cycle. */
let densityIO: { get: () => UiDensity; set: (d: UiDensity) => void } = { get: () => 'auto', set: () => {} };
export function bindDensity(io: typeof densityIO) {
  densityIO = io;
}

export const useUiCustom = create<UiCustomState>((set, get) => {
  const commit = (custom: UiCustom) => {
    set({ custom });
    save(KEY, custom);
    applyUiCustom(custom);
  };
  const commitPresets = (presets: UiPreset[]) => {
    set({ presets });
    save(PRESETS_KEY, presets);
  };
  return {
    custom: load(KEY, sanitizeUiCustom, structuredClone(DEFAULT_UI_CUSTOM)),
    presets: load(PRESETS_KEY, (v) => (Array.isArray(v) ? v.map(sanitizePreset).filter((p): p is UiPreset => !!p) : []), [] as UiPreset[]),
    set: (p) => commit(sanitizeUiCustom({ ...get().custom, ...p })),
    toggleGroup: (g, shown) => {
      const h = new Set(get().custom.hiddenGroups);
      if (shown) h.delete(g);
      else h.add(g);
      commit(sanitizeUiCustom({ ...get().custom, hiddenGroups: [...h] }));
    },
    reset: () => commit(structuredClone(DEFAULT_UI_CUSTOM)),
    savePreset: (name) => {
      const n = name.trim();
      if (!n) return null;
      const existing = get().presets.find((p) => p.name.toLowerCase() === n.toLowerCase());
      const preset: UiPreset = { id: existing?.id ?? `uip_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: n.slice(0, 40), custom: structuredClone(get().custom), presentation: layoutOverride(), density: densityIO.get() };
      commitPresets(existing ? get().presets.map((p) => (p.id === existing.id ? preset : p)) : [...get().presets, preset]);
      return preset;
    },
    applyPreset: (id) => {
      const p = get().presets.find((x) => x.id === id);
      if (!p) return;
      commit(sanitizeUiCustom(p.custom));
      densityIO.set(p.density);
      if (layoutOverride() !== p.presentation) setLayoutOverride(p.presentation);
    },
    deletePreset: (id) => commitPresets(get().presets.filter((p) => p.id !== id)),
    exportJson: () => JSON.stringify({ kind: 'vcs-ui', version: 1, custom: get().custom, presentation: layoutOverride(), density: densityIO.get(), presets: get().presets }, null, 2),
    importJson: (text) => {
      let v: unknown;
      try {
        v = JSON.parse(text);
      } catch {
        throw new Error('Not a JSON file');
      }
      const o = v as { kind?: unknown; custom?: unknown; presentation?: unknown; density?: unknown; presets?: unknown };
      if (!o || o.kind !== 'vcs-ui') throw new Error('Not a Virtual Cinematic Studio UI file');
      commit(sanitizeUiCustom(o.custom));
      const cur = sanitizePreset({ name: 'x', presentation: o.presentation, density: o.density });
      if (cur) {
        densityIO.set(cur.density);
        if (layoutOverride() !== cur.presentation) setLayoutOverride(cur.presentation);
      }
      const incoming = Array.isArray(o.presets) ? o.presets.map(sanitizePreset).filter((p): p is UiPreset => !!p) : [];
      const byName = new Map(get().presets.map((p) => [p.name.toLowerCase(), p]));
      for (const p of incoming) byName.set(p.name.toLowerCase(), { ...p, id: byName.get(p.name.toLowerCase())?.id ?? p.id });
      commitPresets([...byName.values()]);
      return { presets: incoming.length };
    }
  };
});

/** The presentations in switcher order. */
export const PRESENTATIONS: Array<{ value: LayoutOverride; label: string; hint: string }> = [
  { value: 'auto', label: 'Auto', hint: 'Follow the screen size, orientation and pointer' },
  { value: 'desktop', label: 'Desktop', hint: 'Menus, docked library and inspector, timeline dock (best from ~900 px wide)' },
  { value: 'tablet', label: 'Tablet', hint: 'Touch studio: tool rail, docks and sheets' },
  { value: 'phone', label: 'Phone', hint: 'Bottom tabs and sheets, one-hand reach' }
];

/** Next presentation (keyboard shortcut): Auto → Desktop → Tablet → Phone → Auto. */
export function cyclePresentation(): LayoutOverride {
  const order = PRESENTATIONS.map((p) => p.value);
  const next = order[(order.indexOf(layoutOverride()) + 1) % order.length];
  setLayoutOverride(next);
  return next;
}
