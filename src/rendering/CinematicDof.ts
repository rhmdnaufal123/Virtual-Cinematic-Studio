import {
  ADDRESS_CLAMP_TO_EDGE,
  CameraFrameEffect,
  FILTER_LINEAR,
  FRAMERESOURCE_DEPTH,
  PIXELFORMAT_RGBA16F,
  PIXELFORMAT_RGBA32F,
  PIXELFORMAT_RGBA8,
  RenderPassShaderQuad,
  RenderTarget,
  SEMANTIC_POSITION,
  ShaderUtils,
  Texture,
  type CameraComponent,
  type GraphicsDevice
} from 'playcanvas';

/**
 * Physically based depth of field with bokeh, replacing the engine's DofEffect in the camera view.
 *
 * Why not the engine effect: its circle of confusion is a linear ramp over the thin-lens depth of
 * field (a few centimetres at 85 mm T2.8), so anything just behind the focus plane - the ears and
 * hair of a face in focus - jumps to the maximum blur; the blur gathers a sparse ring kernel (25 or
 * 61 taps over up to 80 px), which shows as several displaced copies of the image ("ghost layers");
 * and the far blur and the composition pull in-focus colour across silhouettes (halos).
 *
 * This effect:
 * - CoC from the thin-lens equation, c(d) = c∞ · (1 − s/d), signed (near < 0 < far), in fractions of
 *   the image height, so a face 10 cm behind focus gets the small blur a real lens gives it.
 * - Half-resolution prefilter that weights the four source pixels by how close their CoC is to the
 *   one kept, so in-focus colour never enters the blurred layer (and a Karis weight against fireflies).
 * - Scatter-as-gather bokeh: each tap contributes to the background only if its CoC (clamped to the
 *   centre's) reaches the centre, and to the foreground only if its own near CoC reaches it. Dense
 *   kernels (22-106 taps, ~4 half-res px between rings) shaped by the aperture: circle, blades, oval
 *   or anamorphic, rotation, cat-eye clipping towards the frame edge, highlight boost.
 * - Tent post-filter, then a composition at full resolution that keeps the full-resolution CoC for
 *   the far layer (in-focus pixels stay exactly sharp) and upsamples it bilaterally (only half-res
 *   texels with a similar CoC), while the near layer spreads over in-focus pixels with its coverage.
 *
 * Runs after the temporal AA resolve and before tone mapping (HDR compose slot): it never enters
 * the TAA history, so DOF itself cannot leave trails. Disabled = no pass runs and no blur at all.
 */

export type BokehShape = 'circular' | 'hexagonal' | 'octagonal' | 'oval' | 'anamorphic' | 'custom';
export type DofQuality = 'performance' | 'balanced' | 'cinematic' | 'ultra';

export const DOF_QUALITY: Record<DofQuality, { label: string; rings: number; maxCoc: number }> = {
  /** 22 taps, max blur radius 1.4 % of the image height */
  performance: { label: 'Performance', rings: 2, maxCoc: 0.014 },
  /** 43 taps, 2.2 % */
  balanced: { label: 'Balanced', rings: 3, maxCoc: 0.022 },
  /** 71 taps, 3.2 % */
  cinematic: { label: 'Cinematic', rings: 4, maxCoc: 0.032 },
  /** 106 taps, 4.5 % */
  ultra: { label: 'Ultra', rings: 5, maxCoc: 0.045 }
};
export const DOF_QUALITY_ORDER: DofQuality[] = ['performance', 'balanced', 'cinematic', 'ultra'];

export interface BokehKernelOptions {
  rings: number;
  shape: BokehShape;
  /** Aperture blades for 'custom' (3..16); 0 = round. */
  blades: number;
  rotationDeg: number;
  /** Anamorphic squeeze of the lens (oval bokeh is 1/squeeze wide). */
  squeeze: number;
  /** false = smooth (Gaussian-weighted) blur without the hard-edged bokeh disc. */
  bokeh: boolean;
}

export function bladesFor(shape: BokehShape, custom: number): number {
  if (shape === 'hexagonal') return 6;
  if (shape === 'octagonal') return 8;
  if (shape === 'custom') return custom >= 3 ? Math.min(16, Math.round(custom)) : 0;
  return 0;
}

/**
 * Sample offsets of the bokeh kernel: [x, y, r, w] per tap. (x, y) is the offset in units of the
 * maximum CoC radius, r the aperture-norm radius of the tap (the CoC a pixel needs to reach it) and w
 * its weight. Rings of 7·k taps keep the density even, so the coverage estimate π·n/N holds.
 */
