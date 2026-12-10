import {
  ADDRESS_CLAMP_TO_EDGE,
  ASPECT_MANUAL,
  Color,
  Entity,
  FILTER_LINEAR,
  FILTER_NEAREST,
  FloatPacking,
  GAMMA_NONE,
  PIXELFORMAT_RGBA16F,
  RenderTarget,
  Texture,
  TONEMAP_LINEAR,
  Vec4,
  type AppBase,
  type CameraComponent,
  type Layer,
  type RenderComponent
} from 'playcanvas';
import { installGiChunks } from './GiChunks';
import { FACES, halfTable, planGrid, probePosition, projectProbe, texelTable, type GridPlan, type TexelTable, type V3 } from './ProbeMath';

import { DEFAULT_GI, type GiQuality, type GiSettings } from '@/project/types';

const QUALITY: Record<GiQuality, { budget: number; face: number; minSpacing: number }> = {
  low: { budget: 160, face: 8, minSpacing: 0.9 },
  medium: { budget: 400, face: 12, minSpacing: 0.6 },
  high: { budget: 900, face: 16, minSpacing: 0.45 }
};

const PROBES_PER_ROW = 16;
const MAX_BATCH = 24;
/** Largest volume the probe grid covers (metres); beyond it the plain sky ambient takes over. */
const MAX_EXTENT: V3 = [70, 24, 70];

export interface GiStatus {
  state: 'off' | 'waiting' | 'baking' | 'ready' | 'unsupported';
  progress: number;
  probes: number;
  dims: V3 | null;
  bakeMs: number;
}

type Bounds = { min: V3; max: V3 };

/**
 * Baked probe-grid global illumination (diffuse multi-bounce + sky occlusion), see
 * docs/LIGHTING_AND_RENDERING.md. One owner: the Engine creates it, feeds settings and change
 * notifications, and calls update() every frame.
 *
 * Bake: probes are captured over several frames by a pool of 90° cameras rendering the World
 * layer into one RGBA16F atlas (6 faces per probe, alpha = geometry coverage, so sky texels are
 * empty), read back once per bounce, projected to L1 SH on the CPU and uploaded into four RGBA16F
 * volume textures. Each volume holds two halves along Z: the displayed result and the one being
 * baked, so the view keeps the last result while a new bake runs. Capture cameras see the half
 * being baked (previous bounce); every other camera sees the displayed half — switched per
 * camera through the scene's prerender event.
 */
export class GlobalIllumination {
  readonly status: GiStatus = { state: 'off', progress: 0, probes: 0, dims: null, bakeMs: 0 };
  onStatus: ((s: GiStatus) => void) | null = null;

  private settings: GiSettings = { ...DEFAULT_GI };
  private supported: boolean;
  private dirty = true;
  private dirtyAt = 0;
  private texs: Texture[] = [];
  private cpu: Uint16Array[] = [];
  private volDims: V3 = [0, 0, 0];
  private display: { plan: GridPlan; valid: boolean } | null = null;
  private work: {
    plan: GridPlan;
    face: number;
    table: TexelTable;
    rt: RenderTarget;
    atlasW: number;
    atlasH: number;
    pass: number;
    next: number;
    rendered: number;
    reading: boolean;
    started: number;
  } | null = null;
  private cams: Entity[] = [];
  private camSet = new Set<CameraComponent>();
  private batch = 4;
  private half = halfTable();
  private dummy: Texture[] = [];
  private uniforms: Record<string, { setValue(v: unknown): void }>;
  private readonly onPreRender = (cam: CameraComponent) => this.bindFor(this.camSet.has(cam));
  private waiters: Array<() => void> = [];
  private probeBuf = new Float32Array(16);

  constructor(
    private app: AppBase,
    private world: Layer,
    /** Bounds of the content to light, or null for "use the World layer's meshes". */
    private focus: () => V3 | null
  ) {
    const dev = app.graphicsDevice as AppBase['graphicsDevice'] & { textureHalfFloatRenderable?: boolean };
    this.supported = dev.textureHalfFloatRenderable !== false && installGiChunks(app.graphicsDevice);
    const scope = app.graphicsDevice.scope;
    this.uniforms = Object.fromEntries(['giTex0', 'giTex1', 'giTex2', 'giTex3', 'giMin', 'giMax', 'giDims', 'giParams', 'giZ'].map((n) => [n, scope.resolve(n)]));
    for (let i = 0; i < 4; i++) this.dummy.push(this.makeVolume(1, 1, 2, `gi-dummy-${i}`));
    for (const t of this.dummy) {
      t.lock().fill(0);
      t.unlock();
    }
    app.scene.on('prerender', this.onPreRender);
    if (!this.supported) this.setState('unsupported');
    this.bindFor(false);
  }

  get baking() {
    return !!this.work;
  }

