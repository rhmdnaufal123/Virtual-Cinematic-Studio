import { CameraFrameEffect, FILTER_LINEAR, PIXELFORMAT_RGBA8, Texture, type GraphicsDevice } from 'playcanvas';

/**
 * Custom camera-frame effects that the engine does not ship, written as compose-slot shader
 * chunks in both GLSL (WebGL 2) and WGSL (WebGPU).
 */

const grainGlsl = /* glsl */ `
  uniform vec4 grainParams; // x intensity, y time, z size, w unused
  float grainHash(vec2 p) {
    vec3 p3 = fract(vec3(p.xyx) * 0.1031);
    p3 += dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  vec3 applyGrain(vec3 color, vec2 uv) {
    vec2 px = floor(gl_FragCoord.xy / max(grainParams.z, 1.0));
    float n = grainHash(px + fract(grainParams.y * 7.123) * 157.0) - 0.5;
    float luma = dot(color, vec3(0.2126, 0.7152, 0.0722));
    float amount = grainParams.x * (1.0 - 0.6 * luma);
    return max(color + n * amount, vec3(0.0));
  }
`;

const grainWgsl = /* wgsl */ `
  uniform grainParams: vec4f;
  fn grainHash(p: vec2f) -> f32 {
    var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
    p3 = p3 + dot(p3, p3.yzx + 33.33);
    return fract((p3.x + p3.y) * p3.z);
  }
  fn applyGrain(color: vec3f, uv: vec2f) -> vec3f {
    let res = vec2f(textureDimensions(sceneTexture, 0));
    let px = floor(uv * res / max(uniform.grainParams.z, 1.0));
    let n = grainHash(px + fract(uniform.grainParams.y * 7.123) * 157.0) - 0.5;
    let luma = dot(color, vec3f(0.2126, 0.7152, 0.0722));
    let amount = uniform.grainParams.x * (1.0 - 0.6 * luma);
    return max(color + n * amount, vec3f(0.0));
  }
`;

/** Luminance-weighted animated film grain, applied in display (LDR) space. */
export class GrainEffect extends CameraFrameEffect {
  intensity = 0;
  size = 1.5;
  time = 0;
  private params = new Float32Array(4);
  constructor(device: GraphicsDevice) {
    super(device, 'grain', { slot: 'ldr', glsl: grainGlsl, wgsl: grainWgsl });
  }
  get active() {
    return this.enabled && this.intensity > 0;
  }
  update() {
    this.params[0] = this.intensity * 0.25;
    this.params[1] = this.time;
    this.params[2] = this.size;
    this.setUniform('grainParams', this.params);
  }
}

const distortGlsl = /* glsl */ `
  uniform vec4 lensDistortParams; // x k1, y k2, z squeeze-aspect, w zoom
  vec4 applyLensDistortion(vec4 scene, vec2 uv) {
    vec2 c = uv - 0.5;
    c.x *= lensDistortParams.z;
    float r2 = dot(c, c);
    float f = 1.0 + lensDistortParams.x * r2 + lensDistortParams.y * r2 * r2;
    vec2 d = c * f * lensDistortParams.w;
    d.x /= lensDistortParams.z;
    vec2 suv = d + 0.5;
    if (suv.x < 0.0 || suv.y < 0.0 || suv.x > 1.0 || suv.y > 1.0) return vec4(0.0, 0.0, 0.0, scene.a);
    return texture2D(sceneTexture, suv);
  }
`;

const distortWgsl = /* wgsl */ `
  uniform lensDistortParams: vec4f;
  fn applyLensDistortion(scene: vec4f, uv: vec2f) -> vec4f {
    var c = uv - 0.5;
    c.x = c.x * uniform.lensDistortParams.z;
    let r2 = dot(c, c);
    let f = 1.0 + uniform.lensDistortParams.x * r2 + uniform.lensDistortParams.y * r2 * r2;
    var d = c * f * uniform.lensDistortParams.w;
    d.x = d.x / uniform.lensDistortParams.z;
    let suv = d + 0.5;
    let s = textureSampleLevel(sceneTexture, sceneTextureSampler, clamp(suv, vec2f(0.0), vec2f(1.0)), 0.0);
    let inside = step(0.0, suv.x) * step(0.0, suv.y) * step(suv.x, 1.0) * step(suv.y, 1.0);
    return vec4f(s.rgb * inside, scene.a);
  }
`;

