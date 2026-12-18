/**
 * Adaptive performance: a quality ladder the governor walks down when the frame rate stays below
 * target and back up, slowly, when there is headroom; dynamic resolution as part of that ladder;
 * a long-session trend (frame rate next to resource counts and scene complexity) with a
 * diagnosis of what changed. Pure — the Engine feeds it samples and applies its output.
 *
 * Honest data only: what browsers do not expose (GPU utilisation, GPU memory, temperature) is not
 * estimated here; a falling frame rate with nothing else changing is reported as "likely thermal",
 * never as a measured temperature.
 */
import type { QualitySettings } from './CineView';

// ───────────────────────────── quality ladder ─────────────────────────────

export interface LadderStep {
  /** resolution multiplier at this level (when dynamic resolution is on) */
  scale: number;
  label: string;
  apply: (q: QualitySettings) => Partial<QualitySettings>;
}

const half = (n: number, min = 512) => Math.max(min, Math.round(n / 2));

/**
 * Cumulative: level n applies steps 1..n. Level 0 is the user's settings untouched.
 *
 * Depth of field and bokeh are never touched: in the Camera Preview they are the picture being
 * judged (focus, bokeh size and shape), and stepping them down made the bokeh shrink (Performance
 * caps the blur at 1.4 % of the image height) and then vanish after a few slow focus changes,
 * until the Graphics settings reset the level. The DOF passes run at half resolution, so the
 * dynamic resolution of every level already makes them cheaper.
 */
export const ADAPTIVE_LADDER: LadderStep[] = [
  { scale: 1, label: 'Full quality', apply: () => ({}) },
  { scale: 0.9, label: 'Resolution 90 %', apply: () => ({}) },
  { scale: 0.8, label: 'Ambient occlusion off', apply: () => ({ ssao: false }) },
  { scale: 0.75, label: 'Bloom, flares, grain off · LED lights halved · moving light shadows every 2nd frame', apply: (q) => ({ bloom: false, lensFlares: false, grain: false, ledLights: Math.max(4, Math.round((q.ledLights ?? 24) / 2)) }) },
  { scale: 0.7, label: 'Shadow maps halved · MSAA off · anisotropy 2×', apply: (q) => ({ shadowResolution: half(q.shadowResolution), msaa: 1, anisotropy: Math.min(2, q.anisotropy ?? 1) }) },
  { scale: 0.6, label: 'Flat clouds · 2 sun shadow cascades · moving light shadows every 3rd frame', apply: (q) => ({ clouds: q.clouds === 'volumetric' ? 'flat' : q.clouds, shadowCascades: Math.min(2, q.shadowCascades ?? 3) }) },
  { scale: 0.5, label: 'Shadow maps quartered · clouds off · 1 sun shadow cascade', apply: (q) => ({ shadowResolution: half(q.shadowResolution, 512), clouds: 'none', shadowCascades: 1 }) }
];
export const MAX_LEVEL = ADAPTIVE_LADDER.length - 1;

/** Settings actually rendered at an adaptive level (the stored settings stay unchanged). */
export function effectiveQuality(base: QualitySettings, level: number): QualitySettings {
  if (!base.adaptive || level <= 0) return base;
  let q: QualitySettings = { ...base };
  const lv = Math.min(MAX_LEVEL, Math.max(0, Math.round(level)));
  for (let i = 1; i <= lv; i++) q = { ...q, ...ADAPTIVE_LADDER[i].apply(q) };
  const dyn = base.dynamicResolution ?? true;
  if (dyn) q.renderScale = Math.min(base.renderScale, 1) * ADAPTIVE_LADDER[lv].scale;
  return q;
}

/** What the current level has reduced (for the monitor). */
export function ladderNotes(base: QualitySettings, level: number): string[] {
  const out: string[] = [];
  for (let i = 1; i <= Math.min(level, MAX_LEVEL); i++) {
    if (i === 1 && !(base.dynamicResolution ?? true)) continue;
    out.push(ADAPTIVE_LADDER[i].label + ((base.dynamicResolution ?? true) && i > 1 ? ` · resolution ${Math.round(ADAPTIVE_LADDER[i].scale * 100)} %` : ''));
  }
  return out;
}

// ───────────────────────────── dynamic resolution ─────────────────────────────

