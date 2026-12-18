import {
  ADDRESS_CLAMP_TO_EDGE,
  CameraFrameEffect,
  FILTER_NEAREST,
  PIXELFORMAT_RGBA16F,
  PIXELFORMAT_RGBA32F,
  PIXELFORMAT_RGBA8,
  RenderPassShaderQuad,
  RenderTarget,
  SEMANTIC_POSITION,
  ShaderUtils,
  Texture,
  type GraphicsDevice
} from 'playcanvas';

/**
 * Exposure meter: reads the rendered scene, not the camera settings.
 *
 * Every few frames two tiny passes average the frame's HDR scene colour into a GRID_W × GRID_H
 * grid: one keeps the linear value times the exposure the renderer applied (display-referred
 * linear: 0.18 = middle grey), the other runs it through the camera's own tone curve and sRGB
 * encoding (the displayed value, before creative grading / LUT). Both are read back
 * asynchronously (no pipeline stall) and the meter, histograms and clip statistics are computed
 * from them on the CPU by the pure functions below.
 *
 * Off = inactive effect: no passes exist and nothing is read back.
 */

export const GRID_W = 96;
export const GRID_H = 54;

export type MeterMode = 'evaluative' | 'center' | 'spot' | 'highlight';

export interface MeterSample {
  w: number;
  h: number;
  /** display-referred linear RGB (scene × applied exposure), RGBA per cell */
  lin: Float32Array;
  /** displayed sRGB 0–255 after the tone curve, RGBA per cell */
  disp: Uint8Array;
  /** the exposure multiplier the renderer applied */
  exposure: number;
  at: number;
}

export interface MeterReading {
  /** stops the image is off from correct for the mode (+ = over, − = under) */
  offset: number;
  status: 'under' | 'proper' | 'over';
  /** metered display-referred luminance for the mode (0.18 = middle grey) */
  luminance: number;
  /** % of cells with a clipped channel (displayed ≥ 250/255) */
  clipped: number;
  /** % of cells crushed to black (displayed luma ≤ 4/255) */
  crushed: number;
  /** 64-bin histograms of the displayed image: luma, R, G, B */
  hist: { l: Uint16Array; r: Uint16Array; g: Uint16Array; b: Uint16Array };
}

/** Within ±0.5 stop counts as properly exposed. */
export const PROPER_TOLERANCE = 0.5;
/** Middle grey, display-referred linear. */
export const MIDDLE_GREY = 0.18;
/**
 * Highlight priority places the brightest 0.5 % of the frame this many stops over middle grey
 * (the linear level filmic curves bring to about 95 % output), so highlights keep detail.
 */
export const HIGHLIGHT_HEADROOM = 2.5;

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/** Weight of a cell for a mode: evaluative = mild centre bias, centre = strong, spot = disc. */
export function cellWeight(mode: MeterMode, u: number, v: number, spot: [number, number] | null, aspect: number): number {
  const dx = (u - 0.5) * aspect;
  const dy = v - 0.5;
  if (mode === 'center') return Math.exp(-(dx * dx + dy * dy) / (2 * 0.18 * 0.18));
  if (mode === 'spot') {
    const s = spot ?? [0.5, 0.5];
    const sx = (u - s[0]) * aspect;
    const sy = v - s[1];
    // 3 % of the frame height radius, like a 3° spot on a normal lens
    return sx * sx + sy * sy <= 0.045 * 0.045 ? 1 : 0;
  }
  // evaluative: everything counts, the centre a little more
  return 0.6 + 0.4 * Math.exp(-(dx * dx + dy * dy) / (2 * 0.35 * 0.35));
}

export interface MeterOptions {
  mode: MeterMode;
  /** spot position in frame (gate) uv, y down */
  spot: [number, number] | null;
  /** camera gate inside the rendered canvas, uv with y down (default: whole frame) */
  gate?: { x: number; y: number; w: number; h: number };
  /** readback row 0 is the top of the image (WebGPU) rather than the bottom (WebGL) */
  topDown?: boolean;
}

/**
 * The meter: exposure offset in stops for a mode, over the cells inside the camera gate.
 * Average modes take the weighted mean of log2(luminance) (a geometric mean, like an averaging
 * meter), with the darkest and brightest 2 % trimmed for evaluative, and compare it with middle
 * grey: offset = log2(L / 0.18). Highlight priority compares the 99.5th percentile with
 * 0.18 · 2^HIGHLIGHT_HEADROOM.
 */
