import { useSyncExternalStore } from 'react';

/**
 * Adaptive layout: which of the three presentations (desktop workstation, tablet studio, phone
 * studio) and which orientation the interface uses, from what the device actually is — the size
 * of the visible viewport, its orientation, the primary pointer (fine mouse / trackpad or coarse
 * finger), hover capability and touch points — not from the user agent. One application core;
 * only the presentation and the interaction differ per mode.
 */
export type Platform = 'desktop' | 'tablet' | 'phone';
export type Orientation = 'landscape' | 'portrait';
export type LayoutMode = 'desktop' | 'tablet-landscape' | 'tablet-portrait' | 'phone-landscape' | 'phone-portrait';
/** User choice in Settings: follow the device, or force one presentation (e.g. a touch laptop). */
export type LayoutOverride = 'auto' | Platform;

export interface LayoutMetrics {
  width: number;
  height: number;
  /** primary pointer is coarse (finger) */
  coarse: boolean;
  /** primary pointer can hover (mouse / trackpad) */
  hover: boolean;
  touchPoints: number;
  dpr: number;
}

export interface LayoutInfo {
  platform: Platform;
  orientation: Orientation;
  mode: LayoutMode;
  width: number;
  height: number;
  /** touch-first interaction (finger-sized targets, gestures, sheets) */
  touch: boolean;
}

/** Shortest side below this is a phone (iPhone landscape is ≤ 440, iPad mini portrait 744). */
export const PHONE_MAX_SHORT_SIDE = 540;
/** A window narrower than this is a phone whatever the device (very narrow split view). */
export const PHONE_MAX_WIDTH = 600;
/** Touch screens up to this long side are tablets (iPad Pro 13" landscape is 1376). */
export const TABLET_MAX_LONG_SIDE = 1400;
/** Mouse-driven windows narrower than this use the tablet presentation (overlay panels). */
export const DESKTOP_MIN_WIDTH = 900;

export function classifyLayout(m: LayoutMetrics, override: LayoutOverride = 'auto'): LayoutInfo {
  const w = Math.max(1, Math.round(m.width));
  const h = Math.max(1, Math.round(m.height));
  const short = Math.min(w, h);
  const long = Math.max(w, h);
  const orientation: Orientation = w >= h ? 'landscape' : 'portrait';
  const touchFirst = m.coarse || (m.touchPoints > 0 && !m.hover);
  let platform: Platform;
  if (override !== 'auto') platform = override;
  else if (short < PHONE_MAX_SHORT_SIDE || w < PHONE_MAX_WIDTH) platform = 'phone';
  else if (touchFirst && long <= TABLET_MAX_LONG_SIDE) platform = 'tablet';
  else if (w < DESKTOP_MIN_WIDTH) platform = 'tablet';
  else platform = 'desktop';
  const mode: LayoutMode = platform === 'desktop' ? 'desktop' : `${platform}-${orientation}`;
  return { platform, orientation, mode, width: w, height: h, touch: platform !== 'desktop' || touchFirst };
}

// ───────────── live metrics (one listener set for the whole app) ─────────────

const OVERRIDE_KEY = 'vcs.layoutOverride';

export function loadLayoutOverride(): LayoutOverride {
  try {
    const v = localStorage.getItem(OVERRIDE_KEY);
    return v === 'desktop' || v === 'tablet' || v === 'phone' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

let override: LayoutOverride = typeof window !== 'undefined' ? loadLayoutOverride() : 'auto';
let current: LayoutInfo | null = null;
const listeners = new Set<() => void>();

function readMetrics(): LayoutMetrics {
  const vv = window.visualViewport;
  const mq = (q: string) => (window.matchMedia ? window.matchMedia(q).matches : false);
  return {
    // the layout viewport width; the visible height (excludes the on-screen keyboard / browser bars)
    width: window.innerWidth,
    height: Math.round(vv && vv.height > 0 && vv.scale <= 1.01 ? Math.max(vv.height, window.innerHeight * 0.55) : window.innerHeight),
    coarse: mq('(pointer: coarse)'),
    hover: mq('(hover: hover)'),
    touchPoints: navigator.maxTouchPoints || 0,
    dpr: window.devicePixelRatio || 1
  };
}

function recompute(): boolean {
  const m = readMetrics();
  // the keyboard opening on a phone must not flip the layout: keep the height of the larger
  // viewport while an input has focus
  const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
  if (typing && current && m.width === current.width) m.height = Math.max(m.height, current.height);
  const next = classifyLayout(m, override);
  const root = document.documentElement;
  root.style.setProperty('--app-vh', `${m.height}px`);
  if (current && next.mode === current.mode && next.width === current.width && next.height === current.height) return false;
  current = next;
  root.dataset.platform = next.platform;
  root.dataset.layoutMode = next.mode;
  return true;
}

let raf = 0;
function schedule() {
  if (raf) return;
  raf = requestAnimationFrame(() => {
    raf = 0;
    if (recompute()) for (const l of listeners) l();
  });
}

let installed = false;
function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);
  window.visualViewport?.addEventListener('resize', schedule);
  for (const q of ['(pointer: coarse)', '(hover: hover)']) window.matchMedia?.(q).addEventListener?.('change', schedule);
  recompute();
}

function subscribe(l: () => void) {
  install();
  listeners.add(l);
  return () => listeners.delete(l);
}

export function layoutInfo(): LayoutInfo {
  install();
  if (!current) recompute();
  return current!;
}

export function setLayoutOverride(v: LayoutOverride) {
  override = v;
  try {
    if (v === 'auto') localStorage.removeItem(OVERRIDE_KEY);
    else localStorage.setItem(OVERRIDE_KEY, v);
  } catch {
    /* not kept */
  }
  current = null;
  recompute();
  for (const l of listeners) l();
}

export function layoutOverride(): LayoutOverride {
  return override;
}

/**
 * The current layout; components re-render only when the mode or the window size changes (one
 * rAF-coalesced listener set, no per-frame work).
 */
export function useLayoutInfo(): LayoutInfo {
  return useSyncExternalStore(subscribe, layoutInfo, layoutInfo);
}

/** Re-renders only when the mode changes (not on every resize). */
export function useLayoutMode(): LayoutMode {
  return useSyncExternalStore(subscribe, () => layoutInfo().mode, () => layoutInfo().mode);
}
