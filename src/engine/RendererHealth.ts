/**
 * Renderer selection and health: decides between WebGPU and WebGL 2, remembers when WebGPU
 * failed on this device, and collects a diagnostic report for the Graphics dialog and the
 * "graphics failed" page.
 *
 * WebGPU is only used when an adapter AND a device can actually be created (an API that exists is
 * not enough), and it is watched after start-up (validation errors, device loss, black frames —
 * see Engine.watchRenderer). A failure is recorded here so the next start goes straight to
 * WebGL 2 until the user asks to try WebGPU again.
 */

export type Backend = 'webgpu' | 'webgl2';

const BACKEND_KEY = 'vcs:backend';
const FAIL_KEY = 'vcs:webgpu-failed';
/**
 * Bumped whenever a release fixes a WebGPU failure of the app itself (rev 2: the GI ambient
 * chunk broke WGSL uniformity, so every lit shader failed on Safari / Apple GPUs; rev 3: the
 * exposure meter's display shader declared getExposure() twice in WGSL, and since the viewfinder
 * meter scale is on by default it failed at every start). A failure recorded by an older revision
 * is ignored, so those devices try WebGPU again.
 */
export const WEBGPU_RENDERER_REV = 3;

export interface WebgpuFailure {
  reason: string;
  at: number;
  ua: string;
  /** WEBGPU_RENDERER_REV of the build that recorded the failure (absent before rev 2). */
  rev?: number;
}

export interface GpuInfo {
  vendor?: string;
  architecture?: string;
  device?: string;
  description?: string;
}

export interface WebgpuProbe {
  api: boolean;
  ok: boolean;
  reason?: string;
  info?: GpuInfo;
  limits?: { maxTextureDimension2D: number; maxSamplersPerShaderStage: number; maxSampledTexturesPerShaderStage: number; maxBindGroups: number };
  features?: string[];
}

export interface Webgl2Probe {
  ok: boolean;
  renderer?: string;
  vendor?: string;
  maxTextureSize?: number;
  reason?: string;
}

export interface RendererReport {
  userAgent: string;
  platform: string;
  devicePixelRatio: number;
  touch: boolean;
  webgpu: WebgpuProbe;
  webgl2: Webgl2Probe;
  failure: WebgpuFailure | null;
  preference: Backend | 'auto';
}

export function preferredBackend(): Backend | 'auto' {
  try {
    const v = localStorage.getItem(BACKEND_KEY);
    return v === 'webgpu' || v === 'webgl2' ? v : 'auto';
  } catch {
    return 'auto';
  }
}

export function setPreferredBackend(b: Backend | 'auto') {
  if (b === 'auto') localStorage.removeItem(BACKEND_KEY);
  else localStorage.setItem(BACKEND_KEY, b);
}

export function webgpuFailure(): WebgpuFailure | null {
  try {
    const raw = localStorage.getItem(FAIL_KEY);
    if (!raw) return null;
    const f = JSON.parse(raw) as WebgpuFailure;
    // a browser update or an app fix may cure it: only trust the record for the same browser
    // build and the same renderer revision
    return f.ua === navigator.userAgent && f.rev === WEBGPU_RENDERER_REV ? f : null;
  } catch {
    return null;
  }
}

export function markWebgpuFailed(reason: string) {
  try {
    localStorage.setItem(FAIL_KEY, JSON.stringify({ reason, at: Date.now(), ua: navigator.userAgent, rev: WEBGPU_RENDERER_REV } satisfies WebgpuFailure));
  } catch {
    /* private mode */
  }
}

export function clearWebgpuFailure() {
  localStorage.removeItem(FAIL_KEY);
}

const withTimeout = <T,>(p: Promise<T>, ms: number, what: string) =>
  Promise.race([p, new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`${what} timed out after ${ms / 1000} s`)), ms))]);