export function meter(sample: MeterSample, o: MeterOptions): MeterReading {
  const { w, h, lin, disp } = sample;
  const g = o.gate ?? { x: 0, y: 0, w: 1, h: 1 };
  const aspect = (w * g.w) / (h * g.h);
  const cells: Array<{ i: number; gu: number; gv: number }> = [];
  for (let y = 0; y < h; y++) {
    const vTop = o.topDown ? (y + 0.5) / h : 1 - (y + 0.5) / h;
    const gv = (vTop - g.y) / g.h;
    if (gv < 0 || gv > 1) continue;
    for (let x = 0; x < w; x++) {
      const gu = ((x + 0.5) / w - g.x) / g.w;
      if (gu < 0 || gu > 1) continue;
      cells.push({ i: y * w + x, gu, gv });
    }
  }
  if (!cells.length) return finish(0, MIDDLE_GREY, disp, []);
  const L = (i: number) => Math.max(1e-6, luma(lin[i * 4], lin[i * 4 + 1], lin[i * 4 + 2]));
  const idx = cells.map((c) => c.i);
  if (o.mode === 'highlight') {
    const sorted = Float32Array.from(idx, L).sort();
    const luminance = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.995))];
    return finish(Math.log2(luminance / (MIDDLE_GREY * Math.pow(2, HIGHLIGHT_HEADROOM))), luminance, disp, idx);
  }
  const items: Array<[number, number]> = [];
  for (const c of cells) {
    const wgt = cellWeight(o.mode, c.gu, c.gv, o.spot, aspect);
    if (wgt > 0) items.push([Math.log2(L(c.i)), wgt]);
  }
  if (!items.length) return finish(0, MIDDLE_GREY, disp, idx);
  if (o.mode === 'evaluative' && items.length > 50) {
    items.sort((p, q) => p[0] - q[0]);
    const cut = Math.floor(items.length * 0.02);
    items.splice(items.length - cut, cut);
    items.splice(0, cut);
  }
  let sw = 0;
  let sum = 0;
  for (const [l, wgt] of items) {
    sum += l * wgt;
    sw += wgt;
  }
  const luminance = Math.pow(2, sum / sw);
  return finish(Math.log2(luminance / MIDDLE_GREY), luminance, disp, idx);
}

function finish(offset: number, luminance: number, disp: Uint8Array, idx: number[]): MeterReading {
  const hist = histograms(disp, idx);
  let clipped = 0;
  let crushed = 0;
  for (const i of idx) {
    const r = disp[i * 4];
    const g = disp[i * 4 + 1];
    const b = disp[i * 4 + 2];
    if (r >= 250 || g >= 250 || b >= 250) clipped++;
    if (luma(r, g, b) <= 4) crushed++;
  }
  const n = Math.max(1, idx.length);
  return { offset, status: exposureStatus(offset), luminance, clipped: (100 * clipped) / n, crushed: (100 * crushed) / n, hist };
}

export function exposureStatus(offset: number): MeterReading['status'] {
  return offset > PROPER_TOLERANCE ? 'over' : offset < -PROPER_TOLERANCE ? 'under' : 'proper';
}

/** 64-bin histograms of displayed 8-bit values (luma and per channel) over the given cells. */
export function histograms(disp: Uint8Array, idx: number[]) {
  const l = new Uint16Array(64);
  const r = new Uint16Array(64);
  const g = new Uint16Array(64);
  const b = new Uint16Array(64);
  for (const i of idx) {
    const R = disp[i * 4];
    const G = disp[i * 4 + 1];
    const B = disp[i * 4 + 2];
    r[R >> 2]++;
    g[G >> 2]++;
    b[B >> 2]++;
    l[Math.min(255, Math.round(luma(R, G, B))) >> 2]++;
  }
  return { l, r, g, b };
}

/** IEEE half → float (RGBA16F readback). */
export function halfToFloat(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x3ff;
  if (e === 0) return s * Math.pow(2, -14) * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * Math.pow(2, e - 15) * (1 + f / 1024);
}

// ───────────────────────────── GPU passes ─────────────────────────────

