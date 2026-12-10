import {
  BLEND_ADDITIVE,
  BLEND_NORMAL,
  Curve,
  Color,
  CurveSet,
  EMITTERSHAPE_BOX,
  EMITTERSHAPE_SPHERE,
  Entity,
  LIGHTFALLOFF_INVERSESQUARED,
  PIXELFORMAT_RGBA8,
  Texture,
  Vec3,
  type GraphicsDevice
} from 'playcanvas';
import { LUX_PER_UNIT, kelvinToRgb, toEngineIntensity } from '@/camera/Optics';
import type { Kit } from './Kit';

/**
 * Practical effects for props: real-time particle fire, smoke and steam (PlayCanvas particle
 * systems, GPU-simulated where supported) plus a flickering fire light. These are previs
 * approximations of the look and placement of an effect, not fluid simulations.
 */

export type FxKind = 'fire' | 'smoke' | 'steam' | 'embers';

const texCache = new WeakMap<GraphicsDevice, Map<string, Texture>>();

/** Soft round puff (fire / steam) or a lumpy cloud (smoke) drawn on a canvas. */
function puffTexture(device: GraphicsDevice, kind: 'soft' | 'cloud'): Texture {
  let cache = texCache.get(device);
  if (!cache) texCache.set(device, (cache = new Map()));
  const hit = cache.get(kind);
  if (hit) return hit;
  const s = 64;
  const cv = document.createElement('canvas');
  cv.width = cv.height = s;
  const g = cv.getContext('2d')!;
  const blob = (x: number, y: number, r: number, a: number) => {
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, `rgba(255,255,255,${a})`);
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
  };
  if (kind === 'soft') blob(s / 2, s / 2, s / 2, 1);
  else {
    // deterministic lumps so every session looks the same
    const lumps: Array<[number, number, number]> = [[0.5, 0.5, 0.42], [0.36, 0.42, 0.24], [0.64, 0.4, 0.22], [0.42, 0.64, 0.22], [0.62, 0.62, 0.24], [0.5, 0.3, 0.18]];
    for (const [x, y, r] of lumps) blob(x * s, y * s, r * s, 0.55);
  }
  const t = new Texture(device, { name: `fx-${kind}`, width: s, height: s, format: PIXELFORMAT_RGBA8, mipmaps: true });
  t.setSource(cv);
  cache.set(kind, t);
  return t;
}

