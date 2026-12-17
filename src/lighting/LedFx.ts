/**
 * LED / RGB light effects: colour and level of a light (or of one pixel of an addressable strip)
 * at a moment in time. Pure functions, so the same effect drives the viewport, the light
 * components, the emissive strip pixels and the final render identically.
 *
 * Colours are sRGB triples 0..1. `u` is the position along a strip (0..1; 0.5 for a single
 * emitter). `music` is the soundtrack level 0..1 at that moment (see AudioManager.musicLevel).
 */
import type { LedFx, LedFxMode } from '@/project/types';

export type { LedFx, LedFxMode };

export interface LedFxModeInfo {
  id: LedFxMode;
  label: string;
  /** Changes colour, so it needs an RGB fixture. */
  colour: boolean;
  help: string;
  maxSpeed: number;
}

export const LED_FX_MODES: LedFxModeInfo[] = [
  { id: 'static', label: 'Static', colour: false, help: 'Constant colour and level.', maxSpeed: 0 },
  { id: 'breathing', label: 'Breathing', colour: false, help: 'Slow, smooth fade down and up.', maxSpeed: 2 },
  { id: 'pulse', label: 'Pulse', colour: false, help: 'Sharp rise, then decays each cycle (heartbeat style).', maxSpeed: 6 },
  { id: 'rainbow', label: 'Rainbow', colour: true, help: 'Hue rotates through the spectrum; on an addressable strip it chases along the pixels.', maxSpeed: 4 },
  { id: 'cycle', label: 'Color cycle', colour: true, help: 'Crossfades through the palette colours.', maxSpeed: 4 },
  { id: 'flash', label: 'Flash', colour: true, help: 'Hard cuts between the palette colours.', maxSpeed: 10 },
  { id: 'strobe', label: 'Strobe', colour: false, help: 'Short on-flashes with dark gaps. Fast strobing can affect photosensitive viewers.', maxSpeed: 20 },
  { id: 'gradient', label: 'Gradient', colour: true, help: 'Palette spread along an addressable strip; speed scrolls it (0 = still).', maxSpeed: 4 },
  { id: 'music', label: 'Music reactive', colour: false, help: 'Level follows the music on the timeline audio track (needs a music clip).', maxSpeed: 0 }
];

export const DEFAULT_PALETTE = ['#ff2d6f', '#ffb800', '#00d4ff', '#7c4dff'];

export function defaultFx(mode: LedFxMode = 'static'): LedFx {
  return { mode, speed: mode === 'strobe' ? 8 : mode === 'flash' ? 2 : mode === 'pulse' ? 1.2 : 0.25, depth: mode === 'strobe' ? 1 : 0.85, palette: [...DEFAULT_PALETTE], spread: 1 };
}

export function fxInfo(mode: LedFxMode): LedFxModeInfo {
  return LED_FX_MODES.find((m) => m.id === mode) ?? LED_FX_MODES[0];
}

/** True when the effect changes over time (the light needs updating every frame). */
export function fxAnimated(fx: LedFx | null | undefined): boolean {
  if (!fx || fx.mode === 'static') return false;
  if (fx.mode === 'gradient') return fx.speed !== 0;
  return true;
}

/** True when pixels along a strip can differ (needs per-pixel colours). */
export function fxSpatial(fx: LedFx | null | undefined): boolean {
  return !!fx && (fx.mode === 'rainbow' || fx.mode === 'gradient');
}

export type Rgb = [number, number, number];

export interface FxSample {
  rgb: Rgb;
  /** Level multiplier 0..1 applied to the light's output. */
  level: number;
}

const frac = (v: number) => v - Math.floor(v);
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export function hexToRgb(hex: string): Rgb {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(v, 16);
  if (!Number.isFinite(n)) return [1, 1, 1];
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

export function rgbToHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(clamp01(v) * 255).toString(16).padStart(2, '0')).join('')}`;
}

/** Hue 0..360, saturation and value 0..1 → sRGB. */
export function hsvToRgb(h: number, s: number, v: number): Rgb {
  const hh = frac(h / 360) * 6;
  const i = Math.floor(hh);
  const f = hh - i;
  const p = v * (1 - s);
  const q = v * (1 - s * f);
  const t = v * (1 - s * (1 - f));
  switch (i % 6) {
    case 0: return [v, t, p];
    case 1: return [q, v, p];
    case 2: return [p, v, t];
    case 3: return [p, q, v];
    case 4: return [t, p, v];
    default: return [v, p, q];
  }
}

/** sRGB → hue 0..360, saturation and value 0..1. */
export function rgbToHsv([r, g, b]: Rgb): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  let h = 0;
  if (d > 1e-6) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return [h, max > 0 ? d / max : 0, max];
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

function palette(fx: LedFx): Rgb[] {
  const p = fx.palette.length ? fx.palette : DEFAULT_PALETTE;
  return p.map(hexToRgb);
}

/** Palette colour at a continuous position (wraps), smooth blend between entries. */
function paletteAt(cols: Rgb[], pos: number, hold = 0): Rgb {
  const n = cols.length;
  if (n === 1) return cols[0];
  const x = frac(pos / n) * n;
  const i = Math.floor(x);
  let t = x - i;
  // hold each colour for part of the step, then crossfade
  t = hold > 0 ? clamp01((t - hold) / (1 - hold)) : t;
  t = t * t * (3 - 2 * t);
  return mix(cols[i % n], cols[(i + 1) % n], t);
}

/**
 * Colour and level of the effect at time `t` (seconds) and strip position `u`.
 * `base` is the light's own colour (Kelvin or RGB).
 */
export function sampleFx(fx: LedFx | null | undefined, base: Rgb, t: number, u = 0.5, music = 0): FxSample {
  if (!fx || fx.mode === 'static') return { rgb: base, level: 1 };
  const f = Math.max(0, fx.speed);
  const depth = clamp01(fx.depth);
  // phase: offset in cycles, so the same effect on several fixtures can run as a chase
  const ph = t * f + (fx.phase ?? 0);
  switch (fx.mode) {
    case 'breathing': {
      const s = Math.sin(Math.PI * frac(ph));
      return { rgb: base, level: 1 - depth + depth * s * s };
    }
    case 'pulse': {
      const p = frac(ph);
      const env = p < 0.06 ? p / 0.06 : Math.exp(-(p - 0.06) * 7);
      return { rgb: base, level: 1 - depth + depth * env };
    }
    case 'rainbow':
      return { rgb: hsvToRgb((ph - u * fx.spread) * 360, 1, 1), level: 1 };
    case 'cycle':
      return { rgb: paletteAt(palette(fx), ph, 0.4), level: 1 };
    case 'flash': {
      const cols = palette(fx);
      return { rgb: cols[Math.floor(ph) % cols.length], level: 1 };
    }
    case 'strobe':
      return { rgb: base, level: frac(ph) < 0.18 ? 1 : 1 - depth };
    case 'gradient':
      return { rgb: paletteAt(palette(fx), u * fx.spread * palette(fx).length - ph), level: 1 };
    case 'music':
      return { rgb: base, level: 1 - depth + depth * clamp01(music) };
    default:
      return { rgb: base, level: 1 };
  }
}

/** sRGB → linear (for emissive vertex colours, which the shader reads as linear). */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}
