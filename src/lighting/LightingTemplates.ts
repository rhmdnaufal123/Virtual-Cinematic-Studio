import type { SceneObject, Vec3T } from '@/project/types';
import { newLight } from '@/project/Builders';

/**
 * Classic lighting setups, placed relative to a subject and the camera. Angles are measured
 * around the subject from the camera axis (0° = at the camera, +90° = camera-left side,
 * 180° = behind the subject). Outputs use the generic fixture-class defaults and dimmers.
 */
interface LightSpec {
  role: string;
  fixture: string;
  angle: number;
  distance: number;
  height: number;
  dimmer: number;
  kelvin?: number;
  color?: string;
  aimHeight?: number;
  outer?: number;
}

export interface LightingTemplate {
  id: string;
  name: string;
  description: string;
  /** Suggested environment mood (dynamic sky time of day) — optional. */
  timeOfDay?: number;
  lights: LightSpec[];
}

export const LIGHTING_TEMPLATES: LightingTemplate[] = [
  {
    id: 'three-point',
    name: 'Three-Point',
    description: 'Key 45° off-axis, soft fill opposite at lower level, back/rim light behind the subject.',
    lights: [
      { role: 'Key', fixture: 'aputure-ls600d', angle: 45, distance: 3, height: 2.3, dimmer: 0.6 },
      { role: 'Fill', fixture: 'generic-softbox', angle: -40, distance: 3, height: 1.8, dimmer: 0.35 },
      { role: 'Back', fixture: 'arri-l10', angle: 160, distance: 3, height: 2.8, dimmer: 0.6 }
    ]
  },
  {
    id: 'studio-softbox',
    name: 'Studio Softbox',
    description: 'Large softbox key close to camera-side, second softbox as fill, soft background light — clean commercial portrait.',
    lights: [
      { role: 'Softbox key', fixture: 'generic-softbox', angle: 35, distance: 2.2, height: 2.1, dimmer: 0.8 },
      { role: 'Softbox fill', fixture: 'generic-softbox', angle: -45, distance: 2.6, height: 1.8, dimmer: 0.35 },
      { role: 'Background', fixture: 'generic-led-panel', angle: 180, distance: 2.5, height: 1.2, dimmer: 0.3, aimHeight: 1.4 }
    ]
  },
  {
    id: 'rim',
    name: 'Rim Lighting',
    description: 'Two hard back-lights either side behind the subject outline the silhouette; a very low front fill keeps the face readable.',
    lights: [
      { role: 'Rim left', fixture: 'arri-l10', angle: 145, distance: 2.6, height: 2.4, dimmer: 0.8 },
      { role: 'Rim right', fixture: 'arri-l10', angle: -145, distance: 2.6, height: 2.4, dimmer: 0.8 },
      { role: 'Front fill', fixture: 'generic-led-panel', angle: 0, distance: 3, height: 1.7, dimmer: 0.08 }
    ]
  },
  {
    id: 'product',
    name: 'Product Lighting',
    description: 'Overhead softbox, two side strip-like softboxes for edge highlights and a low front fill — even, glossy product look.',
    lights: [
      { role: 'Top softbox', fixture: 'generic-softbox', angle: 0, distance: 0.6, height: 2.6, dimmer: 0.6, aimHeight: 0.8 },
      { role: 'Strip left', fixture: 'generic-tube', angle: 70, distance: 1.6, height: 1.4, dimmer: 0.7 },
      { role: 'Strip right', fixture: 'generic-tube', angle: -70, distance: 1.6, height: 1.4, dimmer: 0.7 },
      { role: 'Front fill', fixture: 'generic-led-panel', angle: 5, distance: 2.4, height: 1.1, dimmer: 0.2, aimHeight: 0.9 }
    ]
  },
  {
    id: 'rembrandt',
    name: 'Rembrandt',
    description: 'High key light ~45° to the side producing a triangle of light on the shadow cheek, minimal fill.',
    lights: [
      { role: 'Key', fixture: 'generic-softbox', angle: 50, distance: 2.5, height: 2.6, dimmer: 0.9 },
      { role: 'Fill (bounce)', fixture: 'generic-led-panel', angle: -45, distance: 3, height: 1.5, dimmer: 0.12 }
    ]
  },
  {
    id: 'butterfly',
    name: 'Butterfly / Paramount',
    description: 'Key directly in front and above the camera, casting a small shadow under the nose; fill from below.',
    lights: [
      { role: 'Key', fixture: 'generic-beauty', angle: 0, distance: 2, height: 2.6, dimmer: 0.8 },
      { role: 'Fill (below)', fixture: 'generic-led-panel', angle: 0, distance: 1.5, height: 0.9, dimmer: 0.2 }
    ]
  },
  {
    id: 'split',
    name: 'Split',
    description: 'Key at 90° lighting exactly half the face.',
    lights: [{ role: 'Key', fixture: 'arri-l10', angle: 90, distance: 2.5, height: 1.8, dimmer: 0.7 }]
  },
  {
    id: 'loop',
    name: 'Loop',
    description: 'Key 30–40° off-axis slightly above eye line; nose shadow loops toward the cheek.',
    lights: [
      { role: 'Key', fixture: 'generic-softbox', angle: 35, distance: 2.5, height: 2.2, dimmer: 0.8 },
      { role: 'Fill', fixture: 'generic-led-panel', angle: -30, distance: 3, height: 1.7, dimmer: 0.2 },
      { role: 'Hair', fixture: 'generic-fresnel', angle: 180, distance: 2.5, height: 3, dimmer: 0.3 }
    ]
  },
  {
    id: 'high-key',
    name: 'High Key',
    description: 'Bright, low-contrast: large soft key and fill, background lights.',
    lights: [
      { role: 'Key', fixture: 'arri-skypanel-s60', angle: 25, distance: 2.5, height: 2.2, dimmer: 1 },
      { role: 'Fill', fixture: 'arri-skypanel-s60', angle: -25, distance: 2.5, height: 2.2, dimmer: 0.8 },
      { role: 'Background L', fixture: 'generic-led-panel', angle: 150, distance: 3.5, height: 2, dimmer: 1, aimHeight: 0.8 },
      { role: 'Background R', fixture: 'generic-led-panel', angle: -150, distance: 3.5, height: 2, dimmer: 1, aimHeight: 0.8 }
    ]
  },
  {
    id: 'low-key',
    name: 'Low Key',
    description: 'Single hard side key, deep shadows, subtle rim.',
    lights: [
      { role: 'Key', fixture: 'arri-l10', angle: 70, distance: 3, height: 2.4, dimmer: 0.5, outer: 30 },
      { role: 'Rim', fixture: 'generic-fresnel', angle: -150, distance: 3, height: 2.5, dimmer: 0.35 }
    ]
  },
  {
    id: 'noir',
    name: 'Film Noir',
    description: 'Hard narrow key from high side, strong contrast, cool rim.',
    lights: [
      { role: 'Key (hard)', fixture: 'generic-fresnel', angle: 60, distance: 3.5, height: 3.2, dimmer: 0.9, kelvin: 3200, outer: 22 },
      { role: 'Rim', fixture: 'arri-orbiter', angle: -160, distance: 3, height: 2.8, dimmer: 0.4, kelvin: 6500 }
    ]
  },
  {
    id: 'silhouette',
    name: 'Silhouette',
    description: 'Only the background is lit; the subject is a dark shape.',
    lights: [
      { role: 'Background wash', fixture: 'arri-skypanel-s60', angle: 180, distance: 4, height: 2.5, dimmer: 1, aimHeight: 0.2 },
      { role: 'Background wash 2', fixture: 'arri-skypanel-s60', angle: 165, distance: 5, height: 2.5, dimmer: 1, aimHeight: 0.2 }
    ]
  },
  {
    id: 'horror',
    name: 'Horror (Under-light)',
    description: 'Key from below, cold rim, very low ambient.',
    lights: [
      { role: 'Under key', fixture: 'generic-led-panel', angle: 15, distance: 1.4, height: 0.4, dimmer: 0.5, kelvin: 4300 },
      { role: 'Cold rim', fixture: 'arri-orbiter', angle: 170, distance: 3, height: 2.6, dimmer: 0.5, color: '#7fb2ff' }
    ]
  },
  {
    id: 'interview',
    name: 'Interview (2-camera)',
    description: 'Soft key off the interviewer side, negative fill side, kicker and practical-warm background.',
    lights: [
      { role: 'Key', fixture: 'arri-skypanel-s60', angle: 40, distance: 2.2, height: 2.1, dimmer: 0.6 },
      { role: 'Kicker', fixture: 'kinoflo-select', angle: -140, distance: 2.5, height: 2.2, dimmer: 0.5 },
      { role: 'Background warm', fixture: 'generic-fresnel', angle: 175, distance: 3.5, height: 1.8, dimmer: 0.25, kelvin: 2700, aimHeight: 1.2 }
    ]
  },
  {
    id: 'golden-hour',
    name: 'Golden Hour',
    description: 'Low warm sun back-light (set via sky) with a soft bounce on the face.',
    timeOfDay: 18.2,
    lights: [{ role: 'Bounce', fixture: 'generic-softbox', angle: 20, distance: 2.5, height: 1.8, dimmer: 0.25, kelvin: 3800 }]
  },
  {
    id: 'night-street',
    name: 'Night Street',
    description: 'Sodium-vapour top light plus cool moon-light rim.',
    timeOfDay: 22,
    lights: [
      { role: 'Street lamp', fixture: 'generic-tungsten', angle: 60, distance: 3, height: 5, dimmer: 0.5, kelvin: 2000 },
      { role: 'Moon rim', fixture: 'generic-hmi', angle: -160, distance: 8, height: 6, dimmer: 0.15, color: '#9bbcff' }
    ]
  },
  {
    id: 'scifi-neon',
    name: 'Sci-Fi Neon',
    description: 'Magenta and cyan split rims with a dim cool key.',
    lights: [
      { role: 'Cyan rim', fixture: 'generic-tube', angle: 120, distance: 1.8, height: 1.7, dimmer: 1, color: '#20d4ff' },
      { role: 'Magenta rim', fixture: 'generic-tube', angle: -120, distance: 1.8, height: 1.7, dimmer: 1, color: '#ff2bd6' },
      { role: 'Key', fixture: 'arri-orbiter', angle: 20, distance: 3, height: 2.2, dimmer: 0.2, kelvin: 7500 }
    ]
  },
  {
    id: 'window',
    name: 'Natural Window Light',
    description: 'Large daylight source from the side (window) with a bounce fill.',
    lights: [
      { role: 'Window', fixture: 'arri-skypanel-s60', angle: 80, distance: 2.5, height: 2, dimmer: 1, kelvin: 6000 },
      { role: 'Bounce', fixture: 'generic-led-panel', angle: -60, distance: 2.5, height: 1.5, dimmer: 0.15, kelvin: 5600 }
    ]
  }
];

