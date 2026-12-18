import type { LedFx, LedShape, LightType } from '@/project/types';
import { defaultFx } from './LedFx';

/**
 * Lighting fixture presets.
 *
 * Product names are linked to the manufacturer's page. Photometric output is NOT taken from
 * manufacturer data in this build: each fixture uses a generic output for its class
 * (`classOutputCd`), shown in the UI as "class default". Users can type measured / published
 * values into the inspector (candela or lux @ distance).
 */
export type FixtureModel =
  | 'panel' | 'cob' | 'fresnel' | 'tube' | 'softbox' | 'lantern' | 'beauty-dish' | 'ring' | 'hmi' | 'sun' | 'bulb' | 'practical'
  // LED & RGB category
  | 'strip' | 'neon-sign' | 'floor-bar' | 'hex-panel' | 'accent' | 'sconce' | 'table-lamp' | 'floor-lamp' | 'pendant' | 'ceiling-lamp'
  // stage
  | 'moving-beam' | 'moving-spot' | 'moving-wash' | 'moving-bar' | 'followspot' | 'par-can' | 'profile' | 'strobe' | 'blinder' | 'batten';

export type FixtureCategory = 'studio' | 'led-strip' | 'rgb' | 'decor' | 'stage';

export const FIXTURE_CATEGORIES: Array<{ id: FixtureCategory; label: string }> = [
  { id: 'studio', label: 'Film & studio' },
  { id: 'led-strip', label: 'LED strips' },
  { id: 'rgb', label: 'RGB fixtures' },
  { id: 'decor', label: 'Decorative' },
  { id: 'stage', label: 'Stage & concert' }
];

/** Motorised yoke of a moving-head fixture: ± pan / tilt range (degrees) and the tilt axis height above the base (m). */
export interface HeadSpec {
  pan: number;
  tilt: number;
  pivot: number;
}

export interface Fixture {
  id: string;
  name: string;
  manufacturer: string | null;
  productUrl: string | null;
  lightType: LightType;
  model: FixtureModel;
  /** Generic class output in candela (punctual) or lux (directional). */
  classOutputCd: number;
  beamAngle: number;
  innerAngle: number;
  kelvinRange: [number, number] | null;
  defaultKelvin: number;
  rgb: boolean;
  sizeM: number;
  softness: number;
  category: FixtureCategory;
  /** Typical electrical power of the class in watts (null = not given; see the product page). */
  watts: number | null;
  /** Strip / tube / neon geometry (LED fixtures). */
  led?: LedShape;
  /** Effect a new light starts with. */
  fx?: LedFx;
  /** Starting colour for colour-only fixtures (RGB mode), else Kelvin is used. */
  color?: string;
  /** Placement when added: height of the pivot above the floor and a fixed pitch (omit = aim at the subject). */
  mount?: { y: number; pitch?: number };
  /** Gets a light stand when free-standing (studio heads). */
  stand: boolean;
  /** Moving head: pan / tilt yoke driven by programs (see lighting/MovingHead). */
  head?: HeadSpec;
}

type FixtureIn = Omit<Fixture, 'category' | 'watts' | 'stand'> & Partial<Pick<Fixture, 'category' | 'watts' | 'stand'>>;
const mk = (f: FixtureIn): Fixture => ({ category: 'studio', watts: null, stand: (f.category ?? 'studio') === 'studio', ...f });

const strip = (over: Partial<LedShape>): LedShape => ({ shape: 'line', length: 2, height: 0.5, pixels: 1, lights: 3, profile: 'tape', width: 0.012, ...over });
/** LED fixtures: generic classes, outputs are typical values for the class (not product data). */
const led = (f: Omit<FixtureIn, 'manufacturer' | 'productUrl' | 'stand'>) => mk({ manufacturer: null, productUrl: null, stand: false, ...f });

/** Stage fixtures: generic classes (no manufacturer), spot type, no light stand unless asked. */
const stage = (f: Omit<FixtureIn, 'manufacturer' | 'productUrl' | 'lightType' | 'category'> & { stand?: boolean }) => mk({ manufacturer: null, productUrl: null, lightType: 'spot', category: 'stage', stand: false, ...f });

