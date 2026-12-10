import { describe, expect, it } from 'vitest';
import { clockToHour, dayPhase, envPreset, formatClock, lerpHour, viewExposure } from '@/environments/TimeOfDay';
import { defaultEnvironment } from '@/project/defaults';

describe('time of day', () => {
  it('phases follow the 24 h table', () => {
    const at = (h: number) => dayPhase(h).id;
    expect(at(0)).toBe('night');
    expect(at(4.99)).toBe('night');
    expect(at(5)).toBe('dawn');
    expect(at(6.99)).toBe('dawn');
    expect(at(7)).toBe('morning');
    expect(at(11)).toBe('midday');
    expect(at(14.99)).toBe('midday');
    expect(at(15)).toBe('afternoon');
    expect(at(17)).toBe('golden');
    expect(at(18.99)).toBe('golden');
    expect(at(19)).toBe('evening-night');
    expect(at(23.99)).toBe('evening-night');
    expect(at(24)).toBe('night');
  });

  it('formats and parses the clock', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(13.5)).toBe('13:30');
    expect(formatClock(23.999)).toBe('00:00');
    expect(formatClock(24)).toBe('00:00');
    expect(clockToHour(18, 45)).toBeCloseTo(18.75, 9);
    expect(clockToHour(25, 70)).toBeCloseTo(23 + 59 / 60, 9);
  });

  it('interpolates the short way round midnight', () => {
    expect(lerpHour(23, 1, 0.5)).toBeCloseTo(0, 9);
    expect(lerpHour(1, 23, 0.5)).toBeCloseTo(0, 9);
    expect(lerpHour(10, 14, 0.25)).toBeCloseTo(11, 9);
  });

  it('presets set the look and an eased hour', () => {
    const env = defaultEnvironment('studio');
    const cine = envPreset('cinematic', env, defaultEnvironment('studio'));
    expect(cine.hour).toBeCloseTo(17.9, 5);
    expect(cine.env.sky.useTimeOfDay).toBe(true);
    expect(viewExposure(cine.env).compensation).toBeLessThan(0);
    const studio = envPreset('studio', env, defaultEnvironment('studio'));
    expect(studio.env.sky.mode).toBe('color');
    const reset = envPreset('reset', cine.env, defaultEnvironment('studio'));
    expect(reset.env.sky).toEqual(defaultEnvironment('studio').sky);
    expect(viewExposure(reset.env)).toEqual(viewExposure(defaultEnvironment('studio')));
    // the input is not mutated
    expect(env.sky.useTimeOfDay).toBe(false);
  });
});
