import type { LightType } from '@/project/types';

/**
 * Lighting fixture presets.
 *
 * Product names are linked to the manufacturer's page. Photometric output is NOT taken from
 * manufacturer data in this build: each fixture uses a generic output for its class
 * (`classOutputCd`), shown in the UI as "class default". Users can type measured / published
 * values into the inspector (candela or lux @ distance).
 */
export type FixtureModel = 'panel' | 'cob' | 'fresnel' | 'tube' | 'softbox' | 'lantern' | 'beauty-dish' | 'ring' | 'hmi' | 'sun' | 'bulb' | 'practical';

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
}

const mk = (f: Fixture) => f;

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
  mk({ id: 'generic-hmi', name: 'HMI 1.8kW Par', manufacturer: null, productUrl: null, lightType: 'spot', model: 'hmi', classOutputCd: 150000, beamAngle: 40, innerAngle: 15, kelvinRange: [5600, 6000], defaultKelvin: 5600, rgb: false, sizeM: 0.35, softness: 0.2 }),
  mk({ id: 'generic-fresnel', name: 'Tungsten Fresnel 1kW', manufacturer: null, productUrl: null, lightType: 'spot', model: 'fresnel', classOutputCd: 20000, beamAngle: 45, innerAngle: 15, kelvinRange: [3200, 3200], defaultKelvin: 3200, rgb: false, sizeM: 0.25, softness: 0.25 }),
  mk({ id: 'generic-tungsten', name: 'Tungsten Open Face 2kW', manufacturer: null, productUrl: null, lightType: 'spot', model: 'fresnel', classOutputCd: 30000, beamAngle: 70, innerAngle: 35, kelvinRange: [3200, 3200], defaultKelvin: 3200, rgb: false, sizeM: 0.25, softness: 0.2 }),
  mk({ id: 'generic-led-panel', name: 'LED Panel 1x1', manufacturer: null, productUrl: null, lightType: 'spot', model: 'panel', classOutputCd: 3000, beamAngle: 110, innerAngle: 60, kelvinRange: [3200, 5600], defaultKelvin: 5600, rgb: false, sizeM: 0.3, softness: 0.8 }),
  mk({ id: 'generic-tube', name: 'LED Tube 4ft', manufacturer: null, productUrl: null, lightType: 'point', model: 'tube', classOutputCd: 300, beamAngle: 180, innerAngle: 90, kelvinRange: [2000, 10000], defaultKelvin: 5600, rgb: true, sizeM: 1.2, softness: 0.9 }),
  mk({ id: 'generic-softbox', name: 'Softbox 90cm', manufacturer: null, productUrl: null, lightType: 'spot', model: 'softbox', classOutputCd: 8000, beamAngle: 110, innerAngle: 50, kelvinRange: null, defaultKelvin: 5600, rgb: false, sizeM: 0.9, softness: 1 }),
  mk({ id: 'generic-lantern', name: 'Lantern / China Ball', manufacturer: null, productUrl: null, lightType: 'point', model: 'lantern', classOutputCd: 1500, beamAngle: 180, innerAngle: 90, kelvinRange: null, defaultKelvin: 3200, rgb: false, sizeM: 0.6, softness: 1 }),
  mk({ id: 'generic-beauty', name: 'Beauty Dish', manufacturer: null, productUrl: null, lightType: 'spot', model: 'beauty-dish', classOutputCd: 6000, beamAngle: 70, innerAngle: 40, kelvinRange: null, defaultKelvin: 5600, rgb: false, sizeM: 0.55, softness: 0.6 }),
  mk({ id: 'generic-ring', name: 'Ring Light 18"', manufacturer: null, productUrl: null, lightType: 'spot', model: 'ring', classOutputCd: 1200, beamAngle: 90, innerAngle: 50, kelvinRange: [3200, 5600], defaultKelvin: 5600, rgb: false, sizeM: 0.45, softness: 0.8 }),
  mk({ id: 'generic-bulb', name: 'Practical Bulb 60W-eq', manufacturer: null, productUrl: null, lightType: 'point', model: 'bulb', classOutputCd: 70, beamAngle: 180, innerAngle: 90, kelvinRange: [2700, 2700], defaultKelvin: 2700, rgb: false, sizeM: 0.06, softness: 0.3 }),
  mk({ id: 'sun', name: 'Sun / Moon (Directional)', manufacturer: null, productUrl: null, lightType: 'directional', model: 'sun', classOutputCd: 100000, beamAngle: 0, innerAngle: 0, kelvinRange: null, defaultKelvin: 5600, rgb: false, sizeM: 0, softness: 0.15 })
];

export function getFixture(id: string): Fixture {
  return FIXTURES.find((f) => f.id === id) ?? FIXTURES[0];
}