export const FIXTURES: Fixture[] = [
  mk({ id: 'arri-skypanel-s60', name: 'ARRI SkyPanel S60-C', manufacturer: 'ARRI', productUrl: 'https://www.arri.com/en/lighting/led/skypanel', lightType: 'spot', model: 'panel', classOutputCd: 6000, beamAngle: 115, innerAngle: 60, kelvinRange: [2800, 10000], defaultKelvin: 5600, rgb: true, sizeM: 0.65, softness: 0.9 }),
  mk({ id: 'arri-orbiter', name: 'ARRI Orbiter', manufacturer: 'ARRI', productUrl: 'https://www.arri.com/en/lighting/led/orbiter', lightType: 'spot', model: 'cob', classOutputCd: 30000, beamAngle: 60, innerAngle: 25, kelvinRange: [2000, 20000], defaultKelvin: 5600, rgb: true, sizeM: 0.3, softness: 0.4 }),
  mk({ id: 'arri-l10', name: 'ARRI L-Series L10 Fresnel', manufacturer: 'ARRI', productUrl: 'https://www.arri.com/en/lighting/led/l-series', lightType: 'spot', model: 'fresnel', classOutputCd: 25000, beamAngle: 50, innerAngle: 15, kelvinRange: [2800, 10000], defaultKelvin: 3200, rgb: true, sizeM: 0.3, softness: 0.25 }),
  mk({ id: 'aputure-ls600d', name: 'Aputure LS 600d Pro', manufacturer: 'Aputure', productUrl: 'https://www.aputure.com/products/ls-600d-pro/', lightType: 'spot', model: 'cob', classOutputCd: 40000, beamAngle: 55, innerAngle: 20, kelvinRange: [5600, 5600], defaultKelvin: 5600, rgb: false, sizeM: 0.3, softness: 0.35 }),
  mk({ id: 'aputure-600x', name: 'Aputure LS 600x Pro', manufacturer: 'Aputure', productUrl: 'https://www.aputure.com/products/ls-600x-pro/', lightType: 'spot', model: 'cob', classOutputCd: 35000, beamAngle: 55, innerAngle: 20, kelvinRange: [2700, 6500], defaultKelvin: 4300, rgb: false, sizeM: 0.3, softness: 0.35 }),
  mk({ id: 'aputure-1200d', name: 'Aputure LS 1200d Pro', manufacturer: 'Aputure', productUrl: 'https://www.aputure.com/products/ls-1200d-pro/', lightType: 'spot', model: 'cob', classOutputCd: 80000, beamAngle: 55, innerAngle: 20, kelvinRange: [5600, 5600], defaultKelvin: 5600, rgb: false, sizeM: 0.35, softness: 0.35 }),
  mk({ id: 'aputure-storm', name: 'Aputure STORM 1200x', manufacturer: 'Aputure', productUrl: 'https://www.aputure.com/products/storm-1200x/', lightType: 'spot', model: 'cob', classOutputCd: 80000, beamAngle: 55, innerAngle: 20, kelvinRange: [2500, 10000], defaultKelvin: 5600, rgb: false, sizeM: 0.35, softness: 0.35 }),
  mk({ id: 'nanlite-forza', name: 'Nanlite Forza 500B II', manufacturer: 'NANLITE', productUrl: 'https://www.nanlite.com/', lightType: 'spot', model: 'cob', classOutputCd: 30000, beamAngle: 55, innerAngle: 20, kelvinRange: [2700, 6500], defaultKelvin: 5600, rgb: false, sizeM: 0.3, softness: 0.35 }),
  mk({ id: 'kinoflo-select', name: 'Kino Flo Select 30', manufacturer: 'Kino Flo', productUrl: 'https://www.kinoflo.com/', lightType: 'spot', model: 'panel', classOutputCd: 1500, beamAngle: 120, innerAngle: 70, kelvinRange: [2700, 9900], defaultKelvin: 3200, rgb: true, sizeM: 0.8, softness: 0.95 }),
  mk({ id: 'generic-hmi', name: 'HMI 1.8kW Par', manufacturer: null, productUrl: null, lightType: 'spot', model: 'hmi', classOutputCd: 150000, beamAngle: 40, innerAngle: 15, kelvinRange: [5600, 6000], defaultKelvin: 5600, rgb: false, sizeM: 0.35, softness: 0.2 , watts: 1800 }),
  mk({ id: 'generic-fresnel', name: 'Tungsten Fresnel 1kW', manufacturer: null, productUrl: null, lightType: 'spot', model: 'fresnel', classOutputCd: 20000, beamAngle: 45, innerAngle: 15, kelvinRange: [3200, 3200], defaultKelvin: 3200, rgb: false, sizeM: 0.25, softness: 0.25 , watts: 1000 }),
  mk({ id: 'generic-tungsten', name: 'Tungsten Open Face 2kW', manufacturer: null, productUrl: null, lightType: 'spot', model: 'fresnel', classOutputCd: 30000, beamAngle: 70, innerAngle: 35, kelvinRange: [3200, 3200], defaultKelvin: 3200, rgb: false, sizeM: 0.25, softness: 0.2 , watts: 2000 }),
  mk({ id: 'generic-led-panel', name: 'LED Panel 1x1', manufacturer: null, productUrl: null, lightType: 'spot', model: 'panel', classOutputCd: 3000, beamAngle: 110, innerAngle: 60, kelvinRange: [3200, 5600], defaultKelvin: 5600, rgb: false, sizeM: 0.3, softness: 0.8 , watts: 100 }),
  mk({ id: 'generic-tube', name: 'LED Tube 4ft', manufacturer: null, productUrl: null, lightType: 'point', model: 'tube', classOutputCd: 300, beamAngle: 180, innerAngle: 90, kelvinRange: [2000, 10000], defaultKelvin: 5600, rgb: true, sizeM: 1.2, softness: 0.9 , watts: 40 }),
  mk({ id: 'generic-softbox', name: 'Softbox 90cm', manufacturer: null, productUrl: null, lightType: 'spot', model: 'softbox', classOutputCd: 8000, beamAngle: 110, innerAngle: 50, kelvinRange: null, defaultKelvin: 5600, rgb: false, sizeM: 0.9, softness: 1 }),
  mk({ id: 'generic-lantern', name: 'Lantern / China Ball', manufacturer: null, productUrl: null, lightType: 'point', model: 'lantern', classOutputCd: 1500, beamAngle: 180, innerAngle: 90, kelvinRange: null, defaultKelvin: 3200, rgb: false, sizeM: 0.6, softness: 1 }),
  mk({ id: 'generic-beauty', name: 'Beauty Dish', manufacturer: null, productUrl: null, lightType: 'spot', model: 'beauty-dish', classOutputCd: 6000, beamAngle: 70, innerAngle: 40, kelvinRange: null, defaultKelvin: 5600, rgb: false, sizeM: 0.55, softness: 0.6 }),
  mk({ id: 'generic-ring', name: 'Ring Light 18"', manufacturer: null, productUrl: null, lightType: 'spot', model: 'ring', classOutputCd: 1200, beamAngle: 90, innerAngle: 50, kelvinRange: [3200, 5600], defaultKelvin: 5600, rgb: false, sizeM: 0.45, softness: 0.8 , watts: 60 }),
  mk({ id: 'generic-bulb', name: 'Practical Bulb 60W-eq', manufacturer: null, productUrl: null, lightType: 'point', model: 'bulb', classOutputCd: 70, beamAngle: 180, innerAngle: 90, kelvinRange: [2700, 2700], defaultKelvin: 2700, rgb: false, sizeM: 0.06, softness: 0.3 , watts: 9 }),
  mk({ id: 'sun', name: 'Sun / Moon (Directional)', manufacturer: null, productUrl: null, lightType: 'directional', model: 'sun', classOutputCd: 100000, beamAngle: 0, innerAngle: 0, kelvinRange: null, defaultKelvin: 5600, rgb: false, sizeM: 0, softness: 0.15 }),

  // ── LED strips ──
  led({ id: 'led-strip-rgb', name: 'RGB LED strip 2 m', category: 'led-strip', model: 'strip', lightType: 'spot', classOutputCd: 600, beamAngle: 150, innerAngle: 90, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 2, softness: 0.9, watts: 29, color: '#ff2d6f', led: strip({}), mount: { y: 1.2 } }),
  led({ id: 'led-strip-rgbic', name: 'RGBIC addressable strip 2 m', category: 'led-strip', model: 'strip', lightType: 'spot', classOutputCd: 600, beamAngle: 150, innerAngle: 90, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 2, softness: 0.9, watts: 29, color: '#00d4ff', led: strip({ pixels: 30, lights: 4 }), fx: { ...defaultFx('rainbow'), speed: 0.3 }, mount: { y: 1.2 } }),
  led({ id: 'led-strip-warm', name: 'Warm white strip 2700K 2 m', category: 'led-strip', model: 'strip', lightType: 'spot', classOutputCd: 760, beamAngle: 150, innerAngle: 90, kelvinRange: [2700, 2700], defaultKelvin: 2700, rgb: false, sizeM: 2, softness: 0.9, watts: 29, led: strip({}), mount: { y: 1.2 } }),
  led({ id: 'led-strip-cool', name: 'Cool white strip 6500K 2 m', category: 'led-strip', model: 'strip', lightType: 'spot', classOutputCd: 800, beamAngle: 150, innerAngle: 90, kelvinRange: [6500, 6500], defaultKelvin: 6500, rgb: false, sizeM: 2, softness: 0.9, watts: 29, led: strip({}), mount: { y: 1.2 } }),
  led({ id: 'neon-flex', name: 'Neon flex 2 m', category: 'led-strip', model: 'strip', lightType: 'spot', classOutputCd: 200, beamAngle: 170, innerAngle: 120, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 2, softness: 1, watts: 20, color: '#ff3df0', led: strip({ profile: 'neon', width: 0.016 }), mount: { y: 1.4 } }),
  led({ id: 'led-strip-corner', name: 'Corner strip (L) 1 m + 1 m', category: 'led-strip', model: 'strip', lightType: 'spot', classOutputCd: 600, beamAngle: 150, innerAngle: 90, kelvinRange: [2700, 6500], defaultKelvin: 4000, rgb: true, sizeM: 2, softness: 0.9, watts: 29, led: strip({ shape: 'corner', length: 1, height: 1, lights: 4 }), mount: { y: 1.1 } }),
  led({ id: 'led-strip-ceiling', name: 'Ceiling cove strip 4 m', category: 'led-strip', model: 'strip', lightType: 'spot', classOutputCd: 1500, beamAngle: 150, innerAngle: 90, kelvinRange: [2700, 6500], defaultKelvin: 3000, rgb: true, sizeM: 4, softness: 0.95, watts: 58, led: strip({ length: 4, lights: 4 }), mount: { y: 2.6, pitch: 90 } }),
  led({ id: 'led-strip-desk', name: 'Under-desk strip 1.2 m', category: 'led-strip', model: 'strip', lightType: 'spot', classOutputCd: 360, beamAngle: 150, innerAngle: 90, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 1.2, softness: 0.9, watts: 17, color: '#7c4dff', led: strip({ length: 1.2, lights: 2 }), mount: { y: 0.72, pitch: -90 } }),
  led({ id: 'led-strip-wall', name: 'Wall wash strip 3 m', category: 'led-strip', model: 'strip', lightType: 'spot', classOutputCd: 1100, beamAngle: 150, innerAngle: 90, kelvinRange: [2700, 6500], defaultKelvin: 3500, rgb: true, sizeM: 3, softness: 0.9, watts: 43, led: strip({ length: 3, lights: 4 }), mount: { y: 1.2 } }),
  // ── RGB fixtures ──
  led({ id: 'rgb-tube', name: 'RGB pixel tube 1.2 m', category: 'rgb', model: 'strip', lightType: 'point', classOutputCd: 300, beamAngle: 180, innerAngle: 90, kelvinRange: [2000, 10000], defaultKelvin: 5600, rgb: true, sizeM: 1.2, softness: 0.9, watts: 36, led: strip({ length: 1.2, pixels: 16, lights: 2, profile: 'tube', width: 0.035 }), mount: { y: 1.5 } }),
  led({ id: 'rgb-panel', name: 'RGB LED panel 1x1', category: 'rgb', model: 'panel', lightType: 'spot', classOutputCd: 3000, beamAngle: 110, innerAngle: 60, kelvinRange: [2500, 10000], defaultKelvin: 5600, rgb: true, sizeM: 0.3, softness: 0.8, watts: 100 }),
  led({ id: 'rgb-bulb', name: 'RGB colour bulb (E27)', category: 'rgb', model: 'bulb', lightType: 'point', classOutputCd: 60, beamAngle: 180, innerAngle: 90, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 0.08, softness: 0.7, watts: 9, color: '#ff8a00', fx: { ...defaultFx('cycle'), speed: 0.15 }, mount: { y: 1.8 } }),
  led({ id: 'neon-sign', name: 'Neon sign (frame 60×40 cm)', category: 'rgb', model: 'neon-sign', lightType: 'point', classOutputCd: 90, beamAngle: 180, innerAngle: 90, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 0.6, softness: 1, watts: 12, color: '#ff2d6f', led: strip({ shape: 'rect', length: 0.6, height: 0.4, lights: 2, profile: 'neon', width: 0.012 }), mount: { y: 1.7 } }),
  led({ id: 'rgb-floor', name: 'RGB corner floor lamp 1.4 m', category: 'rgb', model: 'floor-bar', lightType: 'spot', classOutputCd: 250, beamAngle: 160, innerAngle: 100, kelvinRange: [2700, 6500], defaultKelvin: 4000, rgb: true, sizeM: 1.4, softness: 0.95, watts: 20, color: '#7c4dff', led: strip({ length: 1.3, vertical: true, pixels: 24, lights: 3, profile: 'bar', width: 0.03 }), fx: { ...defaultFx('gradient'), speed: 0.1 }, mount: { y: 0.75 } }),
  led({ id: 'rgb-wall', name: 'RGB wall light (hex tile)', category: 'rgb', model: 'hex-panel', lightType: 'spot', classOutputCd: 120, beamAngle: 150, innerAngle: 90, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 0.2, softness: 0.95, watts: 3, color: '#00d4ff', mount: { y: 1.6 } }),
  led({ id: 'rgb-backlight', name: 'TV backlight (loop 1.2×0.7 m)', category: 'rgb', model: 'strip', lightType: 'spot', classOutputCd: 700, beamAngle: 150, innerAngle: 90, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 1.2, softness: 0.95, watts: 15, color: '#00d4ff', led: strip({ shape: 'rect', length: 1.2, height: 0.68, pixels: 40, lights: 4 }), mount: { y: 1.1 } }),
  led({ id: 'rgb-accent', name: 'RGB accent uplight', category: 'rgb', model: 'accent', lightType: 'spot', classOutputCd: 450, beamAngle: 40, innerAngle: 20, kelvinRange: [2700, 6500], defaultKelvin: 4000, rgb: true, sizeM: 0.08, softness: 0.3, watts: 10, color: '#ff2d6f', mount: { y: 0.1, pitch: 70 } }),
  led({ id: 'rgb-gaming', name: 'Gaming RGB light bar 40 cm', category: 'rgb', model: 'floor-bar', lightType: 'spot', classOutputCd: 120, beamAngle: 160, innerAngle: 100, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 0.4, softness: 0.9, watts: 6, color: '#00ff9c', led: strip({ length: 0.36, vertical: true, pixels: 12, lights: 1, profile: 'bar', width: 0.03 }), fx: { ...defaultFx('rainbow'), speed: 0.5 }, mount: { y: 0.98 } }),
  // ── decorative ──
  led({ id: 'deco-sconce', name: 'Wall sconce', category: 'decor', model: 'sconce', lightType: 'point', classOutputCd: 60, beamAngle: 180, innerAngle: 90, kelvinRange: [2700, 2700], defaultKelvin: 2700, rgb: false, sizeM: 0.12, softness: 0.8, watts: 7, mount: { y: 1.8 } }),
  led({ id: 'deco-table', name: 'Table lamp', category: 'decor', model: 'table-lamp', lightType: 'point', classOutputCd: 50, beamAngle: 180, innerAngle: 90, kelvinRange: [2700, 2700], defaultKelvin: 2700, rgb: false, sizeM: 0.3, softness: 0.9, watts: 8, mount: { y: 0.32 } }),
  led({ id: 'deco-floor', name: 'Floor lamp', category: 'decor', model: 'floor-lamp', lightType: 'point', classOutputCd: 120, beamAngle: 180, innerAngle: 90, kelvinRange: [2700, 2700], defaultKelvin: 2700, rgb: false, sizeM: 0.4, softness: 0.9, watts: 12, mount: { y: 1.5 } }),
  led({ id: 'deco-pendant', name: 'Pendant lamp', category: 'decor', model: 'pendant', lightType: 'spot', classOutputCd: 250, beamAngle: 120, innerAngle: 70, kelvinRange: [2700, 3000], defaultKelvin: 2700, rgb: false, sizeM: 0.35, softness: 0.7, watts: 10, mount: { y: 2.1, pitch: -90 } }),
  led({ id: 'deco-ceiling', name: 'Ceiling lamp (flush)', category: 'decor', model: 'ceiling-lamp', lightType: 'spot', classOutputCd: 400, beamAngle: 150, innerAngle: 100, kelvinRange: [3000, 4000], defaultKelvin: 3000, rgb: false, sizeM: 0.4, softness: 0.95, watts: 18, mount: { y: 2.75, pitch: -90 } }),
  led({ id: 'deco-smart-bulb', name: 'Smart bulb (white + colour)', category: 'decor', model: 'bulb', lightType: 'point', classOutputCd: 80, beamAngle: 180, innerAngle: 90, kelvinRange: [2200, 6500], defaultKelvin: 2700, rgb: true, sizeM: 0.08, softness: 0.7, watts: 9, mount: { y: 1.8 } }),
  led({ id: 'deco-neon', name: 'Decorative neon ring 50 cm', category: 'decor', model: 'neon-sign', lightType: 'point', classOutputCd: 70, beamAngle: 180, innerAngle: 90, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 0.5, softness: 1, watts: 8, color: '#ffb800', led: strip({ shape: 'circle', length: 0.5, lights: 2, profile: 'neon', width: 0.014 }), mount: { y: 1.7 } }),
  led({ id: 'deco-ambient-bar', name: 'Ambient light bar 60 cm', category: 'decor', model: 'strip', lightType: 'spot', classOutputCd: 180, beamAngle: 150, innerAngle: 90, kelvinRange: [2700, 6500], defaultKelvin: 4000, rgb: true, sizeM: 0.6, softness: 0.9, watts: 8, color: '#ff8a00', led: strip({ length: 0.6, lights: 1, profile: 'bar', width: 0.028 }), fx: { ...defaultFx('breathing'), speed: 0.12, depth: 0.5 }, mount: { y: 0.9 } }),
  // ── stage & concert ── generic classes; outputs are typical class values, not product data
  stage({ id: 'stage-beam', name: 'Moving head beam 230 W', model: 'moving-beam', classOutputCd: 2000000, beamAngle: 3, innerAngle: 1.5, kelvinRange: [7500, 7500], defaultKelvin: 7500, rgb: true, sizeM: 0.12, softness: 0.02, watts: 230, head: { pan: 270, tilt: 135, pivot: 0.33 } }),
  stage({ id: 'stage-spot', name: 'Moving head spot 300 W LED', model: 'moving-spot', classOutputCd: 150000, beamAngle: 18, innerAngle: 12, kelvinRange: [7000, 7000], defaultKelvin: 7000, rgb: true, sizeM: 0.15, softness: 0.05, watts: 300, head: { pan: 270, tilt: 135, pivot: 0.38 } }),
  stage({ id: 'stage-hybrid', name: 'Moving head hybrid 350 W (beam/spot/wash)', model: 'moving-spot', classOutputCd: 600000, beamAngle: 8, innerAngle: 5, kelvinRange: [7500, 7500], defaultKelvin: 7500, rgb: true, sizeM: 0.16, softness: 0.04, watts: 350, head: { pan: 270, tilt: 135, pivot: 0.4 } }),
  stage({ id: 'stage-wash', name: 'Moving head wash 19×15 W RGBW', model: 'moving-wash', classOutputCd: 40000, beamAngle: 30, innerAngle: 15, kelvinRange: [2700, 8000], defaultKelvin: 6500, rgb: true, sizeM: 0.28, softness: 0.4, watts: 285, color: '#4f7dff', head: { pan: 270, tilt: 135, pivot: 0.3 } }),
  stage({ id: 'stage-mini', name: 'Mini moving head 60 W', model: 'moving-spot', classOutputCd: 15000, beamAngle: 15, innerAngle: 9, kelvinRange: null, defaultKelvin: 7000, rgb: true, sizeM: 0.08, softness: 0.05, watts: 60, color: '#ff2d6f', head: { pan: 270, tilt: 120, pivot: 0.2 } }),
  stage({ id: 'stage-bar', name: 'Moving LED bar 1 m (tilt only)', model: 'moving-bar', classOutputCd: 20000, beamAngle: 25, innerAngle: 10, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 1, softness: 0.3, watts: 200, color: '#00d4ff', head: { pan: 0, tilt: 100, pivot: 0.14 } }),
  stage({ id: 'stage-followspot', name: 'Followspot 1200 W (on stand)', model: 'followspot', classOutputCd: 400000, beamAngle: 10, innerAngle: 6, kelvinRange: [6000, 6000], defaultKelvin: 6000, rgb: false, sizeM: 0.22, softness: 0.05, watts: 1200, stand: true, mount: { y: 1.7 }, head: { pan: 180, tilt: 135, pivot: 0.22 } }),
  stage({ id: 'stage-par-led', name: 'LED PAR 18×12 W RGBW', model: 'par-can', classOutputCd: 8000, beamAngle: 25, innerAngle: 12, kelvinRange: [2700, 8000], defaultKelvin: 5600, rgb: true, sizeM: 0.2, softness: 0.25, watts: 216, color: '#ff3b6b', mount: { y: 0.18, pitch: 40 } }),
  stage({ id: 'stage-par64', name: 'PAR64 1 kW (medium flood)', model: 'par-can', classOutputCd: 125000, beamAngle: 24, innerAngle: 12, kelvinRange: [3200, 3200], defaultKelvin: 3200, rgb: false, sizeM: 0.21, softness: 0.2, watts: 1000, mount: { y: 0.18, pitch: 40 } }),
  stage({ id: 'stage-profile', name: 'Ellipsoidal profile 750 W (26°)', model: 'profile', classOutputCd: 60000, beamAngle: 26, innerAngle: 20, kelvinRange: [3200, 3200], defaultKelvin: 3200, rgb: false, sizeM: 0.16, softness: 0.03, watts: 750, stand: true }),
  stage({ id: 'stage-strobe', name: 'LED strobe panel', model: 'strobe', classOutputCd: 40000, beamAngle: 110, innerAngle: 60, kelvinRange: [6500, 6500], defaultKelvin: 6500, rgb: false, sizeM: 0.5, softness: 0.6, watts: 1000, mount: { y: 0.12, pitch: 25 } }),
  stage({ id: 'stage-blinder', name: 'Audience blinder 2-lite', model: 'blinder', classOutputCd: 30000, beamAngle: 70, innerAngle: 35, kelvinRange: [3000, 3000], defaultKelvin: 3000, rgb: false, sizeM: 0.5, softness: 0.4, watts: 1300, mount: { y: 0.3, pitch: 15 } }),
  stage({ id: 'stage-batten', name: 'LED batten 1 m RGB', model: 'batten', classOutputCd: 3000, beamAngle: 40, innerAngle: 20, kelvinRange: null, defaultKelvin: 6500, rgb: true, sizeM: 1, softness: 0.5, watts: 72, color: '#7c4dff', mount: { y: 0.08, pitch: 60 } }),
];

export function getFixture(id: string): Fixture {
  return FIXTURES.find((f) => f.id === id) ?? FIXTURES[0];
}
