import { Entity } from 'playcanvas';
import type { Kit } from '@/engine/Kit';
import type { CharacterData } from '@/project/types';
import { getCharacterPreset, JOINTS, type Accessory, type JointName } from './CharacterLibrary';
import type { Pose } from './CharacterAnimator';

/**
 * Articulated procedural human figure ("previs mannequin").
 *
 * The figure is built at a 1.78 m reference size from rigid PBR parts parented to 17 joint
 * entities, then uniformly scaled to the requested height. Joints are driven by Pose data from
 * CharacterAnimator plus the user's manual pose offsets. This is a rigid-segment rig (no
 * skinned mesh); imported GLB characters with skeletons are handled by the model path.
 */

const REF_HEIGHT = 1.77;

export class Mannequin {
  readonly root: Entity;
  readonly body: Entity;
  joints = {} as Record<JointName, Entity>;
  private rest = {} as Record<JointName, [number, number, number]>;
  private mouth: Entity | null = null;
  private browL: Entity | null = null;
  private browR: Entity | null = null;
  private stoop = 0;
  private headScale = 1;
  private expression: CharacterData['expression'] = 'neutral';

  constructor(private kit: Kit, data: CharacterData) {
    this.root = new Entity('character');
    this.body = new Entity('body');
    this.root.addChild(this.body);
    this.build(data);
  }

  rebuild(data: CharacterData) {
    for (const c of [...this.body.children]) c.destroy();
    this.joints = {} as Record<JointName, Entity>;
    this.build(data);
  }

  private joint(name: JointName, parent: Entity, pos: [number, number, number]) {
    const e = new Entity(name);
    e.setLocalPosition(pos[0], pos[1], pos[2]);
    parent.addChild(e);
    this.joints[name] = e;
    this.rest[name] = pos;
    return e;
  }