// average of a 4×4 tap grid over the cell (bilinear taps cover 8×8 source pixels)
const avgGlsl = /* glsl */ `
  uniform sampler2D meterSource;
  uniform vec4 meterCell; // xy cell size in uv
  vec3 meterAverage(vec2 uv) {
    vec3 s = vec3(0.0);
    for (int j = 0; j < 4; j++)
      for (int i = 0; i < 4; i++) {
        vec2 o = (vec2(float(i), float(j)) + 0.5) / 4.0 - 0.5;
        s += max(texture2DLod(meterSource, uv + o * meterCell.xy, 0.0).rgb, vec3(0.0));
      }
    return s / 16.0;
  }
`;
const avgWgsl = /* wgsl */ `
  var meterSource: texture_2d<f32>;
  var meterSourceSampler: sampler;
  uniform meterCell: vec4f;
  fn meterAverage(uv: vec2f) -> vec3f {
    var s = vec3f(0.0);
    for (var j = 0; j < 4; j++) {
      for (var i = 0; i < 4; i++) {
        let o = (vec2f(f32(i), f32(j)) + 0.5) / 4.0 - 0.5;
        s = s + max(textureSampleLevel(meterSource, meterSourceSampler, uv + o * uniform.meterCell.xy, 0.0).rgb, vec3f(0.0));
      }
    }
    return s / 16.0;
  }
`;

const linGlsl = /* glsl */ `
  ${avgGlsl}
  uniform float meterExposure;
  varying vec2 uv0;
  void main() { gl_FragColor = vec4(meterAverage(uv0) * meterExposure, 1.0); }
`;
const linWgsl = /* wgsl */ `
  ${avgWgsl}
  uniform meterExposure: f32;
  varying uv0: vec2f;
  @fragment
  fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;
    output.color = vec4f(meterAverage(input.uv0) * uniform.meterExposure, 1.0);
    return output;
  }
`;

// the camera's tone curve (engine chunk, same TONEMAP define as the frame) and sRGB output
const dispGlsl = /* glsl */ `
  #define TONEMAP_NO_EXPOSURE_UNIFORM
  float getExposure() { return 1.0; }
  #include "gammaPS"
  #include "tonemappingPS"
  ${avgGlsl}
  uniform float meterExposure;
  varying vec2 uv0;
  void main() {
    vec3 c = toneMap(meterAverage(uv0) * meterExposure);
    gl_FragColor = vec4(gammaCorrectOutput(c), 1.0);
  }
`;
// WGSL: the engine's tonemapping chunk under TONEMAP_NO_EXPOSURE_UNIFORM defines its own
// getExposure() reading 'uniforms.exposure' (which does not exist), so a second getExposure() here
// failed to compile and WebGPU fell back to WebGL 2 at start-up (Safari: "1 error generated while
// compiling the shader"). Use the chunk's own 'exposure' uniform instead; the display pass sets it
// to 1 for its draw only (the scene exposure is already in meterExposure) and restores it.
const dispWgsl = /* wgsl */ `
  #include "gammaPS"
  #include "tonemappingPS"
  ${avgWgsl}
  uniform meterExposure: f32;
  varying uv0: vec2f;
  @fragment
  fn fragmentMain(input: FragmentInput) -> FragmentOutput {
    var output: FragmentOutput;
    let c = toneMap(meterAverage(input.uv0) * uniform.meterExposure);
    output.color = vec4f(gammaCorrectOutput(c), 1.0);
    return output;
  }
`;

class MeterPass extends RenderPassShaderQuad {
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
  /** runs right after the draw (before the next pass), to put back uniforms set in onExecute */
  onRestore: (() => void) | null = null;
  execute() {
    this.onExecute?.();
    super.execute();
    this.onRestore?.();
  }
}

const TONEMAP_NAMES = ['LINEAR', 'FILMIC', 'HEJL', 'ACES', 'ACES2', 'NEUTRAL', 'NONE', 'AGX', 'AGX_PUNCHY'];

export class ExposureMeterEffect extends CameraFrameEffect {
  /** frames between samples */
  interval = 6;
  onSample: ((s: MeterSample) => void) | null = null;
  private linRt: RenderTarget | null = null;
  private dispRt: RenderTarget | null = null;
  private linPass: MeterPass | null = null;
  private dispPass: MeterPass | null = null;
  private sceneTexture: Texture | null = null;
  private frameNo = 0;
  private lastRun = 0;
  private reading = false;
  private cell = new Float32Array(4);
  private appliedExposure = 1;

  constructor(device: GraphicsDevice) {
    super(device, 'exposureMeter');
    this.enabled = false;
  }

  private get toneName() {
    return TONEMAP_NAMES[(this.cameraFrame as unknown as { rendering?: { toneMapping?: number } })?.rendering?.toneMapping ?? 3] ?? 'ACES';
  }

