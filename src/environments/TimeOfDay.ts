import type { EnvironmentSettings, ViewExposure } from '@/project/types';
import { defaultEnvironment } from '@/project/defaults';
import { getEnvironment } from './EnvironmentLibrary';

/**
 * 24-hour clock helpers for the sky: phases of the day, clock formatting, wrap-around
 * interpolation, and the one-click environment presets (Realistic / Cinematic / Studio / Reset).
 */

export type DayPhase = 'night' | 'dawn' | 'morning' | 'midday' | 'afternoon' | 'golden' | 'evening-night';

export interface PhaseInfo {
  id: DayPhase;
  label: string;
  /** Start hour (inclusive) and end hour (exclusive). */
  from: number;
  to: number;
  color: string;
}

export const DAY_PHASES: PhaseInfo[] = [
  { id: 'night', label: 'Night', from: 0, to: 5, color: '#22304d' },
  { id: 'dawn', label: 'Dawn', from: 5, to: 7, color: '#c77d8a' },
  { id: 'morning', label: 'Morning', from: 7, to: 11, color: '#e8c36a' },
  { id: 'midday', label: 'Midday', from: 11, to: 15, color: '#f3e7a6' },
  { id: 'afternoon', label: 'Afternoon', from: 15, to: 17, color: '#e9b45c' },
  { id: 'golden', label: 'Golden hour / sunset', from: 17, to: 19, color: '#ee7d3b' },
  { id: 'evening-night', label: 'Night', from: 19, to: 24, color: '#22304d' }
];

export const wrapHour = (h: number) => ((h % 24) + 24) % 24;

/** Phase of the day for an hour (0–24). */
export function dayPhase(hour: number): PhaseInfo {
  const h = wrapHour(hour);
  return DAY_PHASES.find((p) => h >= p.from && h < p.to) ?? DAY_PHASES[0];
}

/** "HH:MM" for an hour value (minutes rounded; 24:00 shows as 00:00). */
export function formatClock(hour: number): string {
  let m = Math.round(wrapHour(hour) * 60);
  if (m >= 1440) m -= 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

/** Hour value from hours and minutes (clamped to a valid clock time). */
export function clockToHour(h: number, m: number): number {
  const hh = Math.max(0, Math.min(23, Math.floor(h || 0)));
  const mm = Math.max(0, Math.min(59, Math.floor(m || 0)));
  return hh + mm / 60;
}

/** Shortest way round the clock from a to b, at t 0..1 (23:00 → 01:00 passes midnight). */
export function lerpHour(a: number, b: number, t: number): number {
  let d = wrapHour(b) - wrapHour(a);
  if (d > 12) d -= 24;
  if (d < -12) d += 24;
  return wrapHour(a + d * t);
}

export const DEFAULT_VIEW_EXPOSURE: ViewExposure = {
  mode: 'auto',
  ev: 12,
  compensation: 0,
  whiteBalanceK: 6500,
  ambient: 1,
  camerasFollow: true
};

export function viewExposure(env: EnvironmentSettings): ViewExposure {
  return { ...DEFAULT_VIEW_EXPOSURE, ...(env.exposure ?? {}) };
}

/** Sky and weather a location starts with (as when it is picked in the library). */
export function locationDefaults(presetId: string): EnvironmentSettings {
  const p = getEnvironment(presetId);
  const env = defaultEnvironment(presetId);
  env.sky = {
    ...env.sky,
    mode: p.sky.mode ?? 'dynamic',
    color: p.sky.color ?? env.sky.color,
    elevation: p.sky.elevation,
    azimuth: p.sky.azimuth,
    clouds: p.sky.clouds,
    cloudCoverage: p.sky.coverage,
    turbidity: p.sky.turbidity ?? env.sky.turbidity
  };
  env.weather = { ...env.weather, fogDensity: p.sky.fog ?? 0 };
  return env;
}

export type EnvPreset = 'reset' | 'realistic' | 'cinematic' | 'studio';

/**
 * One-click looks for the sky, light and viewport exposure. Returns the changes to apply (the
 * time of day is returned separately so the caller can ease into it).
 */
export function envPreset(p: EnvPreset, env: EnvironmentSettings, defaults: EnvironmentSettings): { env: EnvironmentSettings; hour: number | null } {
  const e: EnvironmentSettings = structuredClone(env);
  switch (p) {
    case 'reset': {
      e.sky = { ...defaults.sky };
      e.weather = { ...defaults.weather };
      e.exposure = { ...DEFAULT_VIEW_EXPOSURE };
      return { env: e, hour: null };
    }
    case 'realistic': {
      e.sky = { ...e.sky, mode: 'dynamic', useTimeOfDay: true, sunLux: 100000, skyBrightness: 1, turbidity: 2.5, castShadows: true };
      e.weather = { ...e.weather, fogDensity: Math.min(e.weather.fogDensity, 0.002), volumetricFog: false };
      e.exposure = { ...viewExposure(e), mode: 'auto', compensation: 0, whiteBalanceK: 6500, ambient: 1 };
      return { env: e, hour: e.sky.useTimeOfDay ? null : 11 };
    }
    case 'cinematic': {
      e.sky = { ...e.sky, mode: 'dynamic', useTimeOfDay: true, sunLux: 90000, skyBrightness: 0.85, turbidity: 4.5, clouds: e.sky.clouds === 'none' ? 'flat' : e.sky.clouds, cloudCoverage: 0.3, castShadows: true };
      e.weather = { ...e.weather, fogDensity: Math.max(e.weather.fogDensity, 0.004), fogColor: '#c9a98a' };
      e.exposure = { ...viewExposure(e), mode: 'auto', compensation: -0.5, whiteBalanceK: 6000, ambient: 0.75 };
      return { env: e, hour: 17.9 };
    }
    case 'studio': {
      e.sky = { ...e.sky, mode: 'color', color: '#16181c', skyBrightness: 0.6 };
      e.weather = { ...e.weather, rain: 0, snow: 0, dust: 0, fogDensity: 0, volumetricFog: false };
      e.exposure = { ...viewExposure(e), mode: 'auto', compensation: 0, whiteBalanceK: 5600, ambient: 0.6 };
      return { env: e, hour: null };
    }
  }
}