export type DrsMode = 'auto' | '100' | '90' | '80' | '75' | '70' | '67' | '50' | 'custom';

/** Fixed render scales offered next to Auto (70 % is kept for the tablet presets). */
export const DRS_FIXED = ['100', '90', '80', '75', '70', '67', '50'] as const;

export function drsMode(q: QualitySettings): DrsMode {
  if (q.dynamicResolution ?? q.adaptive) return 'auto';
  for (const v of DRS_FIXED) if (Math.abs(q.renderScale - Number(v) / 100) < 0.005) return v;
  return 'custom';
}

/** Settings for a resolution mode: Auto = adaptive picks the resolution; numbers fix it. */
export function withDrsMode(q: QualitySettings, mode: DrsMode, custom = q.renderScale): Partial<QualitySettings> {
  if (mode === 'auto')
    return {
      dynamicResolution: true,
      adaptive: true,
      renderScale: Math.min(1, q.renderScale)
    };
  if (mode === 'custom') return { dynamicResolution: false, renderScale: custom };
  return { dynamicResolution: false, renderScale: Number(mode) / 100 };
}

// ───────────────────────────── governor ─────────────────────────────

export interface FrameSample {
  /** frames per second over the sample period */
  fps: number;
  /** CPU time of update + render (ms) */
  cpuMs: number;
  /** GPU frame time when the device has timer queries, else null */
  gpuMs: number | null;
  /** the editor frame cap (0 = display rate) */
  cap: number;
  /** don't judge this sample (hidden tab, capture, idle on-demand rendering, loading hitch) */
  skip?: boolean;
}

export interface GovernorOptions {
  /** samples per judgement window */
  window: number;
  /** windows below target before stepping down */
  downAfter: number;
  /** windows with headroom before stepping up (doubles after each bounce) */
  upAfter: number;
  maxUpAfter: number;
}

export const DEFAULT_GOVERNOR: GovernorOptions = {
  window: 4,
  downAfter: 2,
  upAfter: 5,
  maxUpAfter: 60
};

/**
 * Walks the ladder one level at a time. Down quickly (2 windows below 90 % of target), up slowly
 * (5 windows with headroom); a step up that has to be undone within 10 windows doubles the wait
 * before the next step up (no oscillation between two levels), and the wait relaxes again after a
 * long stable stretch.
 */
export class AdaptiveGovernor {
  level = 0;
  private buf: FrameSample[] = [];
  private low = 0;
  private good = 0;
  private upAfter: number;
  private sinceUp = Infinity;
  private stable = 0;
  /** level changes in this session (for the monitor) */
  changes = 0;

  constructor(
    public target: number,
    private o: GovernorOptions = DEFAULT_GOVERNOR
  ) {
    this.upAfter = o.upAfter;
  }

  reset(level = 0) {
    this.level = level;
    this.buf = [];
    this.low = this.good = this.stable = 0;
    this.upAfter = this.o.upAfter;
    this.sinceUp = Infinity;
  }

  get holdWindows() {
    return this.upAfter;
  }

  /** Feed one sample; returns the new level when it changed, else null. */
  push(s: FrameSample): number | null {
    if (s.skip) {
      this.buf = [];
      return null;
    }
    this.buf.push(s);
    if (this.buf.length < this.o.window) return null;
    const w = this.buf;
    this.buf = [];
    const fps = w.reduce((a, b) => a + b.fps, 0) / w.length;
    const cpu = w.reduce((a, b) => a + b.cpuMs, 0) / w.length;
    const gpus = w.map((x) => x.gpuMs).filter((x): x is number => x != null);
    const gpu = gpus.length ? gpus.reduce((a, b) => a + b, 0) / gpus.length : null;
    const cap = w[w.length - 1].cap;
    const goal = cap > 0 ? Math.min(this.target, cap) : this.target;
    this.sinceUp++;

    if (fps < goal * 0.9) {
      this.good = 0;
      this.stable = 0;
      if (++this.low >= this.o.downAfter && this.level < MAX_LEVEL) {
        this.low = 0;
        // undoing a recent step up: wait longer before the next one
        if (this.sinceUp <= 10) this.upAfter = Math.min(this.o.maxUpAfter, this.upAfter * 2);
        this.level++;
        this.changes++;
        return this.level;
      }
      return null;
    }
    this.low = 0;
    if (++this.stable >= 60 && this.upAfter > this.o.upAfter) {
      this.stable = 0;
      this.upAfter = Math.max(this.o.upAfter, Math.round(this.upAfter / 2));
    }
    // headroom: uncapped and clearly above target, or capped and the frame work is well inside
    // the budget (with no GPU timer that can't be seen, so a capped view probes one step up)
    const budget = 1000 / goal;
    const capped = cap > 0 && fps >= cap * 0.95;
    const work = Math.max(cpu, gpu ?? 0);
    const headroom = capped ? gpu == null || work < budget * 0.65 : fps > goal * 1.3;
    if (this.level > 0 && headroom) {
      if (++this.good >= this.upAfter) {
        this.good = 0;
        this.level--;
        this.changes++;
        this.sinceUp = 0;
        return this.level;
      }
    } else this.good = 0;
    return null;
  }
}