export function bokehKernel(o: BokehKernelOptions): Float32Array {
  const out: number[] = [0, 0, 0, 1];
  const n = bladesFor(o.shape, o.blades);
  const rot = (o.rotationDeg * Math.PI) / 180;
  const sx = o.shape === 'oval' ? 0.7 : o.shape === 'anamorphic' ? 1 / Math.max(1.33, o.squeeze > 1.01 ? o.squeeze : 2) : 1;
  for (let k = 1; k <= o.rings; k++) {
    const r = k / o.rings;
    const count = 7 * k;
    for (let i = 0; i < count; i++) {
      const a = ((i + (k % 2) * 0.5) / count) * Math.PI * 2;
      let rr = r;
      if (n >= 3) {
        // polygonal aperture with circumradius 1: distance to the edge along this direction
        const seg = (Math.PI * 2) / n;
        const t = (((a - rot) % seg) + seg) % seg;
        rr = (r * Math.cos(Math.PI / n)) / Math.cos(t - Math.PI / n);
      }
      let x = Math.cos(a) * rr * sx;
      let y = Math.sin(a) * rr;
      if (n < 3 && sx !== 1 && rot !== 0) {
        const c = Math.cos(rot), s = Math.sin(rot);
        [x, y] = [x * c - y * s, x * s + y * c];
      }
      out.push(x, y, r, o.bokeh ? 1 : Math.exp(-2.5 * r * r));
    }
  }
  return new Float32Array(out);
}


/**
 * DOF quality a frame renders with: the camera's own choice, else the graphics settings (lowered by
 * adaptive quality); a final render uses at least Cinematic, and a legacy 'high' bokeh at least
 * the graphics quality.
 */
export function resolveDofQuality(graphics: DofQuality | undefined, camera: 'auto' | DofQuality | undefined, legacy: 'low' | 'high' | undefined, final = false): DofQuality {
  let q: DofQuality = camera && camera !== 'auto' ? camera : (graphics ?? 'balanced');
  if (legacy === 'low' && (!camera || camera === 'auto')) q = 'performance';
  if (final && DOF_QUALITY_ORDER.indexOf(q) < DOF_QUALITY_ORDER.indexOf('cinematic')) q = 'cinematic';
  return q;
}

/** Thin-lens CoC radius as a fraction of the image height, signed (near < 0 < far). */
export function cocFraction(cocInf: number, focusM: number, depthM: number) {
  return cocInf * (1 - focusM / Math.max(depthM, 1e-4));
}

const fmt = (v: number) => (Math.abs(v) < 1e-7 ? '0.0' : v.toFixed(6));
function kernelGlsl(k: Float32Array) {
  const n = k.length / 4;
  const items: string[] = [];
  for (let i = 0; i < n; i++) items.push(`vec4(${fmt(k[i * 4])}, ${fmt(k[i * 4 + 1])}, ${fmt(k[i * 4 + 2])}, ${fmt(k[i * 4 + 3])})`);
  return `const int CDOF_N = ${n};\nconst vec4 cdofKernel[${n}] = vec4[${n}](${items.join(',\n')});`;
}
function kernelWgsl(k: Float32Array) {
  const n = k.length / 4;
  const items: string[] = [];
  for (let i = 0; i < n; i++) items.push(`vec4f(${fmt(k[i * 4])}, ${fmt(k[i * 4 + 1])}, ${fmt(k[i * 4 + 2])}, ${fmt(k[i * 4 + 3])})`);
  return `const CDOF_N: i32 = ${n};\nvar<private> cdofKernel: array<vec4f, ${n}> = array<vec4f, ${n}>(${items.join(',\n')});`;
}

// CoC is stored encoded in [0, 1] (0.5 = in focus) so 8-bit fallback targets keep the sign.