/** Adds a particle emitter of the given kind at `pos` (local to `parent`), scaled by `size` (metres). */
export function addFx(kit: Kit, parent: Entity, kind: FxKind, pos: [number, number, number], size = 1): Entity {
  const e = new Entity(`fx-${kind}`);
  parent.addChild(e);
  e.setLocalPosition(pos[0], pos[1], pos[2]);
  const device = kit.device;
  const common = { loop: true, preWarm: true, localSpace: false, depthWrite: false, lighting: false, sort: 0, autoPlay: true };
  if (kind === 'fire') {
    e.addComponent('particlesystem', {
      ...common,
      numParticles: 90,
      lifetime: 0.9,
      rate: 0.008,
      rate2: 0.014,
      emitterShape: EMITTERSHAPE_SPHERE,
      emitterRadius: 0.16 * size,
      velocityGraph: new CurveSet([[0, -0.08], [0, 0.9 * size], [0, -0.08]]),
      velocityGraph2: new CurveSet([[0, 0.08], [0, 1.5 * size], [0, 0.08]]),
      scaleGraph: new Curve([0, 0.34 * size, 0.5, 0.26 * size, 1, 0.06 * size]),
      colorGraph: new CurveSet([
        [0, 1, 0.5, 1, 1, 0.8],
        [0, 0.75, 0.5, 0.42, 1, 0.12],
        [0, 0.35, 0.5, 0.08, 1, 0.02]
      ]),
      alphaGraph: new Curve([0, 0, 0.12, 0.9, 0.7, 0.6, 1, 0]),
      rotationSpeedGraph: new Curve([0, 40]),
      rotationSpeedGraph2: new Curve([0, -40]),
      intensity: 6,
      blendType: BLEND_ADDITIVE,
      colorMap: puffTexture(device, 'soft')
    } as never);
  } else if (kind === 'embers') {
    e.addComponent('particlesystem', {
      ...common,
      numParticles: 40,
      lifetime: 2.2,
      rate: 0.04,
      rate2: 0.09,
      emitterShape: EMITTERSHAPE_SPHERE,
      emitterRadius: 0.18 * size,
      velocityGraph: new CurveSet([[0, -0.3], [0, 0.8 * size], [0, -0.3]]),
      velocityGraph2: new CurveSet([[0, 0.3], [0, 1.8 * size], [0, 0.3]]),
      scaleGraph: new Curve([0, 0.018]),
      colorGraph: new CurveSet([[0, 1], [0, 0.55, 1, 0.25], [0, 0.15, 1, 0.02]]),
      alphaGraph: new Curve([0, 1, 0.8, 1, 1, 0]),
      intensity: 8,
      blendType: BLEND_ADDITIVE,
      colorMap: puffTexture(device, 'soft')
    } as never);
  } else {
    const steam = kind === 'steam';
    e.addComponent('particlesystem', {
      ...common,
      numParticles: steam ? 60 : 120,
      lifetime: steam ? 2.2 : 7,
      rate: steam ? 0.03 : 0.05,
      rate2: steam ? 0.05 : 0.08,
      emitterShape: EMITTERSHAPE_BOX,
      emitterExtents: new Vec3(0.12 * size, 0.02, 0.12 * size),
      velocityGraph: new CurveSet([[0, -0.1], [0, (steam ? 0.9 : 0.5) * size], [0, -0.1]]),
      velocityGraph2: new CurveSet([[0, 0.15], [0, (steam ? 1.4 : 0.8) * size], [0, 0.15]]),
      scaleGraph: new Curve([0, (steam ? 0.15 : 0.3) * size, 1, (steam ? 0.9 : 2.2) * size]),
      colorGraph: steam ? new CurveSet([[0, 0.92], [0, 0.94], [0, 0.96]]) : new CurveSet([[0, 0.42, 1, 0.55], [0, 0.42, 1, 0.55], [0, 0.44, 1, 0.57]]),
      alphaGraph: new Curve(steam ? [0, 0, 0.1, 0.45, 1, 0] : [0, 0, 0.1, 0.55, 0.6, 0.35, 1, 0]),
      rotationSpeedGraph: new Curve([0, 12]),
      rotationSpeedGraph2: new Curve([0, -12]),
      intensity: 1,
      blendType: BLEND_NORMAL,
      colorMap: puffTexture(device, steam ? 'soft' : 'cloud')
    } as never);
  }
  return e;
}

/**
 * Warm point light that flickers like an open flame. `lumens` is the light's total output
 * (a campfire is very roughly comparable to a 100 W incandescent bulb, ~1500 lm).
 */
export function addFireLight(kit: Kit, parent: Entity, pos: [number, number, number], lumens = 1500): Entity {
  const e = new Entity('fx-fire-light');
  parent.addChild(e);
  e.setLocalPosition(pos[0], pos[1], pos[2]);
  const [r, g, b] = kelvinToRgb(1900);
  // linear engine units; encoded for the engine after the flicker is applied
  const base = (lumens / (4 * Math.PI)) / LUX_PER_UNIT;
  e.addComponent('light', { type: 'omni', castShadows: false, falloffMode: LIGHTFALLOFF_INVERSESQUARED, range: 12, intensity: toEngineIntensity(base) });
  e.light!.color = new Color(r, g, b);
  let t = Math.random() * 10;
  const onUpdate = (dt: number) => {
    t += dt;
    // sum of incommensurate sines → organic flicker between ~70 % and 110 %
    const f = 0.9 + 0.12 * Math.sin(t * 9.1) + 0.07 * Math.sin(t * 23.7 + 1.3) + 0.05 * Math.sin(t * 4.3 + 0.4);
    if (e.light) e.light.intensity = toEngineIntensity(base * f);
  };
  kit.app.on('update', onUpdate);
  e.once('destroy', () => kit.app.off('update', onUpdate));
  return e;
}
