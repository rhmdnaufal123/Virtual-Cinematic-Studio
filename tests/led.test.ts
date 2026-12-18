import { describe, expect, it } from 'vitest';
import { defaultFx, fxAnimated, hexToRgb, hsvToRgb, rgbToHex, rgbToHsv, sampleFx } from '@/lighting/LedFx';
import { ledPath, lightStations, pathAt, stripGeometry } from '@/lighting/LedStrip';
import { FIXTURES, getFixture } from '@/lighting/Fixtures';
import { defaultLightData } from '@/project/defaults';
import { computeEnvelope } from '@/audio/AudioManager';

const WHITE: [number, number, number] = [1, 1, 1];

describe('LED effects', () => {
  it('static and missing effects return the base colour at full level', () => {
    expect(sampleFx(null, [0.2, 0.4, 0.6], 3)).toEqual({ rgb: [0.2, 0.4, 0.6], level: 1 });
    expect(sampleFx(defaultFx('static'), WHITE, 3).level).toBe(1);
    expect(fxAnimated(defaultFx('static'))).toBe(false);
    expect(fxAnimated({ ...defaultFx('gradient'), speed: 0 })).toBe(false);
    expect(fxAnimated(defaultFx('rainbow'))).toBe(true);
  });
  it('breathing swings between 1 - depth and 1', () => {
    const fx = { ...defaultFx('breathing'), speed: 1, depth: 0.8 };
    expect(sampleFx(fx, WHITE, 0).level).toBeCloseTo(0.2, 5);
    expect(sampleFx(fx, WHITE, 0.5).level).toBeCloseTo(1, 5);
  });
  it('strobe is on for a short part of each cycle and dark otherwise', () => {
    const fx = { ...defaultFx('strobe'), speed: 10, depth: 1 };
    expect(sampleFx(fx, WHITE, 0.005).level).toBe(1);
    expect(sampleFx(fx, WHITE, 0.05).level).toBe(0);
  });
  it('rainbow chases along a strip; flash cuts between palette colours', () => {
    const fx = { ...defaultFx('rainbow'), speed: 0, spread: 1 };
    const a = sampleFx(fx, WHITE, 0, 0).rgb;
    const b = sampleFx(fx, WHITE, 0, 1 / 3).rgb;
    expect(a).not.toEqual(b);
    const flash = { ...defaultFx('flash'), speed: 1, palette: ['#ff0000', '#0000ff'] };
    expect(sampleFx(flash, WHITE, 0.2).rgb).toEqual([1, 0, 0]);
    expect(sampleFx(flash, WHITE, 1.2).rgb).toEqual([0, 0, 1]);
  });
  it('music level drives the output level', () => {
    const fx = { ...defaultFx('music'), depth: 1 };
    expect(sampleFx(fx, WHITE, 0, 0.5, 0).level).toBe(0);
    expect(sampleFx(fx, WHITE, 0, 0.5, 0.75).level).toBeCloseTo(0.75);
  });
  it('colour conversions round-trip', () => {
    expect(rgbToHex(hexToRgb('#12abef'))).toBe('#12abef');
    const [h, s, v] = rgbToHsv(hexToRgb('#ff8000'));
    expect(h).toBeCloseTo(30, 0);
    expect(rgbToHex(hsvToRgb(h, s, v))).toBe('#ff8000');
  });
});