// ───────────────────────────── on-demand rendering ─────────────────────────────

/**
 * Idle detection for on-demand rendering: after `idleAfter` seconds with no activity the view
 * renders only a keep-alive frame every `keepAlive` seconds; any activity renders again at once.
 */
export class IdleTracker {
  private quiet = 0;
  private sinceKeep = 0;
  idle = false;
  constructor(
    public idleAfter = 1.5,
    public keepAlive = 0.5
  ) {}
  /** returns whether this frame should be rendered */
  step(dt: number, active: boolean): boolean {
    if (active) {
      this.quiet = 0;
      this.idle = false;
      return true;
    }
    this.quiet += dt;
    if (this.quiet < this.idleAfter) return true;
    this.idle = true;
    this.sinceKeep += dt;
    if (this.sinceKeep >= this.keepAlive) {
      this.sinceKeep = 0;
      return true;
    }
    return false;
  }
}

// ───────────────────────────── long-session trend ─────────────────────────────

export interface TrendSample {
  /** seconds since the session started */
  t: number;
  fps: number;
  cpuMs: number;
  gpuMs: number | null;
  drawCalls: number;
  triangles: number;
  textures: number;
  buffers: number;
  /** engine-tracked texture + buffer memory (MB) */
  vramMB: number;
  /** JS heap (MB) where the browser reports it, else null */
  heapMB: number | null;
  renderScale: number;
  level: number;
  idle: boolean;
}

export type DiagnosisKind = 'stable' | 'leak' | 'memory' | 'complexity' | 'workload' | 'thermal' | 'insufficient';

export interface Diagnosis {
  kind: DiagnosisKind;
  summary: string;
  details: string[];
  fpsStart: number | null;
  fpsEnd: number | null;
}

/** Ring buffer of one sample per period (default 10 s, 90 minutes kept). */
export class SessionTrend {
  samples: TrendSample[] = [];
  constructor(public max = 540) {}
  push(s: TrendSample) {
    this.samples.push(s);
    if (this.samples.length > this.max) this.samples.shift();
  }
  reset() {
    this.samples = [];
  }
}

const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
/** least-squares slope per minute */
function slopePerMin(xs: number[], ts: number[]) {
  const n = xs.length;
  if (n < 2) return 0;
  const mt = avg(ts);
  const mx = avg(xs);
  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    num += (ts[i] - mt) * (xs[i] - mx);
    den += (ts[i] - mt) ** 2;
  }
  return den ? (num / den) * 60 : 0;
}
const rel = (a: number, b: number) => (b > 0 ? (a - b) / b : 0);

/**
 * Compares the first and last fifth of the session (active samples only, no idle keep-alive
 * frames). Order of checks: growing resources with an unchanged scene (leak), growing heap
 * (memory), a heavier scene (complexity), more CPU per frame on the same scene (workload), and a
 * lower frame rate with the scene, resolution and quality level unchanged (likely thermal).
 */
