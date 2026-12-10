import { Entity } from 'playcanvas';
import type { Kit } from '@/engine/Kit';
import type { LightData } from '@/project/types';
import { getFixture } from './Fixtures';

/**
 * Visible fixture model for a light object. The beam points along the object's local −Z (same
 * convention as cameras); the engine light component is on a child rotated so the engine's
 * −Y spot direction matches. Stand reaches the ground when `height` is given.
 */
export function buildFixture(kit: Kit, parent: Entity, data: LightData, emissiveColor: string): Entity {
  const k = kit;
  const root = new Entity('fixture');
  parent.addChild(root);
  const f = getFixture(data.fixtureId);
  const black = k.mat({ color: '#1a1b1d', roughness: 0.5, metalness: 0.3 });
  const glow = k.mat({ color: '#ffffff', emissive: emissiveColor, emissiveIntensity: 2 + data.dimmer * 4, roughness: 0.3 });
  const s = Math.max(0.1, data.sizeM);
  switch (f.model) {
    case 'panel':
    case 'softbox':
      if (f.model === 'softbox') {
        k.part(root, 'cone', { pos: [0, 0, 0.18], rot: [-90, 0, 0], size: [s, 0.36, s], mat: black });
        k.part(root, 'box', { pos: [0, 0, 0.0], size: [s * 0.98, s * 0.98, 0.01], mat: glow, shadows: false });
      } else {
        k.part(root, 'box', { pos: [0, 0, 0.04], size: [s * 1.05, s * 0.55, 0.07], mat: black });
        k.part(root, 'box', { pos: [0, 0, 0.0], size: [s * 0.98, s * 0.5, 0.01], mat: glow, shadows: false });
      }
      break;
    case 'tube':
      k.part(root, 'cylinder', { pos: [0, 0, 0], rot: [0, 0, 90], size: [0.04, s, 0.04], mat: glow, shadows: false });
      break;
    case 'lantern':
    case 'bulb':
    case 'practical':
      k.part(root, 'sphere', { pos: [0, 0, 0], size: [s, s, s], mat: k.mat({ color: '#ffffff', emissive: emissiveColor, emissiveIntensity: 1.5 + data.dimmer * 3, opacity: 0.95 }), shadows: false });
      break;
    case 'ring':
      k.part(root, 'torus', { pos: [0, 0, 0], rot: [90, 0, 0], size: [s, s, s * 0.6], mat: glow, shadows: false });
      break;
    case 'beauty-dish':
      k.part(root, 'cone', { pos: [0, 0, 0.12], rot: [-90, 0, 0], size: [s, 0.22, s], mat: k.mat({ color: '#e8e8e8', metalness: 0.8, roughness: 0.3, twoSided: true }) });
      k.part(root, 'cylinder', { pos: [0, 0, -0.02], rot: [90, 0, 0], size: [s * 0.25, 0.02, s * 0.25], mat: glow, shadows: false });
      break;
    case 'sun':
      k.part(root, 'sphere', { pos: [0, 0, 0], size: [0.4, 0.4, 0.4], mat: k.mat({ color: '#ffd27a', emissive: '#ffcc55', emissiveIntensity: 3 }), shadows: false });
      for (let i = 0; i < 8; i++) k.part(root, 'box', { pos: [0, 0, 0], rot: [0, 0, i * 45], size: [0.04, 0.8, 0.04], mat: k.mat({ color: '#ffd27a', emissive: '#ffcc55', emissiveIntensity: 2 }), shadows: false });
      k.part(root, 'cylinder', { pos: [0, 0, -0.6], rot: [90, 0, 0], size: [0.04, 1.2, 0.04], mat: k.mat({ color: '#ffd27a', emissive: '#ffcc55', emissiveIntensity: 2 }), shadows: false });
      return root;
    case 'fresnel':
    case 'hmi':
    case 'cob':
    default: {
      const len = f.model === 'cob' ? 0.32 : 0.26;
      const dia = f.model === 'hmi' ? 0.34 : 0.26;
      k.part(root, 'cylinder', { pos: [0, 0, len / 2], rot: [90, 0, 0], size: [dia, len, dia], mat: black });
      if (f.model === 'cob') k.part(root, 'cone', { pos: [0, 0, -0.08], rot: [90, 0, 0], size: [dia * 1.5, 0.18, dia * 1.5], mat: k.mat({ color: '#d0d0d0', metalness: 1, roughness: 0.2, twoSided: true }) });
      k.part(root, 'cylinder', { pos: [0, 0, -0.005], rot: [90, 0, 0], size: [dia * 0.9, 0.01, dia * 0.9], mat: glow, shadows: false });
      // barn doors
      if (f.model !== 'cob') for (let i = 0; i < 4; i++) {
        const d = k.part(root, 'box', { pos: [0, 0, -0.05], rot: [0, 0, i * 90], size: [dia, 0.004, 0.12], mat: black });
        d.translateLocal(0, dia / 2 + 0.03, 0);
        d.rotateLocal(-30, 0, 0);
      }
    }
  }
  return root;
}

/** Light stand under a fixture, built in a yaw-only frame at the light position. */
export function buildLightStand(kit: Kit, parent: Entity, height: number): Entity {
  const k = kit;
  const root = new Entity('stand');
  parent.addChild(root);
  if (height < 0.5) return root;
  const metal = k.mat({ color: '#8d9196', metalness: 1, roughness: 0.35 });
  const black = k.mat({ color: '#1a1b1d', roughness: 0.5, metalness: 0.3 });
  k.part(root, 'box', { pos: [0, -0.2, 0], size: [0.03, 0.14, 0.03], mat: metal });
  k.part(root, 'cylinder', { pos: [0, (-0.25 - height) / 2, 0], size: [0.035, Math.max(0.05, height - 0.25), 0.035], mat: metal });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    k.strut(root, [0, -height + 0.6, 0], [Math.sin(a) * 0.45, -height, Math.cos(a) * 0.45], 0.022, black);
  }
  return root;
}