const prefilterGlsl = /* glsl */ `
  #include "screenDepthPS"
  uniform sampler2D sourceTexture;
  uniform vec4 cdofParams;   // x focus (m), y c-infinity (height fraction), z max CoC, w near blur on
  uniform vec4 cdofSource;   // source w, h, 1/w, 1/h
  uniform vec4 cdofHalf;     // half-res w, h, 1/w, 1/h
  uniform float cdofExposure;
  varying vec2 uv0;
  float cdofCoc(vec2 uv) {
    float d = getLinearScreenDepth(uv);
    float c = clamp(cdofParams.y * (1.0 - cdofParams.x / max(d, 1e-4)), -cdofParams.z, cdofParams.z);
    return c < 0.0 ? c * cdofParams.w : c;
  }
  float cdofLuma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
  void main() {
    vec2 o = cdofSource.zw * 0.5;
    vec2 u0 = uv0 + vec2(-o.x, -o.y), u1 = uv0 + vec2(o.x, -o.y), u2 = uv0 + vec2(-o.x, o.y), u3 = uv0 + vec2(o.x, o.y);
    vec3 c0 = texture2DLod(sourceTexture, u0, 0.0).rgb, c1 = texture2DLod(sourceTexture, u1, 0.0).rgb;
    vec3 c2 = texture2DLod(sourceTexture, u2, 0.0).rgb, c3 = texture2DLod(sourceTexture, u3, 0.0).rgb;
    float k0 = cdofCoc(u0), k1 = cdofCoc(u1), k2 = cdofCoc(u2), k3 = cdofCoc(u3);
    float kmin = min(min(k0, k1), min(k2, k3)), kmax = max(max(k0, k1), max(k2, k3));
    float coc = (-kmin > kmax) ? kmin : kmax;
    // only pixels of the same depth layer: no in-focus colour leaks into the blur
    float tol = max(abs(coc) * 0.5, 2.0 * cdofHalf.w);
    float e = cdofExposure;
    float w0 = (1.0 - clamp(abs(k0 - coc) / tol, 0.0, 1.0)) / (1.0 + cdofLuma(c0) * e);
    float w1 = (1.0 - clamp(abs(k1 - coc) / tol, 0.0, 1.0)) / (1.0 + cdofLuma(c1) * e);
    float w2 = (1.0 - clamp(abs(k2 - coc) / tol, 0.0, 1.0)) / (1.0 + cdofLuma(c2) * e);
    float w3 = (1.0 - clamp(abs(k3 - coc) / tol, 0.0, 1.0)) / (1.0 + cdofLuma(c3) * e);
    float ws = w0 + w1 + w2 + w3;
    vec3 avg = ws > 1e-5 ? (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / ws : (c0 + c1 + c2 + c3) * 0.25;
    gl_FragColor = vec4(avg, coc / cdofParams.z * 0.5 + 0.5);
  }
`;

const prefilterWgsl = /* wgsl */ `
  #include "screenDepthPS"
  var sourceTexture: texture_2d<f32>;
  var sourceTextureSampler: sampler;
  uniform cdofParams: vec4f;
  uniform cdofSource: vec4f;
  uniform cdofHalf: vec4f;
  uniform cdofExposure: f32;
  varying uv0: vec2f;
  fn cdofCoc(uv: vec2f) -> f32 {
    let d = getLinearScreenDepth(uv);
    let c = clamp(uniform.cdofParams.y * (1.0 - uniform.cdofParams.x / max(d, 1e-4)), -uniform.cdofParams.z, uniform.cdofParams.z);
    return select(c, c * uniform.cdofParams.w, c < 0.0);
  }
  fn cdofLuma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }
  fn cdofW(k: f32, coc: f32, tol: f32, c: vec3f) -> f32 {
    return (1.0 - clamp(abs(k - coc) / tol, 0.0, 1.0)) / (1.0 + cdofLuma(c) * uniform.cdofExposure);
  }
  @fragment
  fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;
    let uv = input.uv0;
    let o = uniform.cdofSource.zw * 0.5;
    let u0 = uv + vec2f(-o.x, -o.y);
    let u1 = uv + vec2f(o.x, -o.y);
    let u2 = uv + vec2f(-o.x, o.y);
    let u3 = uv + vec2f(o.x, o.y);
    let c0 = textureSampleLevel(sourceTexture, sourceTextureSampler, u0, 0.0).rgb;
    let c1 = textureSampleLevel(sourceTexture, sourceTextureSampler, u1, 0.0).rgb;
    let c2 = textureSampleLevel(sourceTexture, sourceTextureSampler, u2, 0.0).rgb;
    let c3 = textureSampleLevel(sourceTexture, sourceTextureSampler, u3, 0.0).rgb;
    let k0 = cdofCoc(u0);
    let k1 = cdofCoc(u1);
    let k2 = cdofCoc(u2);
    let k3 = cdofCoc(u3);
    let kmin = min(min(k0, k1), min(k2, k3));
    let kmax = max(max(k0, k1), max(k2, k3));
    let coc = select(kmax, kmin, -kmin > kmax);
    let tol = max(abs(coc) * 0.5, 2.0 * uniform.cdofHalf.w);
    let w0 = cdofW(k0, coc, tol, c0);
    let w1 = cdofW(k1, coc, tol, c1);
    let w2 = cdofW(k2, coc, tol, c2);
    let w3 = cdofW(k3, coc, tol, c3);
    let ws = w0 + w1 + w2 + w3;
    var avg = (c0 + c1 + c2 + c3) * 0.25;
    if (ws > 1e-5) {
      avg = (c0 * w0 + c1 * w1 + c2 * w2 + c3 * w3) / ws;
    }
    output.color = vec4f(avg, coc / uniform.cdofParams.z * 0.5 + 0.5);
    return output;
  }
`;

