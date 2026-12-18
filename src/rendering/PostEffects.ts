import { CameraFrameEffect, FILTER_LINEAR, FRAMERESOURCE_DEPTH, PIXELFORMAT_RGBA8, Texture, type GraphicsDevice } from 'playcanvas';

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

// ---------------------------------------------------------------------------------------------
// Camera monitoring aids (viewfinder only, never in captures / exports)

const peakingGlsl = /* glsl */ `
  uniform vec4 peakingParams; // x threshold, y near limit (m), z far limit (m), w strength
  uniform vec3 peakingColor;
  float peakLuma(vec2 p) {
    vec3 c = texture2DLod(sceneTexture, p, 0.0).rgb;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    return l / (1.0 + l);
  }
  vec3 applyFocusPeaking(vec3 color, vec2 uv) {
    vec2 t = sceneTextureSize.zw;
    float tl = peakLuma(uv + vec2(-t.x, -t.y)), tc = peakLuma(uv + vec2(0.0, -t.y)), tr = peakLuma(uv + vec2(t.x, -t.y));
    float ml = peakLuma(uv + vec2(-t.x, 0.0)), mr = peakLuma(uv + vec2(t.x, 0.0));
    float bl = peakLuma(uv + vec2(-t.x, t.y)), bc = peakLuma(uv + vec2(0.0, t.y)), br = peakLuma(uv + vec2(t.x, t.y));
    float gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
    float gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);
    float edge = smoothstep(peakingParams.x, peakingParams.x * 1.6, sqrt(gx * gx + gy * gy));
    // inside the depth of field = what the lens renders sharp
    float d = getLinearScreenDepth(uv);
    float near = peakingParams.y, far = peakingParams.z;
    float inFocus = smoothstep(near * 0.97, near, d) * (1.0 - smoothstep(far, far * 1.03 + 0.01, d));
    return mix(color, peakingColor, edge * inFocus * peakingParams.w);
  }
`;

const peakingWgsl = /* wgsl */ `
  uniform peakingParams: vec4f;
  uniform peakingColor: vec3f;
  fn peakLuma(p: vec2f) -> f32 {
    let c = textureSampleLevel(sceneTexture, sceneTextureSampler, p, 0.0).rgb;
    let l = dot(c, vec3f(0.2126, 0.7152, 0.0722));
    return l / (1.0 + l);
  }
  fn applyFocusPeaking(color: vec3f, uv: vec2f) -> vec3f {
    let t = uniform.sceneTextureSize.zw;
    let tl = peakLuma(uv + vec2f(-t.x, -t.y));
    let tc = peakLuma(uv + vec2f(0.0, -t.y));
    let tr = peakLuma(uv + vec2f(t.x, -t.y));
    let ml = peakLuma(uv + vec2f(-t.x, 0.0));
    let mr = peakLuma(uv + vec2f(t.x, 0.0));
    let bl = peakLuma(uv + vec2f(-t.x, t.y));
    let bc = peakLuma(uv + vec2f(0.0, t.y));
    let br = peakLuma(uv + vec2f(t.x, t.y));
    let gx = (tr + 2.0 * mr + br) - (tl + 2.0 * ml + bl);
    let gy = (bl + 2.0 * bc + br) - (tl + 2.0 * tc + tr);
    let th = uniform.peakingParams.x;
    let edge = smoothstep(th, th * 1.6, sqrt(gx * gx + gy * gy));
    let d = getLinearScreenDepth(uv);
    let near = uniform.peakingParams.y;
    let far = uniform.peakingParams.z;
    let inFocus = smoothstep(near * 0.97, near, d) * (1.0 - smoothstep(far, far * 1.03 + 0.01, d));
    return mix(color, uniform.peakingColor, edge * inFocus * uniform.peakingParams.w);
  }
`;

/**
 * Focus peaking approximation. Real monitors highlight high-contrast edges in the (already
 * defocused) picture. Here the scene colour is still sharp when the compose pass reads it, so the
 * edge detector (Sobel on luminance) is masked by the thin-lens depth of field: only edges whose
 * depth lies between the near and far limits of acceptable sharpness are painted.
 */
export class FocusPeakingEffect extends CameraFrameEffect {
  on = false;
  near = 0;
  far = 1e6;
  threshold = 0.1;
  color: [number, number, number] = [1, 0.1, 0.1];
  private params = new Float32Array(4);
  private col = new Float32Array(3);
  constructor(device: GraphicsDevice) {
    super(device, 'focusPeaking', { slot: 'ldr', glsl: peakingGlsl, wgsl: peakingWgsl, requires: [FRAMERESOURCE_DEPTH] });
  }
  get active() {
    return this.enabled && this.on;
  }
  update() {
    this.params[0] = this.threshold;
    this.params[1] = this.near;
    this.params[2] = Number.isFinite(this.far) ? this.far : 1e6;
    this.params[3] = 1;
    this.col.set(this.color);
    this.setUniform('peakingParams', this.params);
    this.setUniform('peakingColor', this.col);
  }
}