describe('LED strip geometry', () => {
  const shape = { shape: 'line' as const, length: 2, height: 0.5, pixels: 10, lights: 3, profile: 'tape' as const, width: 0.012 };
  it('paths have the right length and stay centred', () => {
    expect(ledPath(shape).length).toBeCloseTo(2);
    expect(ledPath({ ...shape, shape: 'corner', length: 1, height: 1 }).length).toBeCloseTo(2);
    expect(ledPath({ ...shape, shape: 'rect', length: 1.2, height: 0.7 }).length).toBeCloseTo(3.8);
    expect(ledPath({ ...shape, shape: 'circle', length: 0.5 }).length).toBeCloseTo(Math.PI * 0.5, 2);
    expect(pathAt(ledPath(shape), 0.5).pos[0]).toBeCloseTo(0);
    expect(pathAt(ledPath({ ...shape, vertical: true }), 1).pos[1]).toBeCloseTo(1);
  });
  it('real lights are spread evenly', () => {
    expect(lightStations(4)).toEqual([0.125, 0.375, 0.625, 0.875]);
    expect(lightStations(1)).toEqual([0.5]);
  });
  it('one vertex range per addressable pixel, covering every vertex', () => {
    const g = stripGeometry(shape);
    expect(g.pixelRanges.length).toBe(10);
    const total = g.pixelRanges.reduce((n, [, c]) => n + c, 0);
    expect(total).toBe(g.positions.length / 3);
    expect(g.indices.length % 3).toBe(0);
    expect(Math.max(...g.indices)).toBeLessThan(total);
    // emits toward −Z: the tape sits between z = 0 and z = −3 mm
    const zs = Array.from(g.positions).filter((_, i) => i % 3 === 2);
    expect(Math.min(...zs)).toBeCloseTo(-0.003);
  });
});

describe('LED fixtures', () => {
  it('the LED & RGB category covers strips, RGB fixtures and decorative lamps', () => {
    const ids = FIXTURES.map((f) => f.id);
    for (const id of ['led-strip-rgb', 'led-strip-rgbic', 'led-strip-warm', 'led-strip-cool', 'neon-flex', 'led-strip-corner', 'led-strip-ceiling', 'led-strip-desk', 'led-strip-wall', 'rgb-tube', 'rgb-panel', 'rgb-bulb', 'neon-sign', 'rgb-floor', 'rgb-wall', 'rgb-backlight', 'rgb-accent', 'rgb-gaming', 'deco-sconce', 'deco-table', 'deco-floor', 'deco-pendant', 'deco-ceiling', 'deco-smart-bulb', 'deco-neon', 'deco-ambient-bar'])
      expect(ids).toContain(id);
    expect(getFixture('led-strip-rgb').stand).toBe(false);
    expect(getFixture('aputure-ls600d').stand).toBe(true);
  });
  it('new lights get the fixture beam angle (full angle) and the strip shape', () => {
    const d = defaultLightData('aputure-ls600d');
    expect(d.outerCone).toBe(55);
    expect(d.innerCone).toBe(20);
    const s = defaultLightData('led-strip-rgbic');
    expect(s.led?.pixels).toBe(30);
    expect(s.fx?.mode).toBe('rainbow');
    expect(s.useKelvin).toBe(false);
    expect(s.castShadows).toBe(false);
    // copies, not the catalogue's own objects
    s.led!.length = 9;
    expect(getFixture('led-strip-rgbic').led!.length).toBe(2);
  });
});

describe('music envelope', () => {
  it('follows loudness with a short release', () => {
    const rate = 1000;
    const data = new Float32Array(rate * 2);
    for (let i = 0; i < rate; i++) data[i] = Math.sin(i * 0.3) * 0.8; // loud first second, then silence
    const buf = { length: data.length, sampleRate: rate, numberOfChannels: 1, getChannelData: () => data };
    const env = computeEnvelope(buf, 50);
    expect(env.length).toBe(100);
    expect(env[25]).toBeGreaterThan(0.8);
    expect(env[99]).toBeLessThan(0.05);
  });
});

describe('engine light intensity encoding', () => {
  it('renders the linear photometric value (the engine squares intensities below 1 by 2.2)', async () => {
    const { candelaToIntensity, fromEngineIntensity, intensityToCandela, LUX_PER_UNIT } = await import('@/camera/Optics');
    for (const cd of [30, 300, 40000, 200000]) {
      const e = candelaToIntensity(cd);
      // what PlayCanvas renders: e >= 1 linear, else e^2.2
      const rendered = e >= 1 ? e : Math.pow(e, 2.2);
      expect(rendered * LUX_PER_UNIT).toBeCloseTo(cd, 6);
      expect(intensityToCandela(e)).toBeCloseTo(cd, 6);
      expect(fromEngineIntensity(e)).toBeCloseTo(cd / LUX_PER_UNIT, 9);
    }
  });
});