/** Creates (and immediately destroys) a WebGPU adapter + device to prove WebGPU works here. */
export async function probeWebGPU(): Promise<WebgpuProbe> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter(o?: object): Promise<unknown> } }).gpu;
  if (!gpu) return { api: false, ok: false, reason: 'navigator.gpu is not available (browser without WebGPU, or WebGPU disabled)' };
  try {
    type Adapter = {
      info?: GpuInfo;
      requestAdapterInfo?: () => Promise<GpuInfo>;
      features: Set<string>;
      limits: Record<string, number>;
      requestDevice(o?: object): Promise<{ destroy(): void; lost: Promise<unknown> }>;
    };
    const adapter = (await withTimeout(gpu.requestAdapter({ powerPreference: 'high-performance' }), 5000, 'requestAdapter')) as Adapter | null;
    if (!adapter) return { api: true, ok: false, reason: 'No WebGPU adapter (GPU blocklisted, unsupported or in power-saving mode)' };
    const info: GpuInfo = adapter.info ?? (adapter.requestAdapterInfo ? await adapter.requestAdapterInfo().catch(() => ({})) : {});
    const l = adapter.limits;
    const limits = {
      maxTextureDimension2D: l.maxTextureDimension2D,
      maxSamplersPerShaderStage: l.maxSamplersPerShaderStage,
      maxSampledTexturesPerShaderStage: l.maxSampledTexturesPerShaderStage,
      maxBindGroups: l.maxBindGroups
    };
    const features = [...adapter.features];
    const device = await withTimeout(adapter.requestDevice(), 5000, 'requestDevice');
    device.destroy();
    if (limits.maxTextureDimension2D < 4096) return { api: true, ok: false, reason: `GPU texture limit too small (${limits.maxTextureDimension2D})`, info: { ...info }, limits, features };
    return { api: true, ok: true, info: { vendor: info.vendor, architecture: info.architecture, device: info.device, description: info.description }, limits, features };
  } catch (e) {
    return { api: true, ok: false, reason: `WebGPU device could not be created: ${(e as Error).message}` };
  }
}

export function probeWebGL2(): Webgl2Probe {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return { ok: false, reason: 'WebGL 2 context could not be created (disabled, blocklisted GPU or out of contexts)' };
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const res: Webgl2Probe = {
      ok: true,
      renderer: String(gl.getParameter(dbg ? dbg.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
      vendor: String(gl.getParameter(dbg ? dbg.UNMASKED_VENDOR_WEBGL : gl.VENDOR)),
      maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number
    };
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return res;
  } catch (e) {
    return { ok: false, reason: (e as Error).message };
  }
}

/**
 * Android (Chrome and the app's WebView): 'auto' uses WebGL 2. WebGPU there presents the canvas
 * through a newer path that showed intermittent colour corruption on a Mali GPU (Infinix GT 30 Pro:
 * single frames with the blue channel replaced and every other row darker). WebGL 2 goes through
 * the mature GLES path; WebGPU can still be forced in the Graphics settings.
 */
export const ANDROID_NOTE = 'Android: WebGL 2 by default (WebGPU on Android showed colour glitches on Mali GPUs; it can be forced in Graphics settings)';

export function isAndroidUa(ua: string): boolean {
  return /Android/i.test(ua);
}

/**
 * Device types to try, in order. 'auto' prefers WebGPU only when it probes OK and has not failed
 * on this browser before; anything else goes to WebGL 2.
 */
export async function chooseBackends(force?: Backend): Promise<{ order: Backend[]; note: string | null; probe: WebgpuProbe | null }> {
  const pref = force ?? preferredBackend();
  if (pref === 'webgl2') return { order: ['webgl2'], note: force ? null : 'WebGL 2 forced in Graphics settings', probe: null };
  const failed = webgpuFailure();
  if (pref === 'auto' && failed) return { order: ['webgl2'], note: `WebGPU failed on this device earlier (${failed.reason}); using WebGL 2`, probe: null };
  if (pref === 'auto' && isAndroidUa(navigator.userAgent)) return { order: ['webgl2'], note: ANDROID_NOTE, probe: null };
  const probe = await probeWebGPU();
  if (!probe.ok) return { order: ['webgl2'], note: probe.api ? probe.reason ?? 'WebGPU unavailable' : null, probe };
  return { order: ['webgpu', 'webgl2'], note: null, probe };
}

export async function rendererReport(): Promise<RendererReport> {
  return {
    userAgent: navigator.userAgent,
    platform: (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ?? navigator.platform,
    devicePixelRatio: window.devicePixelRatio,
    touch: navigator.maxTouchPoints > 0,
    webgpu: await probeWebGPU(),
    webgl2: probeWebGL2(),
    failure: webgpuFailure(),
    preference: preferredBackend()
  };
}

/** True when an RGB sample (0–255 per channel) is effectively pure black everywhere. */
export function isBlackFrame(px: Uint8ClampedArray): boolean {
  let max = 0;
  for (let i = 0; i < px.length; i += 4) max = Math.max(max, px[i], px[i + 1], px[i + 2]);
  return max <= 2;
}