const zebraGlsl = /* glsl */ `
  uniform vec4 zebraParams; // x threshold (display level 0..1), y stripe period px
  vec3 applyZebras(vec3 color, vec2 uv) {
    float level = max(color.r, max(color.g, color.b));
    float stripe = step(0.5, fract((gl_FragCoord.x + gl_FragCoord.y) / zebraParams.y));
    return level >= zebraParams.x ? mix(color, vec3(stripe), 0.85) : color;
  }
`;

const zebraWgsl = /* wgsl */ `
  uniform zebraParams: vec4f;
  fn applyZebras(color: vec3f, uv: vec2f) -> vec3f {
    let level = max(color.r, max(color.g, color.b));
    let px = uv * uniform.sceneTextureSize.xy;
    let stripe = step(0.5, fract((px.x + px.y) / uniform.zebraParams.y));
    return select(color, mix(color, vec3f(stripe), 0.85), level >= uniform.zebraParams.x);
  }
`;

/** Exposure zebras: diagonal stripes where the displayed (tone-mapped) level reaches the threshold. */
export class ZebraEffect extends CameraFrameEffect {
  threshold = 0;
  private params = new Float32Array(4);
  constructor(device: GraphicsDevice) {
    super(device, 'zebras', { slot: 'ldr', glsl: zebraGlsl, wgsl: zebraWgsl });
  }
  get active() {
    return this.enabled && this.threshold > 0;
  }
  update() {
    this.params[0] = this.threshold;
    this.params[1] = 8;
    this.setUniform('zebraParams', this.params);
  }
}

// False colour (ARRI-style bands on the displayed signal level) and a blinking highlight
// warning on clipped channels. The ldr slot colour is linear display light, so the signal is
// its sRGB encoding; bands: <2.5 % purple, 2.5–4 % blue, 38–42 % green (middle grey),
// 52–56 % pink (one stop over / skin), 97–99 % yellow, ≥99 % red, the rest grey.
const falseColorGlsl = /* glsl */ `
  uniform vec4 falseColorParams; // x false colour on, y highlight warning on, z blink 0/1
  float fcSignal(float c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(c, 1.0 / 2.4) - 0.055; }
  vec3 fcLinear(vec3 s) { return pow(s, vec3(2.2)); }
  vec3 applyFalseColor(vec3 color, vec2 uv) {
    vec3 sig = vec3(fcSignal(color.r), fcSignal(color.g), fcSignal(color.b));
    if (falseColorParams.x > 0.5) {
      float y = dot(sig, vec3(0.2126, 0.7152, 0.0722));
      vec3 c = vec3(y * 0.85);
      if (y < 0.025) c = vec3(0.5, 0.0, 0.6);
      else if (y < 0.04) c = vec3(0.0, 0.25, 1.0);
      else if (y >= 0.38 && y < 0.42) c = vec3(0.1, 0.85, 0.2);
      else if (y >= 0.52 && y < 0.56) c = vec3(1.0, 0.45, 0.7);
      else if (y >= 0.97 && y < 0.99) c = vec3(1.0, 0.9, 0.0);
      else if (y >= 0.99) c = vec3(1.0, 0.0, 0.0);
      color = fcLinear(c);
    }
    if (falseColorParams.y > 0.5 && max(sig.r, max(sig.g, sig.b)) >= 0.99) color = falseColorParams.z > 0.5 ? vec3(1.0, 0.0, 1.0) : vec3(0.0);
    return color;
  }
`;

const falseColorWgsl = /* wgsl */ `
  uniform falseColorParams: vec4f;
  fn fcSignal(c: f32) -> f32 { return select(1.055 * pow(max(c, 0.0), 1.0 / 2.4) - 0.055, c * 12.92, c <= 0.0031308); }
  fn applyFalseColor(colorIn: vec3f, uv: vec2f) -> vec3f {
    var color = colorIn;
    let sig = vec3f(fcSignal(color.r), fcSignal(color.g), fcSignal(color.b));
    if (uniform.falseColorParams.x > 0.5) {
      let y = dot(sig, vec3f(0.2126, 0.7152, 0.0722));
      var c = vec3f(y * 0.85);
      if (y < 0.025) { c = vec3f(0.5, 0.0, 0.6); }
      else if (y < 0.04) { c = vec3f(0.0, 0.25, 1.0); }
      else if (y >= 0.38 && y < 0.42) { c = vec3f(0.1, 0.85, 0.2); }
      else if (y >= 0.52 && y < 0.56) { c = vec3f(1.0, 0.45, 0.7); }
      else if (y >= 0.97 && y < 0.99) { c = vec3f(1.0, 0.9, 0.0); }
      else if (y >= 0.99) { c = vec3f(1.0, 0.0, 0.0); }
      color = pow(c, vec3f(2.2));
    }
    if (uniform.falseColorParams.y > 0.5 && max(sig.r, max(sig.g, sig.b)) >= 0.99) {
      color = select(vec3f(0.0), vec3f(1.0, 0.0, 1.0), uniform.falseColorParams.z > 0.5);
    }
    return color;
  }
`;