  setSettings(s: GiSettings) {
    const prev = this.settings;
    this.settings = { ...s, bounces: Math.max(1, Math.min(3, Math.round(s.bounces))) };
    if (prev.quality !== s.quality || prev.bounces !== s.bounces || (!prev.enabled && s.enabled)) {
      this.cancel(); // a running bake with the old settings is wasted work
      this.markDirty(0);
    }
    if (!s.enabled) {
      this.cancel();
      this.setState('off');
    } else if (this.status.state === 'off') this.setState(this.display?.valid ? 'ready' : 'waiting');
  }

  /** Scene content or lighting changed: re-bake once things have been still for `delayMs`. */
  markDirty(delayMs = 900) {
    this.dirty = true;
    this.dirtyAt = performance.now() + delayMs;
    if (this.settings.enabled && this.supported && this.status.state === 'ready') this.setState('waiting');
  }

  /** Resolves when no bake is pending or running (exports wait for this). */
  whenReady(): Promise<void> {
    if (!this.settings.enabled || !this.supported || (!this.dirty && !this.work)) return Promise.resolve();
    this.dirtyAt = Math.min(this.dirtyAt, performance.now());
    return new Promise((resolve) => this.waiters.push(resolve));
  }

  /** Per frame. `canStart`: false while playing back, exporting or dragging. */
  update(dt: number, canStart: boolean) {
    if (!this.settings.enabled || !this.supported) return;
    if (!this.work) {
      if (this.dirty && canStart && performance.now() >= this.dirtyAt) this.start();
      return;
    }
    const w = this.work;
    if (w.reading) return;
    // adapt the number of probes captured per frame to the frame time
    if (dt < 1 / 50) this.batch = Math.min(MAX_BATCH, this.batch + 1);
    else if (dt > 1 / 24) this.batch = Math.max(1, this.batch - 2);
    if (w.next < w.plan.count) {
      this.assignBatch(w);
      return;
    }
    // every probe of this pass has rendered (last batch drew in the previous frame)
    for (const c of this.cams) c.enabled = false;
    w.reading = true;
    w.rt.colorBuffer
      .read(0, 0, w.atlasW, w.atlasH, { renderTarget: w.rt, immediate: true })
      .then((data) => this.finishPass(data as Uint16Array | Float32Array))
      .catch((e: unknown) => {
        console.warn('GI bake failed:', e);
        this.cancel();
        this.dirty = false;
        this.setState(this.display?.valid ? 'ready' : 'waiting');
        this.flushWaiters();
      });
  }

  destroy() {
    this.cancel();
    this.app.scene.off('prerender', this.onPreRender);
    for (const c of this.cams) c.destroy();
    this.cams = [];
    for (const t of [...this.texs, ...this.dummy]) t.destroy();
    this.texs = [];
    this.flushWaiters();
  }

  // ───────────────────────── bake ─────────────────────────

  private start() {
    this.dirty = false;
    const q = QUALITY[this.settings.quality];
    const bounds = this.contentBounds();
    const plan = planGrid(bounds, q.budget, q.minSpacing);
    const device = this.app.graphicsDevice;
    const S = q.face;
    const rows = Math.ceil(plan.count / PROBES_PER_ROW);
    const atlasW = PROBES_PER_ROW * 6 * S;
    const atlasH = rows * S;
    if (atlasW > device.maxTextureSize || atlasH > device.maxTextureSize) {
      console.warn('GI: probe atlas too large for this device');
      return;
    }
    const color = new Texture(device, { name: 'gi-atlas', width: atlasW, height: atlasH, format: PIXELFORMAT_RGBA16F, mipmaps: false, minFilter: FILTER_NEAREST, magFilter: FILTER_NEAREST, addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE });
    const rt = new RenderTarget({ name: 'gi-atlas', colorBuffer: color, depth: true });
    // (re)allocate volumes; dims change → the displayed half is lost until this bake ends
    const [nx, ny, nz] = plan.dims;
    if (nx !== this.volDims[0] || ny !== this.volDims[1] || nz !== this.volDims[2]) {
      for (const t of this.texs) t.destroy();
      this.texs = [0, 1, 2, 3].map((i) => this.makeVolume(nx, ny, nz * 2, `gi-probes-${i}`));
      this.cpu = this.texs.map((t) => {
        const a = t.lock() as Uint16Array;
        a.fill(0);
        return a;
      });
      for (const t of this.texs) t.unlock();
      this.volDims = [nx, ny, nz];
      this.display = null;
    }
    this.clearWorkHalf();
    this.work = { plan, face: S, table: texelTable(S), rt, atlasW, atlasH, pass: 1, next: 0, rendered: 0, reading: false, started: performance.now() };
    this.ensureCameras(MAX_BATCH * 6);
    for (const c of this.cams) {
      c.camera!.renderTarget = rt;
    }
    this.status.probes = plan.count;
    this.status.dims = plan.dims;
    this.setState('baking', 0);
    this.bindFor(false);
  }

