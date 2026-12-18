import { describe, expect, it } from 'vitest';
import { applyBrush, decodeGrid, emptyGrid, encodeGrid, eraseVegetation, paintVegetation, sampleGrid } from '@/environments/TerrainEdit';

const flat = () => 0;

describe('terrain sculpt grid', () => {
  it('encodes to null when untouched and round-trips millimetres', () => {
    const g = emptyGrid(10, 11);
    expect(encodeGrid(g)).toBeNull();
    applyBrush(g, 'raise', 0, 0, 3, 1.2345, flat);
    const e = encodeGrid(g)!;
    const d = decodeGrid(e)!;
    expect(d.res).toBe(11);
    for (let i = 0; i < g.h.length; i++) expect(Math.abs(d.h[i] - g.h[i])).toBeLessThan(0.0006);
  });

  it('raises with a smooth falloff and samples bilinearly, zero outside', () => {
    const g = emptyGrid(20, 41);
    applyBrush(g, 'raise', 0, 0, 4, 1, flat);
    expect(sampleGrid(g, 0, 0)).toBeCloseTo(1, 5);
    const mid = sampleGrid(g, 2, 0);
    expect(mid).toBeGreaterThan(0.4);
    expect(mid).toBeLessThan(0.6);
    expect(sampleGrid(g, 4.5, 0)).toBe(0);
    expect(sampleGrid(g, 50, 0)).toBe(0);
    applyBrush(g, 'lower', 0, 0, 4, 1, flat);
    expect(Math.abs(sampleGrid(g, 0, 0))).toBeLessThan(1e-6);
  });

  it('flattens towards an absolute target over a sloped base', () => {
    const g = emptyGrid(20, 41);
    const base = (x: number) => x * 0.5;
    for (let i = 0; i < 30; i++) applyBrush(g, 'flatten', 0, 0, 5, 1, base, 2);
    for (const x of [-1, 0, 1]) expect(base(x) + sampleGrid(g, x, 0)).toBeCloseTo(2, 2);
  });

  it('smooth reduces a spike', () => {
    const g = emptyGrid(20, 41);
    applyBrush(g, 'raise', 0, 0, 0.6, 2, flat);
    const peak = sampleGrid(g, 0, 0);
    applyBrush(g, 'smooth', 0, 0, 3, 1, flat);
    expect(sampleGrid(g, 0, 0)).toBeLessThan(peak * 0.5);
  });
});

describe('vegetation painting', () => {
  const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

  it('keeps spacing between items of the same kind', () => {
    let items = paintVegetation([], 'pine', 0, 0, 10, 50, seeded(7));
    items = paintVegetation(items, 'pine', 0, 0, 10, 50, seeded(9));
    for (let a = 0; a < items.length; a++)
      for (let b = a + 1; b < items.length; b++) expect(Math.hypot(items[a].x - items[b].x, items[a].z - items[b].z)).toBeGreaterThan(3.5 * 0.7 - 0.02);
    expect(items.length).toBeGreaterThan(3);
    for (const v of items) expect(Math.hypot(v.x, v.z)).toBeLessThanOrEqual(10.01);
  });

  it('erases inside the radius only', () => {
    const items = [
      { k: 'rock' as const, x: 0, z: 0, s: 1, r: 0 },
      { k: 'bush' as const, x: 3, z: 0, s: 1, r: 0 },
      { k: 'grass' as const, x: 10, z: 0, s: 1, r: 0 }
    ];
    expect(eraseVegetation(items, 0, 0, 4).map((v) => v.k)).toEqual(['grass']);
  });
});