const blurGlsl = (kernel: string) => /* glsl */ `
  uniform sampler2D prefilterTexture;
  uniform vec4 cdofParams;
  uniform vec4 cdofHalf;
  uniform vec4 cdofBokeh;   // x highlight threshold, y highlight boost, z cat-eye, w exposure
  varying vec2 uv0;
  ${kernel}
  void main() {
    float maxCoc = cdofParams.z;
    vec4 s0 = texture2DLod(prefilterTexture, uv0, 0.0);
    float coc0 = (s0.a - 0.5) * 2.0 * maxCoc;
    float margin = 2.0 * cdofHalf.w;
    vec2 toUv = vec2(cdofHalf.y * cdofHalf.z, 1.0) * maxCoc;
    vec2 sp = (uv0 - 0.5) * vec2(cdofHalf.x * cdofHalf.w, 1.0);
    vec4 bg = vec4(0.0);
    vec4 fg = vec4(0.0);
    float fgN = 0.0;
    float nAll = 0.0;
    for (int i = 0; i < CDOF_N; i++) {
      vec4 k = cdofKernel[i];
      // mechanical vignetting: the rear of the lens clips the aperture towards the frame edge
      if (i > 0 && cdofBokeh.z > 0.0 && length(k.xy + sp * cdofBokeh.z * 2.2) > 1.0) continue;
      nAll += 1.0;
      vec4 s = texture2DLod(prefilterTexture, uv0 + k.xy * toUv, 0.0);
      float coc = (s.a - 0.5) * 2.0 * maxCoc;
      float dist = k.z * maxCoc;
      float bw = clamp((max(min(coc0, coc), 0.0) - dist + margin) / margin, 0.0, 1.0);
      float fw = clamp((-coc - dist + margin) / margin, 0.0, 1.0) * step(cdofHalf.w, -coc);
      float l = dot(s.rgb, vec3(0.2126, 0.7152, 0.0722)) * cdofBokeh.w;
      // highlight boost (artistic): bright taps weigh in proportion to their brightness, so a small
      // bright source keeps enough energy to read as a disc instead of fading into the average
      float hl = 1.0 + cdofBokeh.y * smoothstep(cdofBokeh.x, cdofBokeh.x * 2.0 + 1e-3, l) * min(l, 32.0) * 8.0;
      bg += vec4(s.rgb, 1.0) * (bw * hl * k.w);
      fg += vec4(s.rgb, 1.0) * (fw * hl * k.w);
      fgN += fw;
    }
    vec3 b = bg.a > 0.0 ? bg.rgb / bg.a : s0.rgb;
    vec3 f = fg.a > 0.0 ? fg.rgb / fg.a : b;
    float a = clamp(fgN * 3.14159265 / max(nAll, 1.0), 0.0, 1.0);
    gl_FragColor = vec4(mix(b, f, a), a);
  }
`;

