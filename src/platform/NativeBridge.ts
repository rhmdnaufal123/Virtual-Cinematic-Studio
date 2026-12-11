/**
 * Bridge to the optional native iPadOS host app (native/ios, Swift + Metal + WKWebView).
 *
 * The browser has no access to Apple MetalFX. MetalFX (MTLFXSpatialScaler / MTLFXTemporalScaler)
 * only runs inside a native app, so everything MetalFX-related here is reported by the native host
 * at runtime and is never assumed from settings:
 *   - Browser Mode (Safari, PWA, desktop browsers): no `vcsNative` message handler exists, every
 *     MetalFX field reads unavailable with the reason.
 *   - Native iPad Mode: the host app registers `window.webkit.messageHandlers.vcsNative` as a
 *     WKScriptMessageHandlerWithReply; `capabilities` answers with what MTLFX*ScalerDescriptor
 *     .supportsDevice() returned on this GPU, and `upscaleImage` runs MTLFXSpatialScaler on an
 *     exported still and answers with the encoded result plus what actually ran.
 *
 * WKWebView renders WebGPU / WebGL in WebKit's GPU process: the app cannot reach those textures,
 * so MetalFX cannot upscale the live viewport from here. See docs/METALFX.md.
 */

export interface NativeCapabilities {
  /** host app build, e.g. "VCSNative 0.1 (1)" */
  host: string;
  os: string;
  /** hw.machine model identifier, e.g. "iPad14,8" */
  model: string;
  /** MTLDevice.name */
  gpu: string;
  /** Apple GPU families the device reports (MTLDevice.supportsFamily), e.g. ["apple7","apple8"] */
  gpuFamilies: string[];
  metalfx: {
    /** the MetalFX framework is present (iOS / iPadOS 16+) */
    framework: boolean;
    /** MTLFXSpatialScalerDescriptor.supportsDevice(device) */
    spatial: boolean;
    /** MTLFXTemporalScalerDescriptor.supportsDevice(device) */
    temporal: boolean;
    /** why a scaler is unavailable, when one is */
    reason?: string;
  };
  /** ProcessInfo.thermalState */
  thermalState: 'nominal' | 'fair' | 'serious' | 'critical';
  lowPowerMode: boolean;
}

export interface NativeUpscaleResult {
  /** encoded image */
  blob: Blob;
  /** what the host actually executed, e.g. "MTLFXSpatialScaler" */
  executed: string;
  inputWidth: number;
  inputHeight: number;
  outputWidth: number;
  outputHeight: number;
  /** GPU time of the command buffer (MTLCommandBuffer.gpuEndTime - gpuStartTime), ms */
  gpuMs: number | null;
}

/** The last MetalFX run the host reported (only set from a native reply). */
export interface MetalFxRun {
  executed: string;
  inputWidth: number;
  inputHeight: number;
  outputWidth: number;
  outputHeight: number;
  gpuMs: number | null;
  at: number;
}

type ReplyHandler = { postMessage(msg: unknown): Promise<unknown> };

function handler(): ReplyHandler | null {
  const w = window as unknown as { webkit?: { messageHandlers?: Record<string, ReplyHandler> } };
  return w.webkit?.messageHandlers?.vcsNative ?? null;
}

/** True only inside the native host app (the message handler is injected by WKUserContentController). */
export function isNativeHost(): boolean {
  return handler() !== null;
}

let caps: NativeCapabilities | null = null;
let capsError: string | null = null;
let capsPromise: Promise<NativeCapabilities | null> | null = null;
let lastRun: MetalFxRun | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const l of listeners) l();
}

/** Subscribe to capability / thermal / MetalFX-run updates. */
export function onNativeChange(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

async function call<T>(type: string, payload: Record<string, unknown> = {}, timeoutMs = 4000): Promise<T> {
  const h = handler();
  if (!h) throw new Error('Not running in the native iPad host app');
  let timer = 0;
  try {
    return (await Promise.race([
      h.postMessage({ ...payload, type }),
      new Promise((_, reject) => (timer = window.setTimeout(() => reject(new Error(`Native host did not answer "${type}" in ${timeoutMs} ms`)), timeoutMs)))
    ])) as T;
  } finally {
    clearTimeout(timer);
  }
}

/** Asks the host once (cached). Null in Browser Mode or when the host does not answer. */
export function nativeCapabilities(): Promise<NativeCapabilities | null> {
  if (!isNativeHost()) return Promise.resolve(null);
  capsPromise ??= call<NativeCapabilities>('capabilities')
    .then((c) => {
      caps = c;
      capsError = null;
      emit();
      return c;
    })
    .catch((e: Error) => {
      capsError = e.message;
      capsPromise = null;
      emit();
      return null;
    });
  return capsPromise;
}

/** Last answer of the host (no request). */
export function nativeState(): { native: boolean; caps: NativeCapabilities | null; error: string | null; lastRun: MetalFxRun | null } {
  return { native: isNativeHost(), caps, error: capsError, lastRun };
}

/** Whether the host reported a working MTLFXSpatialScaler for this GPU. */
export function metalFxSpatialAvailable(): boolean {
  return !!caps?.metalfx.spatial;
}

function b64ToBlob(b64: string, type: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type });
}

async function blobToB64(blob: Blob): Promise<string> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/**
 * Upscales an exported still with MTLFXSpatialScaler in the native host. Throws in Browser Mode,
 * when the host reports no spatial scaler, or when the host fails; callers then keep the
 * unscaled path and must not report MetalFX.
 */
export async function nativeUpscaleImage(image: Blob, outputWidth: number, outputHeight: number, type: 'image/png' | 'image/jpeg', quality = 0.92): Promise<NativeUpscaleResult> {
  const c = caps ?? (await nativeCapabilities());
  if (!c) throw new Error(capsError ?? 'Not running in the native iPad host app');
  if (!c.metalfx.spatial) throw new Error(c.metalfx.reason ?? 'MTLFXSpatialScaler is not supported on this GPU');
  const r = await call<{ ok: boolean; error?: string; image?: string; executed?: string; inputWidth: number; inputHeight: number; outputWidth: number; outputHeight: number; gpuMs?: number | null }>(
    'upscaleImage',
    { image: await blobToB64(image), outputWidth, outputHeight, mime: type, quality },
    60000
  );
  if (!r?.ok || !r.image || !r.executed) throw new Error(r?.error ?? 'Native upscale failed');
  lastRun = { executed: r.executed, inputWidth: r.inputWidth, inputHeight: r.inputHeight, outputWidth: r.outputWidth, outputHeight: r.outputHeight, gpuMs: r.gpuMs ?? null, at: Date.now() };
  emit();
  return { blob: b64ToBlob(r.image, type), executed: r.executed, inputWidth: r.inputWidth, inputHeight: r.inputHeight, outputWidth: r.outputWidth, outputHeight: r.outputHeight, gpuMs: r.gpuMs ?? null };
}

/** Events the host pushes with evaluateJavaScript("window.__vcsNativeEvent({...})"). */
function installEventSink() {
  const w = window as unknown as { __vcsNativeEvent?: (e: { type: string; thermalState?: NativeCapabilities['thermalState']; lowPowerMode?: boolean }) => void };
  w.__vcsNativeEvent = (e) => {
    if (e.type === 'thermal' && caps) {
      caps = { ...caps, thermalState: e.thermalState ?? caps.thermalState, lowPowerMode: e.lowPowerMode ?? caps.lowPowerMode };
      emit();
    }
  };
}

if (typeof window !== 'undefined' && isNativeHost()) {
  installEventSink();
  void nativeCapabilities();
}
