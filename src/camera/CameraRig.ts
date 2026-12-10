import { Entity } from 'playcanvas';
import type { Kit } from '@/engine/Kit';
import type { CameraData, RigType } from '@/project/types';
import { getCamera } from './CameraDatabase';
import { getLens } from './LensDatabase';

/**
 * Builds the visible 3D camera package (body + lens + accessories) and the support rig.
 * The camera optical axis is the entity's −Z (PlayCanvas camera convention); the sensor plane is
 * at the entity origin. The rig is built in a yaw-only frame and reaches the ground.
 */

export const RIG_LABELS: Record<RigType, string> = {
  tripod: 'Tripod',
  dolly: 'Dolly',
  slider: 'Slider',
  jib: 'Jib',
  crane: 'Crane',
  steadicam: 'Steadicam',
  gimbal: 'Gimbal',
  drone: 'Drone',
  vehicle: 'Vehicle Mount',
  shoulder: 'Shoulder Rig',
  handheld: 'Handheld'
};

export function buildCameraBody(kit: Kit, parent: Entity, data: CameraData): Entity {
  const root = new Entity('camera-body');
  parent.addChild(root);
  const body = getCamera(data.bodyId);
  const lens = getLens(data.lensId);
  const k = kit;
  const big = body.category === 'digital-cinema' || body.category === 'cinema' || body.category === 'virtual';
  const isRed = body.manufacturer.startsWith('RED');
  const bodyColor = body.manufacturer === 'ARRI' ? '#3a3d42' : isRed ? '#1d1d1f' : body.manufacturer === 'Sony' && big ? '#2c2d30' : '#1b1c1e';
  const mBody = k.mat({ color: bodyColor, roughness: 0.55, metalness: 0.35 });
  const mDark = k.mat({ color: '#111214', roughness: 0.5 });
  const mMetal = k.mat({ color: '#9a9ea3', metalness: 1, roughness: 0.3 });
  const accent = k.mat({ color: data.color, roughness: 0.4, emissive: data.color, emissiveIntensity: 0.25 });

  const [bw, bh, bd] = big ? (isRed && body.model.includes('KOMODO') ? [0.1, 0.1, 0.11] : [0.135, 0.15, 0.2]) : [0.13, 0.095, 0.075];
  // body sits behind the sensor plane (sensor at z=0, body extends toward +Z)
  k.part(root, 'rbox', { pos: [0, 0, bd / 2 - 0.01], size: [bw, bh, bd], mat: mBody });
  k.part(root, 'box', { pos: [-bw / 2 - 0.002, 0.0, bd / 2], size: [0.004, bh * 0.6, bd * 0.6], mat: accent, shadows: false });
  // lens mount
  k.part(root, 'cylinder', { pos: [0, 0, -0.012], rot: [90, 0, 0], size: [0.068, 0.024, 0.068], mat: mMetal });
  // lens: length grows with focal length, diameter from front diameter or class
  const focal = data.settings.focalLengthMm;
  const zoom = lens.focalMinMm !== lens.focalMaxMm;
  const lenLen = Math.min(0.32, (zoom ? 0.2 : 0.09) + focal * 0.0006 + (lens.anamorphicSqueeze > 1 ? 0.06 : 0));
  const lensDia = (lens.frontDiameterMm ?? (big ? 95 : 72)) / 1000;
  const lensE = new Entity('lens');
  root.addChild(lensE);
  k.part(lensE, 'cylinder', { pos: [0, 0, -0.024 - lenLen / 2], rot: [90, 0, 0], size: [lensDia * 0.82, lenLen, lensDia * 0.82], mat: mDark });
  k.part(lensE, 'cylinder', { pos: [0, 0, -0.024 - lenLen + 0.01], rot: [90, 0, 0], size: [lensDia, 0.03, lensDia], mat: mDark });
  for (let i = 0; i < 3; i++) k.part(lensE, 'cylinder', { pos: [0, 0, -0.04 - i * (lenLen / 3.3)], rot: [90, 0, 0], size: [lensDia * 0.86, 0.012, lensDia * 0.86], mat: i === 1 ? accent : mMetal });
  k.part(lensE, 'cylinder', { pos: [0, 0, -0.025 - lenLen - 0.001], rot: [90, 0, 0], size: [lensDia * 0.7, 0.002, lensDia * 0.7], mat: k.mat({ color: '#203040', metalness: 0.4, roughness: 0.05 }), shadows: false });
  const front = -0.024 - lenLen;
  if (data.accessories.matteBox && big) {
    k.part(root, 'box', { pos: [0, 0, front - 0.05], size: [0.2, 0.15, 0.09], mat: mDark });
    k.part(root, 'box', { pos: [0, 0.09, front - 0.08], rot: [-15, 0, 0], size: [0.2, 0.004, 0.09], mat: mDark });
  }
  if (data.accessories.rails) for (const s of [-1, 1]) k.part(root, 'cylinder', { pos: [s * 0.03, -bh / 2 - 0.03, front / 2], rot: [90, 0, 0], size: [0.015, Math.abs(front) + bd + 0.05, 0.015], mat: mMetal });
  if (data.accessories.followFocus) {
    k.part(root, 'box', { pos: [-0.07, -bh / 2 - 0.01, -0.024 - lenLen * 0.5], size: [0.035, 0.06, 0.05], mat: mDark });
    k.part(root, 'cylinder', { pos: [-0.09, -0.01, -0.024 - lenLen * 0.5], rot: [0, 0, 90], size: [0.06, 0.012, 0.06], mat: mMetal });
  }
  if (data.accessories.topHandle && big) {
    k.part(root, 'box', { pos: [0, bh / 2 + 0.05, bd / 2 - 0.02], size: [0.03, 0.025, bd + 0.05], mat: mDark });
    for (const z of [0, bd - 0.03]) k.part(root, 'box', { pos: [0, bh / 2 + 0.025, z], size: [0.025, 0.05, 0.02], mat: mDark });
  }
  if (data.accessories.monitor) {
    const mon = k.part(root, 'rbox', { pos: [bw / 2 + 0.07, bh / 2 + 0.02, 0.02], rot: [0, -20, 0], size: [0.13, 0.085, 0.02], mat: mDark });
    k.part(mon, 'box', { pos: [0, 0, 0.55], size: [0.9, 0.85, 0.1], mat: k.mat({ color: '#2a3a55', emissive: '#4a6fa5', emissiveIntensity: 0.8 }), shadows: false });
  }
  if (data.accessories.battery && big) k.part(root, 'rbox', { pos: [0, -0.005, bd + 0.03], size: [0.09, 0.11, 0.05], mat: k.mat({ color: '#25272a', roughness: 0.6 }) });
  if (!big) {
    // EVF hump + grip for mirrorless/DSLR
    k.part(root, 'rbox', { pos: [0, bh / 2 + 0.015, 0.035], size: [0.05, 0.035, 0.06], mat: mBody });
    k.part(root, 'rbox', { pos: [-bw / 2 + 0.015, -0.005, 0.0], size: [0.035, bh * 0.95, 0.05], mat: mBody });
  }
  // baseplate / tripod mount
  k.part(root, 'box', { pos: [0, -bh / 2 - 0.012, bd / 2 - 0.02], size: [0.08, 0.02, bd * 0.8], mat: mMetal });
  return root;
}