  private assignBatch(w: NonNullable<GlobalIllumination['work']>) {
    const n = Math.min(this.batch, w.plan.count - w.next);
    let ci = 0;
    for (let k = 0; k < n; k++) {
      const p = w.next + k;
      const pos = probePosition(w.plan, p);
      const px = p % PROBES_PER_ROW;
      const py = Math.floor(p / PROBES_PER_ROW);
      for (let f = 0; f < 6; f++) {
        const e = this.cams[ci++];
        const face = FACES[f];
        e.setPosition(pos[0], pos[1], pos[2]);
        e.lookAt(pos[0] + face.f[0], pos[1] + face.f[1], pos[2] + face.f[2], face.u[0], face.u[1], face.u[2]);
        const r = new Vec4(((px * 6 + f) * w.face) / w.atlasW, (py * w.face) / w.atlasH, w.face / w.atlasW, w.face / w.atlasH);
        e.camera!.rect = r;
        e.camera!.scissorRect = r;
        e.enabled = true;
      }
    }
    for (; ci < this.cams.length; ci++) this.cams[ci].enabled = false;
    w.next += n;
    const total = w.plan.count * this.settings.bounces;
    this.setState('baking', ((w.pass - 1) * w.plan.count + w.next) / total);
  }

  private finishPass(data: Uint16Array | Float32Array) {
    const w = this.work;
    if (!w) return;
    const { plan, face: S, table, atlasW } = w;
    // half floats normally; some drivers hand back 32-bit floats
    const H = data instanceof Float32Array ? null : this.half;
    const val = (k: number) => (H ? H[data[k]] : data[k]);
    const [nx, ny, nz] = plan.dims;
    // RGBA16F rows come back bottom-up on WebGL and top-down on WebGPU
    const flip = this.app.graphicsDevice.isWebGPU;
    const atlasH = w.atlasH;
    for (let p = 0; p < plan.count; p++) {
      const ox = (p % PROBES_PER_ROW) * 6 * S;
      const oy = Math.floor(p / PROBES_PER_ROW) * S;
      const c = projectProbe(
        table,
        (f, i, j, out) => {
          const row = flip ? atlasH - 1 - (oy + j) : oy + j;
          const k = (row * atlasW + ox + f * S + i) * 4;
          out[0] = val(k);
          out[1] = val(k + 1);
          out[2] = val(k + 2);
          out[3] = val(k + 3);
        },
        this.probeBuf
      );
      const ix = p % nx;
      const iy = Math.floor(p / nx) % ny;
      const iz = Math.floor(p / (nx * ny)) + nz; // work half
      const v = ((iz * ny + iy) * nx + ix) * 4;
      for (let t = 0; t < 4; t++) for (let ch = 0; ch < 4; ch++) this.cpu[t][v + ch] = FloatPacking.float2Half(Number.isFinite(c[t * 4 + ch]) ? c[t * 4 + ch] : 0);
    }
    this.upload();
    if (w.pass < this.settings.bounces) {
      w.pass++;
      w.next = 0;
      w.reading = false;
      return;
    }
    // done: work half becomes the displayed half
    const slice = nx * ny * nz * 4;
    for (const a of this.cpu) a.copyWithin(0, slice, slice * 2);
    this.upload();
    this.display = { plan, valid: true };
    this.status.bakeMs = Math.round(performance.now() - w.started);
    w.rt.destroy();
    w.rt.colorBuffer.destroy();
    this.work = null;
    this.bindFor(false);
    this.setState(this.dirty ? 'waiting' : 'ready', 1);
    if (!this.dirty) this.flushWaiters();
  }

  private cancel() {
    if (!this.work) return;
    for (const c of this.cams) c.enabled = false;
    this.work.rt.destroy();
    this.work.rt.colorBuffer.destroy();
    this.work = null;
  }

  private clearWorkHalf() {
    const [nx, ny, nz] = this.volDims;
    const slice = nx * ny * nz * 4;
    for (const a of this.cpu) a.fill(0, slice, slice * 2);
    this.upload();
  }

  private upload() {
    for (let i = 0; i < this.texs.length; i++) {
      const a = this.texs[i].lock() as Uint16Array;
      if (a !== this.cpu[i]) a.set(this.cpu[i]);
      this.texs[i].unlock();
    }
  }

  private makeVolume(w: number, h: number, d: number, name: string) {
    return new Texture(this.app.graphicsDevice, { name, width: w, height: h, depth: d, volume: true, format: PIXELFORMAT_RGBA16F, mipmaps: false, minFilter: FILTER_LINEAR, magFilter: FILTER_LINEAR, addressU: ADDRESS_CLAMP_TO_EDGE, addressV: ADDRESS_CLAMP_TO_EDGE, addressW: ADDRESS_CLAMP_TO_EDGE });
  }

