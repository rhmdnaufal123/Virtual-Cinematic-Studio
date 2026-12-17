import { describe, expect, it } from 'vitest';
import { NIGHT_BRIGHTNESS, NIGHT_SKY_LUX, NIGHT_ZENITH, dayFade, effectNightBlend, nightBrightnessAt, nightSkyValues, skyIlluminance, twilightZenith } from '@/engine/nightSky';

/** Zenith luminance of the effect's night part, as its shader combines it (blend × colour × gradient). */
const nightPart = (el: number) => effectNightBlend(el) * nightBrightnessAt(el) * (NIGHT_ZENITH / NIGHT_BRIGHTNESS);

describe('night sky calibration', () => {
  it('night clouds are lit about as bright as the sky, not thousands of times brighter (the grey night sky)', () => {
    const v = nightSkyValues(-40, 1e-6);
    expect(v.nightBrightness).toBeCloseTo(NIGHT_BRIGHTNESS, 12);
    expect(v.cloudNightBrightness / v.nightBrightness).toBeLessThan(2);
    expect(v.cloudNightBrightness).toBeLessThan(0.001);
    // stars and moon stay small points above the glow
    expect(v.starBrightness / v.nightBrightness).toBeGreaterThan(5);
    expect(v.starSize).toBeLessThan(0.5);
  });

  it('twilight zenith follows measured values and drops ~7× per 2° below −2°', () => {
    const cd = (el: number) => twilightZenith(el) * 16000; // engine units → cd/m²
    expect(cd(-2)).toBeGreaterThan(50);
    expect(cd(-2)).toBeLessThan(200);
    expect(cd(-4)).toBeGreaterThan(8);
    expect(cd(-4)).toBeLessThan(30);
    expect(cd(-6)).toBeGreaterThan(1);
    expect(cd(-6)).toBeLessThan(5);
    for (let el = -12; el < -2; el += 0.5) expect(twilightZenith(el + 0.5)).toBeGreaterThan(twilightZenith(el));
    expect(twilightZenith(0)).toBe(0);
    expect(twilightZenith(5)).toBe(0);
  });

  it('the night part brightens smoothly through dusk and settles on the night glow', () => {
    let prev = nightPart(-30);
    expect(prev).toBeCloseTo(NIGHT_ZENITH, 12);
    for (let el = -29.5; el <= -2; el += 0.5) {
      const v = nightPart(el);
      expect(v).toBeGreaterThanOrEqual(prev * 0.999);
      // no jump bigger than the real twilight slope (≈ ×1.65 per 0.5°)
      expect(v / prev).toBeLessThan(1.7);
      prev = v;
    }
    expect(nightPart(-20)).toBeCloseTo(NIGHT_ZENITH, 12);
  });

  it('the grey daylight model is faded out by −4° and untouched with the sun up', () => {
    expect(dayFade(0)).toBe(1);
    expect(dayFade(10)).toBe(1);
    expect(dayFade(-4)).toBe(0);
    expect(dayFade(-2)).toBeCloseTo(0.5, 5);
  });

  it('sky illuminance (meter, ambient) is continuous from day to night and reaches the night glow', () => {
    let prev = skyIlluminance(100000, 1, -30);
    expect(prev).toBeCloseTo(NIGHT_SKY_LUX, 3);
    for (let el = -29.75; el <= 20; el += 0.25) {
      const v = skyIlluminance(100000, 1, el);
      expect(v).toBeGreaterThanOrEqual(prev * 0.97);
      expect(v - prev).toBeLessThan(200);
      prev = v;
    }
    const lux = (el: number) => skyIlluminance(100000, 1, el);
    expect(lux(-4)).toBeGreaterThan(20);
    expect(lux(-4)).toBeLessThan(200);
    expect(lux(-6)).toBeGreaterThan(3);
    expect(lux(-6)).toBeLessThan(30);
    expect(lux(-12)).toBeLessThan(NIGHT_SKY_LUX + 0.5);
    expect(lux(45)).toBeGreaterThan(5000);
  });
});