export function diagnose(samples: TrendSample[]): Diagnosis {
  const act = samples.filter((s) => !s.idle && s.fps > 0);
  if (act.length < 10 || act[act.length - 1].t - act[0].t < 300)
    return {
      kind: 'insufficient',
      summary: 'Not enough data yet — the trend needs at least 5 minutes of active use.',
      details: [],
      fpsStart: act.length ? act[0].fps : null,
      fpsEnd: act.length ? act[act.length - 1].fps : null
    };
  const k = Math.max(2, Math.floor(act.length / 5));
  const a = act.slice(0, k);
  const b = act.slice(-k);
  const m = (xs: TrendSample[], f: (s: TrendSample) => number) => avg(xs.map(f));
  const fpsA = m(a, (s) => s.fps);
  const fpsB = m(b, (s) => s.fps);
  const ts = act.map((s) => s.t);
  const details: string[] = [];
  const dFps = rel(fpsB, fpsA);
  const dDraw = rel(
    m(b, (s) => s.drawCalls),
    m(a, (s) => s.drawCalls)
  );
  const dTri = rel(
    m(b, (s) => s.triangles),
    m(a, (s) => s.triangles)
  );
  const dCpu = rel(
    m(b, (s) => s.cpuMs),
    m(a, (s) => s.cpuMs)
  );
  const texSlope = slopePerMin(
    act.map((s) => s.textures),
    ts
  );
  const bufSlope = slopePerMin(
    act.map((s) => s.buffers),
    ts
  );
  const vramSlope = slopePerMin(
    act.map((s) => s.vramMB),
    ts
  );
  const heaps = act.filter((s) => s.heapMB != null);
  const heapSlope =
    heaps.length > 5
      ? slopePerMin(
          heaps.map((s) => s.heapMB!),
          heaps.map((s) => s.t)
        )
      : 0;
  const levelUp = m(b, (s) => s.level) - m(a, (s) => s.level);
  const scaleDrop = rel(
    m(b, (s) => s.renderScale),
    m(a, (s) => s.renderScale)
  );
  details.push(`Frame rate ${fpsA.toFixed(1)} → ${fpsB.toFixed(1)} fps (${(dFps * 100).toFixed(0)} %)`);
  details.push(`Draw calls ${(dDraw * 100).toFixed(0)} %, triangles ${(dTri * 100).toFixed(0)} %, CPU per frame ${(dCpu * 100).toFixed(0)} %`);
  details.push(`Textures ${texSlope >= 0 ? '+' : ''}${texSlope.toFixed(2)}/min, buffers ${bufSlope >= 0 ? '+' : ''}${bufSlope.toFixed(2)}/min, tracked GPU memory ${vramSlope >= 0 ? '+' : ''}${vramSlope.toFixed(2)} MB/min`);
  if (heaps.length > 5) details.push(`JS heap ${heapSlope >= 0 ? '+' : ''}${heapSlope.toFixed(2)} MB/min`);
  if (levelUp > 0.5 || scaleDrop < -0.05) details.push(`Adaptive quality stepped down (level ${m(a, (s) => s.level).toFixed(1)} → ${m(b, (s) => s.level).toFixed(1)}) to hold the frame rate`);
  const sceneSame = Math.abs(dDraw) < 0.1 && Math.abs(dTri) < 0.1;
  const res = { details, fpsStart: fpsA, fpsEnd: fpsB };
  const degraded = dFps < -0.1 || levelUp > 0.5;
  if (sceneSame && (texSlope > 0.5 || bufSlope > 2 || vramSlope > 2))
    return {
      kind: 'leak',
      summary: 'GPU resources keep growing while the scene stays the same — likely a resource leak.',
      ...res
    };
  if (heapSlope > 5)
    return {
      kind: 'memory',
      summary: 'JavaScript memory keeps growing — memory pressure (possible leak in app data).',
      ...res
    };
  if (!degraded)
    return {
      kind: 'stable',
      summary: 'Stable: the frame rate held over the session.',
      ...res
    };
  if (dDraw > 0.15 || dTri > 0.15)
    return {
      kind: 'complexity',
      summary: 'The scene got heavier (more draw calls / triangles) — the slowdown follows scene complexity.',
      ...res
    };
  if (dCpu > 0.25 && sceneSame)
    return {
      kind: 'workload',
      summary: 'More CPU time per frame on the same scene — CPU workload grew (scripts, animation, physics).',
      ...res
    };
  return {
    kind: 'thermal',
    summary: 'Same scene, same resources, lower frame rate — likely thermal throttling (the browser does not report temperature; this is inferred).',
    ...res
  };
}
