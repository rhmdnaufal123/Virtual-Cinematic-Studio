import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseGlb } from '../src/assets/GlbWriter';
import { analyseEnvironment, partsForPreset, roleFromGeometry, roleFromName, type EnvGltf } from '../src/assets/EnvironmentAnalysis';
import { DEFAULT_SF_FILTERS, formatBytes, importCheck, loadFavourites, modelDetails, passesClientFilters, polyClass, sketchfabSearchUrl, toggleFavourite, SKETCHFAB_CATALOG, type SfModel } from '../src/assets/SketchfabCatalog';

const studio = parseGlb(new Uint8Array(readFileSync(new URL('./fixtures/env-studio.glb', import.meta.url)))).json as unknown as EnvGltf;

describe('environment analysis (Sketchfab-style GLB: cm geometry under a 0.01 root)', () => {
  const a = analyseEnvironment(studio);

  it('keeps every mesh node as its own part, with names and groups', () => {
    expect(a.meshNodes).toBe(33);
    expect(a.parts).toHaveLength(33);
    expect(a.parts.every((p) => !p.subtree)).toBe(true);
    expect(a.groups.map((g) => g.name)).toEqual(['Architecture', 'Furniture', 'Props']);
    const names = a.parts.map((p) => p.name);
    expect(names).toContain('Table_Top');
    expect(names).toContain('Wall_North');
    expect(a.parts.find((p) => p.name === 'Table_Top')!.path).toEqual(['Sketchfab_model', 'Furniture', 'Table']);
  });

  it('reads world bounds in metres (root conversion applied) and detects the units', () => {
    expect(a.unitScale).toBe(1);
    expect(a.unitLabel).toBe('m');
    expect(a.bounds!.max[0] - a.bounds!.min[0]).toBeCloseTo(10.2, 1);
    const top = a.parts.find((p) => p.name === 'Table_Top')!;
    expect(top.bounds!.max[1]).toBeGreaterThan(0.7);
    expect(top.bounds!.max[1]).toBeLessThan(0.8);
  });

  it('classifies floors, walls, ceilings, doors, windows, furniture and props', () => {
    const role = (n: string) => a.parts.find((p) => p.name === n)!.role;
    expect(role('Floor')).toBe('floor');
    expect(role('Ceiling')).toBe('ceiling');
    expect(role('Wall_East')).toBe('wall');
    expect(role('Door')).toBe('door');
    expect(role('Window_Frame')).toBe('window');
    expect(role('Table_Leg0')).toBe('furniture'); // from the parent "Table"
    expect(role('Shelf_Board2')).toBe('furniture');
    expect(role('Shelf_Frame')).toBe('furniture');
    expect(role('Vase')).toBe('prop');
    expect(a.counts.wall).toBe(4);
    expect(a.ground).toBeCloseTo(0, 2); // top of the floor slab
    expect(a.navBounds!.max[0] - a.navBounds!.min[0]).toBeGreaterThan(9);
  });

  it('keeps sub-trees together when there are too many parts', () => {
    const b = analyseEnvironment(studio, { maxParts: 12 });
    expect(b.parts.length).toBeLessThanOrEqual(12);
    const furniture = b.parts.find((p) => p.name === 'Furniture');
    expect(furniture?.subtree).toBe(true);
    expect(furniture?.role).toBe('furniture');
    expect(b.triangles).toBe(a.triangles); // nothing is lost
  });

  it('filters parts by preset', () => {
    expect(partsForPreset(a, 'static')).toHaveLength(0);
    expect(partsForPreset(a, 'architecture').every((p) => ['floor', 'wall', 'ceiling', 'door', 'window', 'stairs', 'architecture'].includes(p.role))).toBe(true);
    expect(partsForPreset(a, 'architecture')).toHaveLength(8);
    expect(partsForPreset(a, 'props')).toHaveLength(25);
    expect(partsForPreset(a, 'editable')).toHaveLength(33);
  });

  it('names and shapes', () => {
    expect(roleFromName('FloorLamp_01')).toBeNull();
    expect(roleFromName('floor_tiles')).toBe('floor');
    expect(roleFromName('Object_12')).toBeNull();
    const scene = { min: [0, 0, 0] as [number, number, number], max: [10, 3, 8] as [number, number, number] };
    expect(roleFromGeometry({ min: [0, -0.1, 0], max: [10, 0, 8] }, scene)).toBe('floor');
    expect(roleFromGeometry({ min: [0, 2.9, 0], max: [10, 3, 8] }, scene)).toBe('ceiling');
    expect(roleFromGeometry({ min: [0, 0, 0], max: [0.2, 3, 8] }, scene)).toBe('wall');
    expect(roleFromGeometry({ min: [4, 0, 4], max: [5, 0.8, 5] }, scene)).toBe('prop');
  });

  it('detects centimetre scenes without a root conversion', () => {
    const cm: EnvGltf = {
      nodes: [{ name: 'Room', mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
      accessors: [{ count: 3, min: [-500, 0, -400], max: [500, 300, 400] }]
    };
    expect(analyseEnvironment(cm).unitScale).toBe(0.01);
  });
});

describe('Sketchfab catalogue', () => {
  it('covers locations, outdoor, architecture, film sets and asset types', () => {
    const labels = SKETCHFAB_CATALOG.map((g) => g.label);
    expect(labels).toEqual(['3D Locations', 'Outdoor', 'Architectural', 'Film & Photo Locations', 'Characters — Human', 'Characters — Professional', 'Characters — Fantasy & other', 'Asset types']);
    const all = SKETCHFAB_CATALOG.flatMap((g) => g.items.map((i) => i.label));
    for (const l of ['Modern House', 'Living Room', 'Bathroom', 'City Street', 'Industrial Area', 'Building Exterior', 'Rooftop', 'Green Screen', 'Podcast Studio', 'Vehicles', 'Characters (all)', 'Full Environments']) expect(all).toContain(l);
  });

  it('builds official search URLs from filters', () => {
    const u = new URL(sketchfabSearchUrl('modern', { ...DEFAULT_SF_FILTERS, category: 'living-room', license: 'cc0', poly: 'medium', motion: 'static', pbr: 'pbr', sort: 'likes' }));
    expect(u.origin + u.pathname).toBe('https://api.sketchfab.com/v3/search');
    const p = Object.fromEntries(u.searchParams);
    expect(p).toMatchObject({ type: 'models', downloadable: 'true', q: 'modern living room interior', categories: 'architecture', license: 'cc0', min_face_count: '10000', max_face_count: '100000', animated: 'false', pbr_type: 'true', sort_by: '-likeCount' });
    const any = new URL(sketchfabSearchUrl('', { ...DEFAULT_SF_FILTERS, downloadable: 'any', license: 'commercial' }));
    expect(any.searchParams.has('downloadable')).toBe(false);
    expect(any.searchParams.has('license')).toBe(false); // commercial = filtered per page
    expect(any.searchParams.has('q')).toBe(false); // no forced "prop" query
  });

  const model: SfModel = {
    uid: 'abc',
    name: 'Loft',
    viewerUrl: 'https://sketchfab.com/3d-models/loft-abc',
    embedUrl: 'https://sketchfab.com/models/abc/embed',
    isDownloadable: true,
    faceCount: 250000,
    animationCount: 0,
    license: { label: 'CC Attribution' },
    archives: { glb: { size: 60 * 1024 * 1024, textureCount: 12, textureMaxResolution: 4096, faceCount: 250000, vertexCount: 180000 }, usdz: { size: 1 }, source: null }
  };

  it('reads model details and applies the per-page filters', () => {
    const d = modelDetails(model);
    expect(d).toMatchObject({ faces: 250000, vertices: 180000, sizeBytes: 60 * 1024 * 1024, textureCount: 12, textureMaxRes: 4096, polyClass: 'high', animated: false });
    expect(d.formats).toEqual(['glb', 'usdz']);
    expect(passesClientFilters(d, true, { ...DEFAULT_SF_FILTERS, maxSizeMB: 50 })).toBe(false);
    expect(passesClientFilters(d, true, { ...DEFAULT_SF_FILTERS, maxTexture: 2048 })).toBe(false);
    expect(passesClientFilters(d, false, { ...DEFAULT_SF_FILTERS, license: 'commercial' })).toBe(false);
    expect(passesClientFilters(d, true, { ...DEFAULT_SF_FILTERS, maxSizeMB: 100, maxTexture: 4096 })).toBe(true);
    expect(polyClass(9000)).toBe('low');
    expect(formatBytes(60 * 1024 * 1024)).toBe('60 MB');
  });

  it('checks downloadability, account and licence before importing', () => {
    const d = modelDetails(model);
    const by = { name: 'CC Attribution', attributionRequired: true, commercialUse: true };
    expect(importCheck(d, by, false).ok).toBe(false);
    const ok = importCheck(d, by, true);
    expect(ok.ok).toBe(true);
    expect(ok.notes.join(' ')).toMatch(/Attribution required/);
    expect(importCheck({ ...d, downloadableOnSite: false }, by, true).reason).toMatch(/not made this model downloadable/);
    expect(importCheck(d, { name: 'See model page', attributionRequired: true, commercialUse: null }, true).ok).toBe(false);
    expect(importCheck({ ...d, formats: ['usdz', 'source'] }, by, true).reason).toMatch(/No glTF/);
    expect(importCheck(d, { name: 'CC Attribution-NonCommercial-NoDerivs', attributionRequired: true, commercialUse: false }, true).notes.join(' ')).toMatch(/Non-commercial.*NoDerivs/s);
  });

  it('keeps favourites', () => {
    const mem = new Map<string, string>();
    const st = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v) };
    let f = toggleFavourite([], { uid: 'abc', name: 'Loft', thumbnail: null, author: 'x', license: 'CC BY', viewerUrl: 'u' }, st);
    expect(loadFavourites(st).map((x) => x.uid)).toEqual(['abc']);
    f = toggleFavourite(f, { uid: 'abc', name: 'Loft', thumbnail: null, author: 'x', license: 'CC BY', viewerUrl: 'u' }, st);
    expect(f).toHaveLength(0);
    expect(loadFavourites(st)).toHaveLength(0);
  });
});