  buildKey() {
    return this.toneName;
  }

  private target(name: string, format: number) {
    return new RenderTarget({
      colorBuffer: new Texture(this.device, { name, width: GRID_W, height: GRID_H, format, mipmaps: false, minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST, addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE }),
      depth: false,
      stencil: false
    });
  }

  createPasses(_resources: unknown, passes: { postResolve: unknown[] }) {
    const device = this.device;
    const hdr = device.getRenderableHdrFormat([PIXELFORMAT_RGBA32F, PIXELFORMAT_RGBA16F], true) ?? PIXELFORMAT_RGBA8;
    this.linRt = this.target('MeterLinear', hdr);
    this.dispRt = this.target('MeterDisplay', PIXELFORMAT_RGBA8);
    const scope = device.scope;
    const tSrc = scope.resolve('meterSource');
    const pCell = scope.resolve('meterCell');
    const pExp = scope.resolve('meterExposure');
    const pSceneExposure = scope.resolve('exposure');
    const bind = () => {
      tSrc.setValue(this.sceneTexture);
      this.cell[0] = 1 / GRID_W;
      this.cell[1] = 1 / GRID_H;
      pCell.setValue(this.cell);
      pExp.setValue(this.appliedExposure);
    };
    this.linPass = new MeterPass(device, 'ExposureMeterLinear', linGlsl, linWgsl);
    this.linPass.init(this.linRt);
    this.linPass.onExecute = () => {
      const ev = pSceneExposure.value as unknown;
      this.appliedExposure = typeof ev === 'number' && ev > 0 ? ev : 1;
      bind();
    };
    const defines = new Map([
      ['TONEMAP', this.toneName],
      ['GAMMA', 'SRGB']
    ]);
    this.dispPass = new MeterPass(device, `ExposureMeterDisplay-${this.toneName}`, dispGlsl, dispWgsl, defines);
    this.dispPass.init(this.dispRt);
    let sceneExposure: unknown = 1;
    this.dispPass.onExecute = () => {
      bind();
      sceneExposure = pSceneExposure.value;
      pSceneExposure.setValue(1);
    };
    this.dispPass.onRestore = () => pSceneExposure.setValue(sceneExposure as number);
    this.dispPass.onAfter = () => this.read();
    passes.postResolve.push(this.linPass, this.dispPass);
  }

  frameUpdate(frame: { sceneTexture: Texture }) {
    this.sceneTexture = frame.sceneTexture;
    // sample every `interval` frames while no read is pending
    // (or when 250 ms have passed: the editor renders few frames before it idles)
    const now = performance.now();
    const run = !this.reading && (this.frameNo++ % Math.max(1, this.interval) === 0 || now - this.lastRun > 250);
    if (run) this.lastRun = now;
    if (this.linPass) this.linPass.enabled = run;
    if (this.dispPass) this.dispPass.enabled = run;
  }

  private read() {
    const lin = this.linRt;
    const disp = this.dispRt;
    if (!lin || !disp || this.reading || !this.onSample) return;
    this.reading = true;
    const exposure = this.appliedExposure;
    const pl = lin.colorBuffer.read(0, 0, GRID_W, GRID_H, { renderTarget: lin } as never) as Promise<ArrayBufferView> | undefined;
    const pd = disp.colorBuffer.read(0, 0, GRID_W, GRID_H, { renderTarget: disp } as never) as Promise<ArrayBufferView> | undefined;
    if (!pl || !pd) {
      this.reading = false;
      return;
    }
    Promise.all([pl, pd]).then(
      ([a, b]) => {
        this.reading = false;
        if (!this.onSample || !this.linRt) return;
        let linF: Float32Array;
        if (a instanceof Float32Array) linF = a;
        else if (a instanceof Uint16Array) linF = Float32Array.from(a, halfToFloat);
        else linF = Float32Array.from(a as Uint8Array, (x) => x / 255);
        this.onSample({ w: GRID_W, h: GRID_H, lin: linF, disp: b as Uint8Array, exposure, at: performance.now() });
      },
      () => {
        this.reading = false;
      }
    );
  }

  destroyPasses() {
    this.linPass?.destroy();
    this.dispPass?.destroy();
    this.linPass = this.dispPass = null;
    for (const rt of [this.linRt, this.dispRt]) {
      rt?.destroyTextureBuffers();
      rt?.destroy();
    }
    this.linRt = this.dispRt = null;
  }
}