const blurWgsl = (kernel: string) => /* wgsl */ `
  var prefilterTexture: texture_2d<f32>;
  var prefilterTextureSampler: sampler;
  uniform cdofParams: vec4f;
  uniform cdofHalf: vec4f;
  uniform cdofBokeh: vec4f;
  varying uv0: vec2f;
  ${kernel}
  @fragment
  fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;
    let uv = input.uv0;
    let maxCoc = uniform.cdofParams.z;
    let s0 = textureSampleLevel(prefilterTexture, prefilterTextureSampler, uv, 0.0);
    let coc0 = (s0.a - 0.5) * 2.0 * maxCoc;
    let margin = 2.0 * uniform.cdofHalf.w;
    let toUv = vec2f(uniform.cdofHalf.y * uniform.cdofHalf.z, 1.0) * maxCoc;
    let sp = (uv - 0.5) * vec2f(uniform.cdofHalf.x * uniform.cdofHalf.w, 1.0);
    var bg = vec4f(0.0);
    var fg = vec4f(0.0);
    var fgN = 0.0;
    var nAll = 0.0;
    for (var i: i32 = 0; i < CDOF_N; i = i + 1) {
      let k = cdofKernel[i];
      if (i > 0 && uniform.cdofBokeh.z > 0.0 && length(k.xy + sp * uniform.cdofBokeh.z * 2.2) > 1.0) {
        continue;
      }
      nAll = nAll + 1.0;
      let s = textureSampleLevel(prefilterTexture, prefilterTextureSampler, uv + k.xy * toUv, 0.0);
      let coc = (s.a - 0.5) * 2.0 * maxCoc;
      let dist = k.z * maxCoc;
      let bw = clamp((max(min(coc0, coc), 0.0) - dist + margin) / margin, 0.0, 1.0);
      let fw = clamp((-coc - dist + margin) / margin, 0.0, 1.0) * step(uniform.cdofHalf.w, -coc);
      let l = dot(s.rgb, vec3f(0.2126, 0.7152, 0.0722)) * uniform.cdofBokeh.w;
      let hl = 1.0 + uniform.cdofBokeh.y * smoothstep(uniform.cdofBokeh.x, uniform.cdofBokeh.x * 2.0 + 1e-3, l) * min(l, 32.0) * 8.0;
      bg = bg + vec4f(s.rgb, 1.0) * (bw * hl * k.w);
      fg = fg + vec4f(s.rgb, 1.0) * (fw * hl * k.w);
      fgN = fgN + fw;
    }
    var b = s0.rgb;
    if (bg.a > 0.0) { b = bg.rgb / bg.a; }
    var f = b;
    if (fg.a > 0.0) { f = fg.rgb / fg.a; }
    let a = clamp(fgN * 3.14159265 / max(nAll, 1.0), 0.0, 1.0);
    output.color = vec4f(mix(b, f, a), a);
    return output;
  }
`;

const postGlsl = /* glsl */ `
  uniform sampler2D blurTexture;
  uniform vec4 cdofHalf;
  varying vec2 uv0;
  void main() {
    vec2 d = cdofHalf.zw * 0.5;
    gl_FragColor = 0.25 * (texture2DLod(blurTexture, uv0 + vec2(-d.x, -d.y), 0.0) + texture2DLod(blurTexture, uv0 + vec2(d.x, -d.y), 0.0) + texture2DLod(blurTexture, uv0 + vec2(-d.x, d.y), 0.0) + texture2DLod(blurTexture, uv0 + vec2(d.x, d.y), 0.0));
  }
`;

const postWgsl = /* wgsl */ `
  var blurTexture: texture_2d<f32>;
  var blurTextureSampler: sampler;
  uniform cdofHalf: vec4f;
  varying uv0: vec2f;
  @fragment
  fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;
    let uv = input.uv0;
    let d = uniform.cdofHalf.zw * 0.5;
    output.color = 0.25 * (textureSampleLevel(blurTexture, blurTextureSampler, uv + vec2f(-d.x, -d.y), 0.0) + textureSampleLevel(blurTexture, blurTextureSampler, uv + vec2f(d.x, -d.y), 0.0) + textureSampleLevel(blurTexture, blurTextureSampler, uv + vec2f(-d.x, d.y), 0.0) + textureSampleLevel(blurTexture, blurTextureSampler, uv + vec2f(d.x, d.y), 0.0));
    return output;
  }
`;