  private ensureCameras(n: number) {
    while (this.cams.length < n) {
      const e = new Entity(`gi-probe-cam-${this.cams.length}`);
      e.addComponent('camera', {
        layers: [this.world.id],
        clearColor: new Color(0, 0, 0, 0),
        clearColorBuffer: true,
        clearDepthBuffer: true,
        fov: 90,
        aspectRatioMode: ASPECT_MANUAL,
        aspectRatio: 1,
        nearClip: 0.02,
        farClip: 800,
        toneMapping: TONEMAP_LINEAR,
        gammaCorrection: GAMMA_NONE,
        priority: -50,
        frustumCulling: true
      });
      e.enabled = false;
      this.app.root.addChild(e);
      this.cams.push(e);
      this.camSet.add(e.camera!);
    }
  }

  /** Bounds of what the grid covers: lit content near the scene's objects, capped in size. */
  private contentBounds(): Bounds {
    const min: V3 = [Infinity, Infinity, Infinity];
    const max: V3 = [-Infinity, -Infinity, -Infinity];
    const renders = this.app.root.findComponents('render') as RenderComponent[];
    for (const rc of renders) {
      if (!rc.enabled || !rc.entity.enabled || !rc.layers.includes(this.world.id)) continue;
      for (const mi of rc.meshInstances) {
        const b = mi.aabb;
        const he = b.halfExtents;
        if (he.x > 60 || he.z > 60) continue; // ground planes, terrain, backdrops
        const c = b.center;
        min[0] = Math.min(min[0], c.x - he.x); min[1] = Math.min(min[1], c.y - he.y); min[2] = Math.min(min[2], c.z - he.z);
        max[0] = Math.max(max[0], c.x + he.x); max[1] = Math.max(max[1], c.y + he.y); max[2] = Math.max(max[2], c.z + he.z);
      }
    }
    if (!Number.isFinite(min[0])) return { min: [-5, 0, -5], max: [5, 3, 5] };
    min[1] = Math.max(min[1], -1);
    // Inset rather than pad: the outermost probes of a room sit on its walls, floor and ceiling,
    // and a probe there sees outside (open sky through the back of a culled wall), which then
    // leaks into the whole interior through interpolation. Pull every face of the grid inside.
    for (let a = 0; a < 3; a++) {
      const inset = Math.min(0.4, (max[a] - min[a]) * 0.15);
      min[a] += inset;
      max[a] -= inset;
    }
    // then cap around the focus (scene objects) so a big city does not dilute the grid
    const f = this.focus();
    for (let a = 0; a < 3; a++) {
      const size = max[a] - min[a];
      if (size <= MAX_EXTENT[a]) continue;
      const centre = a === 1 ? min[1] + MAX_EXTENT[1] / 2 : f ? f[a] : (min[a] + max[a]) / 2;
      min[a] = Math.max(min[a], centre - MAX_EXTENT[a] / 2);
      max[a] = min[a] + MAX_EXTENT[a];
    }
    return { min, max };
  }

  // ───────────────────────── shading uniforms ─────────────────────────

  /** Bind the half a camera should see: the bake in progress for probe cameras, else the result. */
  private bindFor(capture: boolean) {
    const u = this.uniforms;
    const plan = capture ? this.work?.plan : this.display?.plan;
    const on = this.settings.enabled && this.supported && (capture ? !!this.work : !!this.display?.valid);
    if (!on || !plan || !this.texs.length) {
      u.giParams.setValue([0, 1, 0, 1]);
      for (let i = 0; i < 4; i++) u[`giTex${i}`].setValue(this.texs[i] ?? this.dummy[i]);
      u.giMin.setValue([0, 0, 0]);
      u.giMax.setValue([1, 1, 1]);
      u.giDims.setValue([1, 1, 1]);
      u.giZ.setValue([0, 2]);
      return;
    }
    for (let i = 0; i < 4; i++) u[`giTex${i}`].setValue(this.texs[i]);
    u.giMin.setValue(plan.min);
    u.giMax.setValue(plan.max);
    u.giDims.setValue(plan.dims);
    const nz = this.volDims[2];
    u.giZ.setValue([capture ? nz : 0, nz * 2]);
    // probe cameras record physical bounce light; the intensity setting only affects display
    u.giParams.setValue([1, capture ? 1 : this.settings.intensity, plan.spacing * 0.3, plan.spacing]);
  }

  private setState(state: GiStatus['state'], progress = this.status.progress) {
    this.status.state = state;
    this.status.progress = progress;
    this.onStatus?.(this.status);
  }

  private flushWaiters() {
    const w = this.waiters;
    this.waiters = [];
    for (const r of w) r();
  }
}