/** False colour and highlight (clipping) warning; inactive (no shader cost) when both are off. */
export class FalseColorEffect extends CameraFrameEffect {
  falseColor = false;
  clipWarning = false;
  blink = 0;
  private params = new Float32Array(4);
  constructor(device: GraphicsDevice) {
    super(device, 'falseColor', { slot: 'ldr', glsl: falseColorGlsl, wgsl: falseColorWgsl });
  }
  get active() {
    return this.enabled && (this.falseColor || this.clipWarning);
  }
  update() {
    this.params[0] = this.falseColor ? 1 : 0;
    this.params[1] = this.clipWarning ? 1 : 0;
    this.params[2] = this.blink;
    this.setUniform('falseColorParams', this.params);
  }
}

// Picture-in-picture composite: the PiP camera renders through its own CameraFrame (the full
// Camera Preview pipeline) into an RGBA8 target, so that texture holds the finished, sRGB-encoded
// image. This puts it into the main view's frame at the end of its compose pass: the ldr-slot
// colour is linear display light, so the texture is decoded with the inverse of the compose
// pass's own encoding (pow 2.2) and comes out of the main view's encoding unchanged.
const pipGlsl = /* glsl */ `
  uniform sampler2D pipTexture;
  uniform vec4 pipRect;   // x, y (from the bottom), w, h in uv
  uniform vec4 pipBorder; // x, y border width in uv, z border level (linear)
  vec3 applyPipComposite(vec3 color, vec2 uv) {
    vec2 p = (uv - pipRect.xy) / pipRect.zw;
    if (p.x >= 0.0 && p.y >= 0.0 && p.x <= 1.0 && p.y <= 1.0) return pow(texture2DLod(pipTexture, p, 0.0).rgb, vec3(2.2));
    vec2 d = max(pipRect.xy - uv, uv - (pipRect.xy + pipRect.zw));
    if (d.x < pipBorder.x && d.y < pipBorder.y) return vec3(pipBorder.z);
    return color;
  }
`;

const pipWgsl = /* wgsl */ `
  var pipTexture: texture_2d<f32>;
  var pipTextureSampler: sampler;
  uniform pipRect: vec4f;
  uniform pipBorder: vec4f;
  fn applyPipComposite(color: vec3f, uv: vec2f) -> vec3f {
    let p = (uv - uniform.pipRect.xy) / uniform.pipRect.zw;
    let s = pow(textureSampleLevel(pipTexture, pipTextureSampler, clamp(p, vec2f(0.0), vec2f(1.0)), 0.0).rgb, vec3f(2.2));
    if (p.x >= 0.0 && p.y >= 0.0 && p.x <= 1.0 && p.y <= 1.0) { return s; }
    let d = max(uniform.pipRect.xy - uv, uv - (uniform.pipRect.xy + uniform.pipRect.zw));
    if (d.x < uniform.pipBorder.x && d.y < uniform.pipBorder.y) { return vec3f(uniform.pipBorder.z); }
    return color;
  }
`;

export class PipCompositeEffect extends CameraFrameEffect {
  texture: Texture | null = null;
  /** uv rect, y from the bottom */
  rect: [number, number, number, number] = [0, 0, 0, 0];
  /** border width in pixels and the output size it is converted with */
  borderPx = 1;
  outputSize: [number, number] = [1, 1];
  private r = new Float32Array(4);
  private b = new Float32Array(4);
  /** WebGPU render targets are top-origin: the compose pass's uv runs from the top there */
  private topOrigin: boolean;
  constructor(device: GraphicsDevice) {
    super(device, 'pipComposite', { slot: 'ldr', glsl: pipGlsl, wgsl: pipWgsl });
    this.enabled = false;
    this.topOrigin = !!device.isWebGPU;
  }
  get active() {
    return this.enabled && !!this.texture;
  }
  update() {
    this.r.set(this.rect);
    // rect is given y-from-the-bottom; on WebGPU the compose uv is y-from-the-top, so flip it there
    // (without this the PiP was drawn mirrored to the other half of the view from its label)
    if (this.topOrigin) this.r[1] = 1 - this.rect[1] - this.rect[3];
    this.b[0] = this.borderPx / Math.max(1, this.outputSize[0]);
    this.b[1] = this.borderPx / Math.max(1, this.outputSize[1]);
    this.b[2] = 0.18;
    this.setUniform('pipRect', this.r);
    this.setUniform('pipBorder', this.b);
    if (this.texture) this.setUniform('pipTexture', this.texture);
  }
}