  private build(data: CharacterData) {
    const k = this.kit;
    const preset = getCharacterPreset(data.preset);
    const acc = new Set<Accessory>(preset.accessories);
    const sh = preset.shoulders * (0.9 + 0.1 * data.build);
    const hp = preset.hips * (0.92 + 0.08 * data.build);
    const bw = data.build;
    this.stoop = preset.stoop ?? 0;
    this.headScale = preset.headScale;
    this.expression = data.expression;

    const skin = k.mat({ color: data.skinTone, roughness: 0.55 });
    const top = k.mat({ color: data.colors.top, roughness: 0.85, map: 'fabric', tiling: 3 });
    const bottom = k.mat({ color: data.colors.bottom, roughness: 0.85, map: 'fabric', tiling: 3 });
    const shoes = k.mat({ color: data.colors.shoes, roughness: 0.45 });
    const hair = k.mat({ color: data.colors.hair, roughness: 0.75 });
    const accent = k.mat({ color: data.colors.accent, roughness: 0.6 });
    const dark = k.mat({ color: '#141414', roughness: 0.4 });
    const white = k.mat({ color: '#f5f5f2', roughness: 0.3 });

    const hips = this.joint('hips', this.body, [0, 0.97, 0]);
    k.part(hips, 'rbox', { pos: [0, 0, 0], size: [0.33 * hp * bw, 0.2, 0.21 * bw], mat: bottom });

    const spine = this.joint('spine', hips, [0, 0.08, 0]);
    k.part(spine, 'rbox', { pos: [0, 0.09, 0.0], size: [0.3 * sh * bw, 0.22, 0.19 * bw], mat: top });
    const chest = this.joint('chest', spine, [0, 0.18, 0]);
    k.part(chest, 'rbox', { pos: [0, 0.12, 0], size: [0.37 * sh * bw, 0.28, 0.22 * bw], mat: top });
    // shoulder caps
    for (const s of [-1, 1]) k.part(chest, 'sphere', { pos: [s * 0.17 * sh, 0.22, 0], size: [0.12 * bw, 0.11, 0.12 * bw], mat: top });

    const neck = this.joint('neck', chest, [0, 0.26, 0]);
    k.part(neck, 'cylinder', { pos: [0, 0.035, 0], size: [0.1, 0.09, 0.1], mat: skin });
    const head = this.joint('head', neck, [0, 0.07, 0]);
    const headGeo = new Entity('headGeo');
    head.addChild(headGeo);
    headGeo.setLocalScale(preset.headScale, preset.headScale, preset.headScale);
    k.part(headGeo, 'sphere', { pos: [0, 0.1, 0], size: [0.18, 0.22, 0.2], mat: skin });
    k.part(headGeo, 'sphere', { pos: [0, 0.04, 0.03], size: [0.13, 0.1, 0.14], mat: skin }); // jaw
    // ears
    for (const s of [-1, 1]) k.part(headGeo, 'sphere', { pos: [s * 0.09, 0.1, 0], size: [0.025, 0.05, 0.035], mat: skin });
    // face
    for (const s of [-1, 1]) {
      k.part(headGeo, 'sphere', { pos: [s * 0.035, 0.115, 0.088], size: [0.03, 0.022, 0.02], mat: white, shadows: false });
      k.part(headGeo, 'sphere', { pos: [s * 0.035, 0.115, 0.097], size: [0.013, 0.013, 0.008], mat: dark, shadows: false });
    }
    this.browL = k.part(headGeo, 'box', { pos: [0.036, 0.14, 0.095], size: [0.036, 0.008, 0.01], mat: hair, shadows: false });
    this.browR = k.part(headGeo, 'box', { pos: [-0.036, 0.14, 0.095], size: [0.036, 0.008, 0.01], mat: hair, shadows: false });
    k.part(headGeo, 'box', { pos: [0, 0.095, 0.1], rot: [20, 0, 0], size: [0.022, 0.04, 0.025], mat: skin });
    this.mouth = k.part(headGeo, 'box', { pos: [0, 0.058, 0.093], size: [0.045, 0.008, 0.01], mat: k.mat({ color: '#6d2e2e', roughness: 0.5 }), shadows: false });

    // hair & headwear
    if (acc.has('hair-short')) k.part(headGeo, 'sphere', { pos: [0, 0.135, -0.012], size: [0.19, 0.17, 0.2], mat: hair });
    if (acc.has('hair-long')) {
      k.part(headGeo, 'sphere', { pos: [0, 0.135, -0.012], size: [0.195, 0.175, 0.205], mat: hair });
      k.part(headGeo, 'rbox', { pos: [0, 0.02, -0.07], size: [0.19, 0.28, 0.08], mat: hair });
    }
    if (acc.has('hair-bun')) {
      k.part(headGeo, 'sphere', { pos: [0, 0.135, -0.012], size: [0.19, 0.17, 0.2], mat: hair });
      k.part(headGeo, 'sphere', { pos: [0, 0.18, -0.1], size: [0.08, 0.08, 0.08], mat: hair });
    }
    if (acc.has('beard')) k.part(headGeo, 'sphere', { pos: [0, 0.035, 0.045], size: [0.14, 0.1, 0.12], mat: hair });
    if (acc.has('glasses')) {
      for (const s of [-1, 1]) k.part(headGeo, 'torus', { pos: [s * 0.036, 0.115, 0.104], rot: [90, 0, 0], size: [0.04, 0.03, 0.04], mat: dark, shadows: false });
    }
    if (acc.has('cap')) {
      k.part(headGeo, 'sphere', { pos: [0, 0.16, 0], size: [0.2, 0.13, 0.21], mat: accent });
      k.part(headGeo, 'box', { pos: [0, 0.17, 0.12], rot: [-8, 0, 0], size: [0.16, 0.01, 0.09], mat: accent });
    }
    if (acc.has('police-hat')) {
      k.part(headGeo, 'cylinder', { pos: [0, 0.2, 0], size: [0.21, 0.07, 0.23], mat: k.mat({ color: data.colors.top, roughness: 0.6 }) });
      k.part(headGeo, 'box', { pos: [0, 0.17, 0.11], rot: [-15, 0, 0], size: [0.16, 0.012, 0.07], mat: dark });
      k.part(headGeo, 'box', { pos: [0, 0.205, 0.115], size: [0.03, 0.03, 0.005], mat: k.mat({ color: '#d4af37', metalness: 1, roughness: 0.3 }) });
    }
    if (acc.has('helmet')) k.part(headGeo, 'sphere', { pos: [0, 0.15, -0.005], size: [0.23, 0.19, 0.25], mat: k.mat({ color: data.colors.accent === '#9d0208' ? '#adb5bd' : '#4b5320', roughness: 0.6, metalness: data.colors.accent === '#9d0208' ? 0.9 : 0 }) });
    if (acc.has('hardhat')) {
      k.part(headGeo, 'sphere', { pos: [0, 0.16, 0], size: [0.22, 0.16, 0.24], mat: k.mat({ color: '#ffd000', roughness: 0.35 }) });
      k.part(headGeo, 'cylinder', { pos: [0, 0.15, 0.01], size: [0.26, 0.01, 0.29], mat: k.mat({ color: '#ffd000', roughness: 0.35 }) });
    }
    if (acc.has('nurse-cap')) k.part(headGeo, 'box', { pos: [0, 0.22, 0.02], size: [0.12, 0.05, 0.06], mat: white });
    if (acc.has('wizard-hat')) {
      k.part(headGeo, 'cylinder', { pos: [0, 0.18, 0], size: [0.34, 0.015, 0.34], mat: accent });
      k.part(headGeo, 'cone', { pos: [0, 0.35, -0.02], rot: [-8, 0, 0], size: [0.2, 0.35, 0.2], mat: k.mat({ color: data.colors.top, roughness: 0.9 }) });
    }
    if (acc.has('tricorn')) {
      k.part(headGeo, 'cylinder', { pos: [0, 0.19, 0], size: [0.3, 0.05, 0.3], mat: dark });
      k.part(headGeo, 'sphere', { pos: [0, 0.22, 0], size: [0.19, 0.09, 0.2], mat: dark });
    }
    if (acc.has('space-helmet')) k.part(headGeo, 'sphere', { pos: [0, 0.1, 0.01], size: [0.32, 0.34, 0.32], mat: k.mat({ color: '#d6f1ff', opacity: 0.28, roughness: 0.02, metalness: 0.2 }) });

    // torso accessories
    if (acc.has('tie')) k.part(chest, 'box', { pos: [0, 0.08, 0.115], rot: [4, 0, 0], size: [0.04, 0.26, 0.01], mat: accent });
    if (acc.has('tactical-vest')) k.part(chest, 'rbox', { pos: [0, 0.07, 0], size: [0.39 * sh * bw, 0.34, 0.25 * bw], mat: k.mat({ color: '#2d2d2a', roughness: 0.9, map: 'fabric' }) });
    if (acc.has('hi-vis-vest')) {
      k.part(chest, 'rbox', { pos: [0, 0.07, 0], size: [0.385 * sh * bw, 0.34, 0.235 * bw], mat: k.mat({ color: '#ff9f1c', roughness: 0.6 }) });
      k.part(chest, 'box', { pos: [0, 0.02, 0], size: [0.39 * sh * bw, 0.03, 0.24 * bw], mat: k.mat({ color: '#e6e6e6', metalness: 0.6, roughness: 0.2 }) });
    }
    if (acc.has('labcoat')) {
      const coat = k.mat({ color: '#f7f7f5', roughness: 0.85, map: 'fabric' });
      k.part(chest, 'rbox', { pos: [0, 0.1, 0], size: [0.385 * sh * bw, 0.31, 0.235 * bw], mat: coat });
      k.part(hips, 'rbox', { pos: [0, -0.12, -0.0], size: [0.36 * hp * bw, 0.45, 0.24 * bw], mat: coat });
    }
    if (acc.has('stethoscope')) k.part(chest, 'torus', { pos: [0, 0.24, 0.05], rot: [70, 0, 0], size: [0.16, 0.16, 0.16], mat: dark, shadows: false });
    if (acc.has('backpack')) k.part(chest, 'rbox', { pos: [0, 0.07, -0.17], size: [0.3, 0.38, 0.14], mat: k.mat({ color: data.colors.accent, roughness: 0.85, map: 'fabric' }) });
    if (acc.has('belt')) k.part(hips, 'box', { pos: [0, 0.07, 0], size: [0.345 * hp * bw, 0.045, 0.22 * bw], mat: k.mat({ color: '#1c1410', roughness: 0.4 }) });
    if (acc.has('cape')) k.part(chest, 'box', { pos: [0, -0.3, -0.13], rot: [6, 0, 0], size: [0.46 * sh, 1.05, 0.015], mat: k.mat({ color: data.colors.accent, roughness: 0.9, twoSided: true }) });
    if (acc.has('skirt')) k.part(hips, 'cone', { pos: [0, -0.25, 0], size: [0.52 * hp, 0.6, 0.4], mat: bottom });

    // arms
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const shoulder = this.joint(`shoulder${side}`, chest, [s * 0.185 * sh, 0.21, 0]);
      k.part(shoulder, 'capsule', { pos: [0, -0.13, 0], size: [0.095 * bw, 0.3, 0.095 * bw], mat: top });
      const elbow = this.joint(`elbow${side}`, shoulder, [0, -0.27, 0]);
      k.part(elbow, 'capsule', { pos: [0, -0.12, 0], size: [0.078 * bw, 0.27, 0.078 * bw], mat: acc.has('labcoat') ? k.mat({ color: '#f7f7f5', roughness: 0.85 }) : top });
      const wrist = this.joint(`wrist${side}`, elbow, [0, -0.25, 0]);
      k.part(wrist, 'rbox', { pos: [0, -0.06, 0.005], size: [0.045, 0.11, 0.085], mat: skin });
      k.part(wrist, 'capsule', { pos: [s * -0.02, -0.04, 0.05], rot: [20, 0, 0], size: [0.022, 0.07, 0.022], mat: skin }); // thumb
    }
    // legs
    for (const side of ['L', 'R'] as const) {
      const s = side === 'L' ? 1 : -1;
      const hip = this.joint(`hip${side}`, hips, [s * 0.09 * hp, -0.06, 0]);
      k.part(hip, 'capsule', { pos: [0, -0.21, 0], size: [0.135 * bw, 0.46, 0.135 * bw], mat: bottom });
      const knee = this.joint(`knee${side}`, hip, [0, -0.43, 0]);
      k.part(knee, 'capsule', { pos: [0, -0.2, 0], size: [0.105 * bw, 0.43, 0.105 * bw], mat: bottom });
      const ankle = this.joint(`ankle${side}`, knee, [0, -0.41, 0]);
      k.part(ankle, 'rbox', { pos: [0, -0.045, 0.05], size: [0.1, 0.08, 0.25], mat: shoes });
    }