// Composition (HDR slot, full resolution). The far layer uses the full-resolution CoC, so in-focus
// pixels stay exactly sharp; its colour is upsampled from the four nearest half-res texels weighted by
// CoC similarity (no in-focus colour around a silhouette). The near layer spreads with its coverage.
const composeGlsl = /* glsl */ `
  uniform sampler2D cdofTexture;
  uniform sampler2D cdofCocTexture;
  uniform vec4 cdofParams;
  uniform vec4 cdofHalf;
  vec3 dCdofBlur;
  float dCdofCoc;
  float cdofFullCoc(vec2 uv) {
    float d = getLinearScreenDepth(uv);
    float c = clamp(cdofParams.y * (1.0 - cdofParams.x / max(d, 1e-4)), -cdofParams.z, cdofParams.z);
    return c < 0.0 ? c * cdofParams.w : c;
  }
  vec3 applyCineDof(vec3 color, vec2 uv) {
    float coc = cdofFullCoc(uv);
    dCdofCoc = coc;
    vec4 near = texture2DLod(cdofTexture, uv, 0.0);
    vec2 p = uv * cdofHalf.xy - 0.5;
    vec2 f = fract(p);
    vec2 base = (floor(p) + 0.5) * cdofHalf.zw;
    float tol = max(abs(coc) * 0.5, 2.0 * cdofHalf.w);
    vec3 far = vec3(0.0);
    float ws = 0.0;
    for (int j = 0; j < 4; j++) {
      vec2 o = vec2(float(j - (j / 2) * 2), float(j / 2));
      vec2 tuv = base + o * cdofHalf.zw;
      float bil = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y);
      float tc = (texture2DLod(cdofCocTexture, tuv, 0.0).a - 0.5) * 2.0 * cdofParams.z;
      float w = bil * (1.0 - clamp(abs(tc - coc) / tol, 0.0, 1.0));
      far += texture2DLod(cdofTexture, tuv, 0.0).rgb * w;
      ws += w;
    }
    // no half-res texel of this depth layer nearby (thin silhouette): keep the pixel itself
    far = ws > 1e-4 ? far / ws : color;
    float px = sceneTextureSize.w;
    float ffa = smoothstep(px, 3.0 * px, coc);
    vec3 r = mix(color, far, ffa);
    r = mix(r, near.rgb, near.a);
    dCdofBlur = mix(far, near.rgb, near.a);
    return r;
  }
  vec3 debugCinedofcoc() {
    float c = dCdofCoc / cdofParams.z;
    return vec3(max(c, 0.0), max(-c, 0.0), 0.0);
  }
  vec3 debugCinedofblur() {
    return dCdofBlur;
  }
`;

const composeWgsl = /* wgsl */ `
  var cdofTexture: texture_2d<f32>;
  var cdofTextureSampler: sampler;
  var cdofCocTexture: texture_2d<f32>;
  var cdofCocTextureSampler: sampler;
  uniform cdofParams: vec4f;
  uniform cdofHalf: vec4f;
  var<private> dCdofBlur: vec3f;
  var<private> dCdofCoc: f32;
  fn cdofFullCoc(uv: vec2f) -> f32 {
    let d = getLinearScreenDepth(uv);
    let c = clamp(uniform.cdofParams.y * (1.0 - uniform.cdofParams.x / max(d, 1e-4)), -uniform.cdofParams.z, uniform.cdofParams.z);
    return select(c, c * uniform.cdofParams.w, c < 0.0);
  }
  fn applyCineDof(color: vec3f, uv: vec2f) -> vec3f {
    let coc = cdofFullCoc(uv);
    dCdofCoc = coc;
    let near = textureSampleLevel(cdofTexture, cdofTextureSampler, uv, 0.0);
    let p = uv * uniform.cdofHalf.xy - 0.5;
    let f = fract(p);
    let base = (floor(p) + 0.5) * uniform.cdofHalf.zw;
    let tol = max(abs(coc) * 0.5, 2.0 * uniform.cdofHalf.w);
    var far = vec3f(0.0);
    var ws = 0.0;
    for (var j: i32 = 0; j < 4; j = j + 1) {
      let o = vec2f(f32(j % 2), f32(j / 2));
      let tuv = base + o * uniform.cdofHalf.zw;
      let bil = select(1.0 - f.x, f.x, o.x > 0.5) * select(1.0 - f.y, f.y, o.y > 0.5);
      let tc = (textureSampleLevel(cdofCocTexture, cdofCocTextureSampler, tuv, 0.0).a - 0.5) * 2.0 * uniform.cdofParams.z;
      let w = bil * (1.0 - clamp(abs(tc - coc) / tol, 0.0, 1.0));
      far = far + textureSampleLevel(cdofTexture, cdofTextureSampler, tuv, 0.0).rgb * w;
      ws = ws + w;
    }
    far = select(color, far / max(ws, 1e-5), ws > 1e-4);
    let px = uniform.sceneTextureSize.w;
    let ffa = smoothstep(px, 3.0 * px, coc);
    var r = mix(color, far, ffa);
    r = mix(r, near.rgb, near.a);
    dCdofBlur = mix(far, near.rgb, near.a);
    return r;
  }
  fn debugCinedofcoc() -> vec3f {
    let c = dCdofCoc / uniform.cdofParams.z;
    return vec3f(max(c, 0.0), max(-c, 0.0), 0.0);
  }
  fn debugCinedofblur() -> vec3f {
    return dCdofBlur;
  }
`;

type DepthResource = { texture: Texture; defines: Map<string, string>; key: string };