/**
 * Radial (Brown–Conrady k1/k2) lens distortion. Positive = pincushion, negative = barrel.
 * Applied to the scene before tone mapping. Zoom compensates so barrel distortion fills frame.
 */
export class LensDistortionEffect extends CameraFrameEffect {
  amount = 0;
  aspect = 16 / 9;
  private params = new Float32Array(4);
  constructor(device: GraphicsDevice) {
    super(device, 'lensDistortion', { slot: 'scene', glsl: distortGlsl, wgsl: distortWgsl });
  }
  get active() {
    return this.enabled && Math.abs(this.amount) > 0.001;
  }
  update() {
    const k1 = this.amount * 0.35;
    const k2 = this.amount * 0.12;
    // zoom so that the corners stay inside the source for barrel distortion
    const rc2 = 0.25 * this.aspect * this.aspect + 0.25;
    const edge = 1 + k1 * rc2 + k2 * rc2 * rc2;
    this.params[0] = k1;
    this.params[1] = k2;
    this.params[2] = this.aspect;
    this.params[3] = k1 < 0 ? Math.max(0.5, edge) : 1;
    this.setUniform('lensDistortParams', this.params);
  }
}

/** Canvas-generated lens flare shape textures (glow, star, ghost disc, ring, anamorphic streak). */
export function createFlareShapes(device: GraphicsDevice): Record<string, Texture> {
  const make = (name: string, draw: (ctx: CanvasRenderingContext2D, s: number) => void) => {
    const s = 256;
    const cv = document.createElement('canvas');
    cv.width = cv.height = s;
    const ctx = cv.getContext('2d')!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, s, s);
    ctx.globalCompositeOperation = 'lighter';
    draw(ctx, s);
    const t = new Texture(device, { name: `flare-${name}`, width: s, height: s, format: PIXELFORMAT_RGBA8, mipmaps: false, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR });
    t.setSource(cv);
    return t;
  };
  const radial = (ctx: CanvasRenderingContext2D, s: number, stops: Array<[number, string]>) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    for (const [o, c] of stops) g.addColorStop(o, c);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  };
  return {
    glow: make('glow', (ctx, s) => radial(ctx, s, [[0, 'rgba(255,255,255,1)'], [0.15, 'rgba(255,255,255,0.5)'], [0.5, 'rgba(255,255,255,0.08)'], [1, 'rgba(0,0,0,0)']])),
    disc: make('disc', (ctx, s) => radial(ctx, s, [[0, 'rgba(255,255,255,0.35)'], [0.85, 'rgba(255,255,255,0.45)'], [0.95, 'rgba(255,255,255,0.15)'], [1, 'rgba(0,0,0,0)']])),
    ring: make('ring', (ctx, s) => radial(ctx, s, [[0, 'rgba(0,0,0,0)'], [0.75, 'rgba(0,0,0,0)'], [0.85, 'rgba(255,255,255,0.6)'], [0.95, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0)']])),
    star: make('star', (ctx, s) => {
      ctx.translate(s / 2, s / 2);
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 6);
        const g = ctx.createLinearGradient(-s / 2, 0, s / 2, 0);
        g.addColorStop(0, 'rgba(0,0,0,0)');
        g.addColorStop(0.5, 'rgba(255,255,255,0.8)');
        g.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = g;
        ctx.fillRect(-s / 2, -1.5, s, 3);
      }
    }),
    streak: make('streak', (ctx, s) => {
      const g = ctx.createLinearGradient(0, 0, s, 0);
      g.addColorStop(0, 'rgba(0,0,0,0)');
      g.addColorStop(0.5, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      const v = ctx.createLinearGradient(0, s / 2 - 8, 0, s / 2 + 8);
      ctx.fillRect(0, s / 2 - 3, s, 6);
      v.addColorStop(0, 'rgba(0,0,0,0)');
      v.addColorStop(0.5, 'rgba(255,255,255,0.25)');
      v.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = v;
      ctx.fillRect(0, s / 2 - 8, s, 16);
    })
  };
}

/**
 * Per-camera exposure. The scene exposure stays 1; each camera frame multiplies it by
 * `scale` through the frame's exposure-scale mechanism, so every camera (main view, PIP,
 * multi-view) renders with its own physical exposure.
 */
export class ExposureEffect extends CameraFrameEffect {
  scale = 1;
  constructor(device: GraphicsDevice) {
    super(device, 'cameraExposure');
  }
  get cameraExposureScale() {
    return this.scale;
  }
}