/**
 * Builds the support rig under the camera. `cameraHeight` is the camera's world height so legs,
 * columns and stands reach the ground.
 */
export function buildRig(kit: Kit, parent: Entity, rig: RigType, cameraHeight: number): Entity {
  const k = kit;
  const root = new Entity('rig');
  parent.addChild(root);
  const black = k.mat({ color: '#18191b', roughness: 0.5 });
  const metal = k.mat({ color: '#8d9196', metalness: 1, roughness: 0.3 });
  const h = Math.max(0.2, cameraHeight);
  const baseY = -h; // ground in rig-local space (rig origin is at the camera)
  const head = () => k.part(root, 'cylinder', { pos: [0, -0.12, 0.05], size: [0.12, 0.08, 0.12], mat: black });

  switch (rig) {
    case 'tripod': {
      head();
      const top = -0.16;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + Math.PI / 6;
        const sp = Math.min(0.7, h * 0.35);
        k.strut(root, [0, top, 0.05], [Math.sin(a) * sp, baseY, 0.05 + Math.cos(a) * sp], 0.028, black);
      }
      k.strut(root, [0, -0.12, 0.05], [0, -0.06, 0.55], 0.02, black);
      break;
    }
    case 'dolly': {
      head();
      k.part(root, 'cylinder', { pos: [0, (baseY - 0.16) / 2, 0.05], size: [0.09, Math.max(0.05, h - 0.38), 0.09], mat: metal });
      k.part(root, 'box', { pos: [0, baseY + 0.18, 0.05], size: [0.7, 0.12, 0.9], mat: k.mat({ color: '#3a3d42', metalness: 0.5, roughness: 0.4 }) });
      for (const s of [-1, 1]) k.part(root, 'cylinder', { pos: [s * 0.31, baseY + 0.04, 0.05], rot: [90, 0, 0], size: [0.04, 3.6, 0.04], mat: metal });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.part(root, 'cylinder', { pos: [sx * 0.31, baseY + 0.1, 0.05 + sz * 0.38], rot: [0, 0, 90], size: [0.1, 0.06, 0.1], mat: black });
      break;
    }
    case 'slider': {
      head();
      for (const s of [-1, 1]) k.part(root, 'cylinder', { pos: [s * 0.04, -0.19, 0.05], rot: [0, 90, 90], size: [0.025, 1.2, 0.025], mat: metal });
      for (const sx of [-0.6, 0.6]) for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        k.strut(root, [sx, -0.2, 0.05], [sx + Math.sin(a) * 0.3, baseY, 0.05 + Math.cos(a) * 0.3], 0.02, black);
      }
      break;
    }
    case 'jib':
    case 'crane': {
      const arm = rig === 'crane' ? 5 : 2.2;
      const pivotY = Math.max(baseY + 1.3, -arm * 0.35);
      k.part(root, 'box', { pos: [0, -0.1, 0.05], size: [0.15, 0.1, 0.15], mat: black });
      k.strut(root, [0, -0.08, 0.1], [0, pivotY, arm * 0.75], 0.09, k.mat({ color: rig === 'crane' ? '#e0e2e5' : '#3c3f44', metalness: 0.6, roughness: 0.35 }), 'box');
      k.strut(root, [0, pivotY, arm * 0.75], [0, pivotY + 0.4, arm * 1.05], 0.12, metal, 'box');
      k.part(root, 'box', { pos: [0, pivotY + 0.45, arm * 1.08], size: [0.4, 0.4, 0.4], mat: k.mat({ color: '#444', metalness: 0.5 }) });
      k.part(root, 'cylinder', { pos: [0, (pivotY + baseY) / 2, arm * 0.75], size: [0.2, Math.max(0.05, pivotY - baseY), 0.2], mat: metal });
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        k.strut(root, [0, baseY + 0.6, arm * 0.75], [Math.sin(a) * 0.8, baseY, arm * 0.75 + Math.cos(a) * 0.8], 0.04, black);
      }
      break;
    }
    case 'steadicam': {
      k.part(root, 'cylinder', { pos: [0, -0.5, 0.05], size: [0.035, 0.8, 0.035], mat: metal });
      k.part(root, 'box', { pos: [0, -0.92, 0.05], size: [0.18, 0.1, 0.22], mat: black });
      k.strut(root, [0, -0.35, 0.05], [0.35, -0.45, 0.35], 0.05, metal, 'box');
      k.strut(root, [0.35, -0.45, 0.35], [0.3, -0.55, 0.65], 0.05, metal, 'box');
      break;
    }
    case 'gimbal': {
      k.part(root, 'torus', { pos: [0, 0, 0.05], rot: [0, 0, 90], size: [0.32, 0.32, 0.03], mat: black });
      k.part(root, 'box', { pos: [0, 0.2, 0.05], size: [0.04, 0.12, 0.04], mat: black });
      k.part(root, 'box', { pos: [0, 0.27, 0.05], size: [0.5, 0.03, 0.03], mat: black });
      for (const s of [-1, 1]) k.part(root, 'cylinder', { pos: [s * 0.25, 0.2, 0.05], size: [0.03, 0.18, 0.03], mat: black });
      break;
    }
    case 'drone': {
      k.part(root, 'rbox', { pos: [0, 0.13, 0.05], size: [0.3, 0.1, 0.4], mat: k.mat({ color: '#2b2b2e', roughness: 0.4 }) });
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        k.strut(root, [0, 0.13, 0.05], [sx * 0.4, 0.15, 0.05 + sz * 0.4], 0.03, black, 'box');
        k.part(root, 'cylinder', { pos: [sx * 0.4, 0.18, 0.05 + sz * 0.4], size: [0.36, 0.006, 0.36], mat: k.mat({ color: '#888', opacity: 0.35 }), shadows: false });
      }
      for (const s of [-1, 1]) k.part(root, 'box', { pos: [s * 0.12, -0.05, 0.05], size: [0.02, 0.3, 0.3], mat: black });
      break;
    }
    case 'vehicle': {
      k.part(root, 'cylinder', { pos: [0, -0.3, 0.05], size: [0.05, 0.4, 0.05], mat: metal });
      k.part(root, 'sphere', { pos: [0, -0.55, 0.05], size: [0.18, 0.12, 0.18], mat: black });
      k.part(root, 'rbox', { pos: [0, baseY + 0.7, 0.5], size: [1.85, 1.0, 4.4], mat: k.mat({ color: '#2a2d33', metalness: 0.6, roughness: 0.3, clearcoat: 1 }) });
      break;
    }
    case 'shoulder': {
      k.part(root, 'rbox', { pos: [0, -0.12, 0.35], size: [0.08, 0.05, 0.25], mat: black });
      for (const s of [-1, 1]) k.strut(root, [0, -0.1, 0.0], [s * 0.18, -0.25, -0.15], 0.03, black);
      break;
    }
    case 'handheld':
    default:
      for (const s of [-1, 1]) k.part(root, 'rbox', { pos: [s * 0.13, -0.04, -0.05], size: [0.04, 0.12, 0.05], mat: black });
      break;
  }
  return root;
}