class CdofPass extends RenderPassShaderQuad {
  onExecute: (() => void) | null = null;
  constructor(device: GraphicsDevice, name: string, glsl: string, wgsl: string, defines?: Map<string, string>) {
    super(device);
    this.shader = ShaderUtils.createShader(device, {
      uniqueName: name,
      attributes: { aPosition: SEMANTIC_POSITION },
      vertexChunk: 'quadVS',
      fragmentGLSL: glsl,
      fragmentWGSL: wgsl,
      fragmentDefines: defines
    } as never);
  }
  execute() {
    this.onExecute?.();
    super.execute();
  }
}

let kernelUid = 0;
const kernelIds = new Map<string, number>();

export class CinematicDofEffect extends CameraFrameEffect {
  /** Focus distance (m). */
  focusDistance = 2;
  /** Blur radius of a point at infinity, as a fraction of the image height (thin lens). */
  cocInfinity = 0.01;
  /** Artistic multiplier on the CoC (1 = physically correct). */
  intensity = 1;
  nearBlur = true;
  quality: DofQuality = 'balanced';
  shape: BokehShape = 'circular';
  blades = 9;
  rotation = 0;
  squeeze = 1;
  bokeh = true;
  highlightThreshold = 1;
  highlightBoost = 0;
  catEye = 0;
  /** Exposure of the frame (read from the renderer each frame), so the highlight threshold is display-referred. */
  private exposure = 1;

  private targets: RenderTarget[] = [];
  private prefilter: CdofPass | null = null;
  private blur: CdofPass | null = null;
  private post: CdofPass | null = null;
  private sceneTexture: Texture | null = null;
  private kernelKey = '';
  private params = new Float32Array(4);
  private half = new Float32Array(4);
  private source = new Float32Array(4);
  private bokehParams = new Float32Array(4);
  private camParams = new Float32Array(4);

  constructor(
    device: GraphicsDevice,
    private cameraComponent: CameraComponent
  ) {
    super(device, 'cineDof', { slot: 'hdr', glsl: composeGlsl, wgsl: composeWgsl, requires: [FRAMERESOURCE_DEPTH], debugViews: ['cinedofcoc', 'cinedofblur'] });
    this.enabled = false;
  }

  /** CoC the kernel can represent: the quality's maximum, scaled by the intensity. */
  get maxCoc() {
    return DOF_QUALITY[this.quality].maxCoc;
  }

  buildKey() {
    return this.kernelOptionsKey();
  }

  private kernelOptions(): BokehKernelOptions {
    return { rings: DOF_QUALITY[this.quality].rings, shape: this.shape, blades: this.blades, rotationDeg: this.rotation, squeeze: this.squeeze, bokeh: this.bokeh };
  }
  private kernelOptionsKey() {
    const k = this.kernelOptions();
    return `${k.rings}-${k.shape}-${bladesFor(k.shape, k.blades)}-${Math.round(k.rotationDeg)}-${k.squeeze.toFixed(2)}-${k.bokeh}`;
  }

  private makeTarget(name: string) {
    // the CoC and the near coverage live in alpha: the frame's own HDR format is usually RG11B10
    // (no alpha), so use RGBA16F / RGBA32F like the TAA history, else RGBA8 (CoC is encoded 0..1)
    const format = this.device.getRenderableHdrFormat([PIXELFORMAT_RGBA16F, PIXELFORMAT_RGBA32F], true) ?? PIXELFORMAT_RGBA8;
    const rt = new RenderTarget({
      colorBuffer: new Texture(this.device, { name, width: 1, height: 1, format, mipmaps: false, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR, addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE }),
      depth: false,
      stencil: false
    });
    this.targets.push(rt);
    return rt;
  }