/**
 * Builds the template's lights around `subject` (ground position) as seen from `cameraPos`.
 * Returns the new light objects (not added to the scene) parented under a group if given.
 */
export function buildLightingTemplate(t: LightingTemplate, subject: Vec3T, cameraPos: Vec3T, headHeight = 1.6): SceneObject[] {
  let fx = cameraPos[0] - subject[0];
  let fz = cameraPos[2] - subject[2];
  const fl = Math.hypot(fx, fz) || 1;
  fx /= fl;
  fz /= fl;
  const out: SceneObject[] = [];
  for (const l of t.lights) {
    const a = (l.angle * Math.PI) / 180;
    // rotate camera direction around +Y; +angle = camera-left
    const dx = fx * Math.cos(a) - fz * Math.sin(a);
    const dz = fx * Math.sin(a) + fz * Math.cos(a);
    const pos: Vec3T = [round(subject[0] + dx * l.distance), round(subject[1] + l.height), round(subject[2] + dz * l.distance)];
    const target: Vec3T = [subject[0], subject[1] + (l.aimHeight ?? headHeight), subject[2]];
    const over: Parameters<typeof newLight>[4] = { dimmer: l.dimmer };
    if (l.kelvin) {
      over.useKelvin = true;
      over.kelvin = l.kelvin;
    }
    if (l.color) {
      over.useKelvin = false;
      over.color = l.color;
    }
    if (l.outer) {
      over.outerCone = l.outer;
      over.innerCone = l.outer * 0.5;
    }
    out.push(newLight(l.fixture, pos, target, `${t.name} – ${l.role}`, over));
  }
  return out;
}

function round(v: number) {
  return Math.round(v * 100) / 100;
}
