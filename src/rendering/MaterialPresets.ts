import type { MaterialOverride } from '@/project/types';
import { defaultMaterial } from '@/project/defaults';

/** PBR starting points. Values are typical metallic/roughness settings, not measured BRDFs. */
export interface MaterialPreset {
  id: string;
  name: string;
  values: Partial<MaterialOverride>;
}

export const MATERIAL_PRESETS: MaterialPreset[] = [
  { id: 'matte-paint', name: 'Matte Paint', values: { baseColor: '#d8d4cc', metalness: 0, roughness: 0.85 } },
  { id: 'gloss-paint', name: 'Gloss Paint', values: { baseColor: '#b3202a', metalness: 0, roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.08 } },
  { id: 'car-paint', name: 'Car Paint (metallic)', values: { baseColor: '#1d3557', metalness: 0.7, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.05 } },
  { id: 'plastic', name: 'Plastic', values: { baseColor: '#e9e9e9', metalness: 0, roughness: 0.4 } },
  { id: 'rubber', name: 'Rubber', values: { baseColor: '#1a1a1a', metalness: 0, roughness: 0.95 } },
  { id: 'wood', name: 'Wood (varnished)', values: { baseColor: '#7a4e2d', metalness: 0, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.3 } },
  { id: 'fabric', name: 'Fabric', values: { baseColor: '#6b705c', metalness: 0, roughness: 1 } },
  { id: 'leather', name: 'Leather', values: { baseColor: '#5c3a21', metalness: 0, roughness: 0.6 } },
  { id: 'concrete', name: 'Concrete', values: { baseColor: '#8d8a84', metalness: 0, roughness: 0.92 } },
  { id: 'marble', name: 'Marble (polished)', values: { baseColor: '#ece9e4', metalness: 0, roughness: 0.15, clearcoat: 0.5 } },
  { id: 'steel', name: 'Brushed Steel', values: { baseColor: '#a7abb0', metalness: 1, roughness: 0.35 } },
  { id: 'chrome', name: 'Chrome', values: { baseColor: '#e8eaee', metalness: 1, roughness: 0.05 } },
  { id: 'aluminium', name: 'Aluminium', values: { baseColor: '#c9ccd0', metalness: 1, roughness: 0.25 } },
  { id: 'gold', name: 'Gold', values: { baseColor: '#e5b54a', metalness: 1, roughness: 0.2 } },
  { id: 'copper', name: 'Copper', values: { baseColor: '#c46f43', metalness: 1, roughness: 0.3 } },
  { id: 'glass', name: 'Glass', values: { baseColor: '#cfe3ee', metalness: 0, roughness: 0.03, opacity: 0.25, transmission: 0.9, ior: 1.5 } },
  { id: 'frosted', name: 'Frosted Glass', values: { baseColor: '#e2ecf1', metalness: 0, roughness: 0.4, opacity: 0.55 } },
  { id: 'emissive', name: 'Emissive / Screen', values: { baseColor: '#111111', emissive: '#bfe3ff', emissiveIntensity: 3, roughness: 0.3 } },
  { id: 'neon', name: 'Neon Tube', values: { baseColor: '#ff2bd6', emissive: '#ff2bd6', emissiveIntensity: 6, roughness: 0.3 } },
  { id: 'chroma-green', name: 'Chroma Green', values: { baseColor: '#22b14c', metalness: 0, roughness: 0.95 } }
];

export function presetMaterial(id: string): MaterialOverride {
  const p = MATERIAL_PRESETS.find((m) => m.id === id);
  return { ...defaultMaterial(), ...(p?.values ?? {}), presetId: id };
}