    const scale = data.heightM / REF_HEIGHT;
    this.body.setLocalScale(scale, scale, scale);
  }

  applyPose(pose: Pose, data: CharacterData, extraHeadYaw = 0, extraHeadPitch = 0) {
    for (const name of JOINTS) {
      const j = this.joints[name];
      if (!j) continue;
      const r = pose.joints[name];
      const o = data.pose[name];
      let x = r[0] + (o?.[0] ?? 0);
      let y = r[1] + (o?.[1] ?? 0);
      const z = r[2] + (o?.[2] ?? 0);
      if (name === 'spine') x += this.stoop * 0.6;
      if (name === 'chest') x += this.stoop * 0.4;
      if (name === 'neck') x -= this.stoop * 0.5;
      if (name === 'head') {
        y += data.headYaw + extraHeadYaw;
        x += -data.headPitch - extraHeadPitch;
      }
      j.setLocalEulerAngles(x, y, z);
    }
    const rest = this.rest.hips;
    this.joints.hips?.setLocalPosition(rest[0] + pose.hipsOffset[0], rest[1] + pose.hipsOffset[1], rest[2] + pose.hipsOffset[2]);
    this.body.setLocalEulerAngles(0, pose.rootYaw, 0);
    this.applyExpression(data.expression, pose.mouth);
  }

  private applyExpression(expr: CharacterData['expression'], mouthAnim: number) {
    if (!this.mouth || !this.browL || !this.browR) return;
    let mw = 1;
    let mh = 1;
    let browY = 0.14;
    let browRot = 0;
    switch (expr) {
      case 'happy':
        mw = 1.35;
        mh = 1.6;
        browY = 0.143;
        break;
      case 'sad':
        mw = 0.8;
        browRot = -14;
        break;
      case 'angry':
        mw = 0.9;
        browY = 0.135;
        browRot = 18;
        break;
      case 'surprised':
        mw = 0.7;
        mh = 4.5;
        browY = 0.152;
        break;
      case 'talking':
        mh = 1 + 3 * Math.abs(Math.sin(performance.now() / 90));
        break;
    }
    mh = Math.max(mh, 1 + mouthAnim * 3.5);
    this.mouth.setLocalScale(0.045 * mw, 0.008 * mh, 0.01);
    this.browL.setLocalPosition(0.036, browY, 0.095);
    this.browR.setLocalPosition(-0.036, browY, 0.095);
    this.browL.setLocalEulerAngles(0, 0, -browRot);
    this.browR.setLocalEulerAngles(0, 0, browRot);
  }

  /** World position of the head (for look-at / focus helpers). */
  headWorldPosition() {
    return this.joints.head?.getPosition() ?? this.root.getPosition();
  }

  get headScaleFactor() {
    return this.headScale;
  }

  get currentExpression() {
    return this.expression;
  }
}