  createPasses(resources: { depth?: DepthResource }, passes: { postResolve: unknown[] }) {
    const device = this.device;
    const depth = resources.depth!;

    this.kernelKey = this.kernelOptionsKey();
    if (!kernelIds.has(this.kernelKey)) kernelIds.set(this.kernelKey, ++kernelUid);
    const kid = kernelIds.get(this.kernelKey)!;
    const kernel = bokehKernel(this.kernelOptions());
    const defines = new Map(depth.defines);

    const preRt = this.makeTarget('CineDofPrefilter');
    const blurRt = this.makeTarget('CineDofBlur');
    const postRt = this.makeTarget('CineDofPost');
    const scope = device.scope;
    const id = (n: string) => scope.resolve(n);
    const pParams = id('cdofParams'), pHalf = id('cdofHalf'), pSource = id('cdofSource'), pExp = id('cdofExposure'), pBokeh = id('cdofBokeh'), pCam = id('camera_params');
    const tSource = id('sourceTexture'), tPre = id('prefilterTexture'), tBlur = id('blurTexture');
    const pSceneExposure = id('exposure');

    const setHalf = (rt: RenderTarget) => {
      const w = Math.max(1, rt.width), h = Math.max(1, rt.height);
      this.half[0] = w; this.half[1] = h; this.half[2] = 1 / w; this.half[3] = 1 / h;
      pHalf.setValue(this.half);
      pParams.setValue(this.params);
    };

    this.prefilter = new CdofPass(device, `CineDofPrefilter${depth.key}`, prefilterGlsl, prefilterWgsl, defines);
    this.prefilter.init(preRt, { resizeSource: depth.texture, scaleX: 0.5, scaleY: 0.5 });
    this.prefilter.onExecute = () => {
      const src = this.sceneTexture!;
      this.source[0] = src.width; this.source[1] = src.height; this.source[2] = 1 / src.width; this.source[3] = 1 / src.height;
      tSource.setValue(src);
      pSource.setValue(this.source);
      // the exposure the renderer applied to this camera (scene exposure × camera exposure scale)
      const ev = pSceneExposure.value as unknown;
      this.exposure = typeof ev === 'number' && ev > 0 ? ev : 1;
      this.bokehParams[3] = this.exposure;
      // anti-firefly (Karis) weighting of the prefilter: it also dims small highlights, so it is
      // off when highlights should bloom into bokeh discs (energy-preserving average instead)
      pExp.setValue(this.bokeh && this.highlightBoost > 0 ? 0 : this.exposure);
      pCam.setValue(this.cameraComponent.camera.fillShaderParams(this.camParams));
      setHalf(preRt);
    };

    this.blur = new CdofPass(device, `CineDofBlur-${kid}`, blurGlsl(kernelGlsl(kernel)), blurWgsl(kernelWgsl(kernel)));
    this.blur.init(blurRt, { resizeSource: depth.texture, scaleX: 0.5, scaleY: 0.5 });
    this.blur.onExecute = () => {
      tPre.setValue(preRt.colorBuffer);
      pBokeh.setValue(this.bokehParams);
      setHalf(blurRt);
    };

    this.post = new CdofPass(device, 'CineDofPost', postGlsl, postWgsl);
    this.post.init(postRt, { resizeSource: depth.texture, scaleX: 0.5, scaleY: 0.5 });
    this.post.onExecute = () => {
      tBlur.setValue(blurRt.colorBuffer);
      setHalf(postRt);
    };

    passes.postResolve.push(this.prefilter, this.blur, this.post);
    this.setUniform('cdofTexture', postRt.colorBuffer);
    this.setUniform('cdofCocTexture', preRt.colorBuffer);
  }

  destroyPasses() {
    this.prefilter?.destroy();
    this.blur?.destroy();
    this.post?.destroy();
    this.prefilter = this.blur = this.post = null;
    for (const rt of this.targets) {
      rt.destroyTextureBuffers();
      rt.destroy();
    }
    this.targets.length = 0;
  }

  update() {
    const max = this.maxCoc;
    this.params[0] = Math.max(0.01, this.focusDistance);
    this.params[1] = Math.max(0, this.cocInfinity * this.intensity);
    this.params[2] = max;
    this.params[3] = this.nearBlur ? 1 : 0;
    this.bokehParams[0] = Math.max(0.01, this.highlightThreshold);
    this.bokehParams[1] = this.bokeh ? Math.max(0, this.highlightBoost) : 0;
    this.bokehParams[2] = Math.max(0, Math.min(1, this.catEye));
    this.bokehParams[3] = this.exposure;
    this.setUniform('cdofParams', this.params);
    // half-res size for the composition (the post target's size, set before the frame renders)
    const rt = this.targets[2];
    if (rt) {
      const w = Math.max(1, rt.width), h = Math.max(1, rt.height);
      this.half[0] = w; this.half[1] = h; this.half[2] = 1 / w; this.half[3] = 1 / h;
    }
    this.setUniform('cdofHalf', this.half);
  }

  frameUpdate(frame: { sceneTexture: Texture; sceneWidth: number; sceneHeight: number }) {
    this.sceneTexture = frame.sceneTexture;
    // the half-res size the passes render at this frame
    const w = Math.max(1, Math.floor(frame.sceneWidth * 0.5)), h = Math.max(1, Math.floor(frame.sceneHeight * 0.5));
    this.half[0] = w; this.half[1] = h; this.half[2] = 1 / w; this.half[3] = 1 / h;
    this.setUniform('cdofHalf', this.half);
  }
}
