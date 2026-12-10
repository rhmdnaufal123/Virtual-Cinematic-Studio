import { Entity, type StandardMaterial } from 'playcanvas';
import type { Kit } from '@/engine/Kit';
import type { LightData } from '@/project/types';
import { getFixture } from './Fixtures';

/**
 * Visible fixture model for a light object. The beam points along the object's local −Z (same
 * convention as cameras); the engine light component is on a child rotated so the engine's
 * −Y spot direction matches. `glow` is the light's own emissive material (the view animates its
 * colour and level); strip / tube / neon emitters are built by the view from `data.led`.
 */
export function buildFixture(kit: Kit, parent: Entity, data: LightData, glow: StandardMaterial): Entity {
  const k = kit;
  const root = new Entity('fixture');
  parent.addChild(root);
  const f = getFixture(data.fixtureId);
  const black = k.mat({ color: '#1a1b1d', roughness: 0.5, metalness: 0.3 });
  const s = Math.max(0.1, data.sizeM);
  const led = data.led;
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
      k.part(root, 'sphere', { pos: [0, 0, 0], size: [s, s, s], mat: glow, shadows: false });
      if (f.model === 'bulb' && f.category !== 'studio') k.part(root, 'cylinder', { pos: [0, s * 0.62, 0], size: [s * 0.45, s * 0.4, s * 0.45], mat: k.mat({ color: '#c9c9c9', metalness: 0.9, roughness: 0.4 }) });
      break;
    case 'strip':
      break; // the swept emitter is the whole fixture
    case 'neon-sign': {
      // clear acrylic backing board behind the neon tube
      const L = led?.length ?? s;
      const H = led?.shape === 'circle' ? L : (led?.height ?? s);
      const acrylic = k.mat({ color: '#d8e6ee', roughness: 0.1, opacity: 0.22 });
      if (led?.shape === 'circle') k.part(root, 'cylinder', { pos: [0, 0, 0.012], rot: [90, 0, 0], size: [L + 0.08, 0.006, L + 0.08], mat: acrylic, shadows: false });
      else k.part(root, 'box', { pos: [0, 0, 0.012], size: [L + 0.08, H + 0.08, 0.006], mat: acrylic, shadows: false });
      break;
    }
    case 'floor-bar': {
      // vertical light bar: housing behind the diffuser, round weighted base under it
      const L = led?.length ?? s;
      const w = led?.width ?? 0.03;
      const white = k.mat({ color: '#e9e9ea', roughness: 0.45, metalness: 0.1 });
      k.part(root, 'box', { pos: [0, 0, w * 0.75], size: [w * 1.3, L + 0.02, w * 0.9], mat: white });
      const big = L > 0.8;
      k.part(root, 'cylinder', { pos: [0, -L / 2 - (big ? 0.06 : 0.03), w * 0.4], size: big ? [0.26, 0.025, 0.26] : [0.1, 0.02, 0.1], mat: white });
      if (big) k.part(root, 'cylinder', { pos: [0, -L / 2 - 0.03, w * 0.6], size: [0.02, 0.06, 0.02], mat: black });
      break;
    }
    case 'hex-panel': {
      // hexagon = three rotated bars; dark back plate, glowing face toward −Z
      for (let i = 0; i < 3; i++) {
        k.part(root, 'box', { pos: [0, 0, 0.012], rot: [0, 0, i * 60], size: [s, s * 0.577, 0.02], mat: k.mat({ color: '#202124', roughness: 0.6 }) });
        k.part(root, 'box', { pos: [0, 0, -0.0], rot: [0, 0, i * 60], size: [s * 0.94, s * 0.94 * 0.577, 0.006], mat: glow, shadows: false });
      }
      break;
    }
    case 'accent': {
      const d = Math.max(0.06, s);
      k.part(root, 'cylinder', { pos: [0, 0, 0.06], rot: [90, 0, 0], size: [d * 1.2, 0.12, d * 1.2], mat: black });
      k.part(root, 'cylinder', { pos: [0, 0, -0.002], rot: [90, 0, 0], size: [d, 0.006, d], mat: glow, shadows: false });
      break;
    }
    case 'sconce': {
      const brass = k.mat({ color: '#b08d57', metalness: 1, roughness: 0.35 });
      k.part(root, 'box', { pos: [0, 0, 0.1], size: [0.08, 0.16, 0.015], mat: brass });
      k.part(root, 'cylinder', { pos: [0, 0, 0.055], rot: [90, 0, 0], size: [0.015, 0.09, 0.015], mat: brass });
      k.part(root, 'cylinder', { pos: [0, 0.02, 0], size: [0.14, 0.12, 0.14], mat: k.mat({ color: '#f3ead8', roughness: 0.9, opacity: 0.85, twoSided: true }), shadows: false });
      k.part(root, 'sphere', { pos: [0, 0, 0], size: [0.06, 0.06, 0.06], mat: glow, shadows: false });
      break;
    }
    case 'table-lamp':
    case 'floor-lamp': {
      const table = f.model === 'table-lamp';
      const h = f.mount?.y ?? (table ? 0.32 : 1.5);
      const shadeD = table ? 0.3 : 0.42;
      const shadeH = table ? 0.22 : 0.3;
      const base = k.mat({ color: table ? '#3b3f46' : '#2a2a2c', metalness: table ? 0.2 : 0.8, roughness: 0.4 });
      k.part(root, 'cylinder', { pos: [0, -h + 0.012, 0], size: [table ? 0.16 : 0.32, 0.024, table ? 0.16 : 0.32], mat: base });
      k.part(root, 'cylinder', { pos: [0, (-h + 0.02 - 0.04) / 2, 0], size: [table ? 0.025 : 0.022, Math.max(0.05, h - 0.06), table ? 0.025 : 0.022], mat: base });
      k.part(root, 'cylinder', { pos: [0, 0.03, 0], size: [shadeD, shadeH, shadeD], mat: k.mat({ color: '#efe6d2', roughness: 0.95, opacity: 0.88, twoSided: true }), shadows: false });
      k.part(root, 'sphere', { pos: [0, 0, 0], size: [0.07, 0.07, 0.07], mat: glow, shadows: false });
      break;
    }
    case 'pendant': {
      // hangs from the ceiling: the light points down (−Z), so +Z is up toward the cord
      const shade = k.mat({ color: '#2b2d31', metalness: 0.6, roughness: 0.35, twoSided: true });
      k.part(root, 'cone', { pos: [0, 0, 0.07], rot: [90, 0, 0], size: [s, 0.2, s], mat: shade });
      k.part(root, 'cylinder', { pos: [0, 0, 0.55], rot: [90, 0, 0], size: [0.008, 0.8, 0.008], mat: black });
      k.part(root, 'sphere', { pos: [0, 0, 0.01], size: [0.08, 0.08, 0.08], mat: glow, shadows: false });
      break;
    }
    case 'ceiling-lamp': {
      k.part(root, 'cylinder', { pos: [0, 0, 0.035], rot: [90, 0, 0], size: [s, 0.06, s], mat: k.mat({ color: '#f1f1f1', roughness: 0.5 }) });
      k.part(root, 'cylinder', { pos: [0, 0, -0.0], rot: [90, 0, 0], size: [s * 0.94, 0.012, s * 0.94], mat: glow, shadows: false });
      break;
    }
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
