import { afterEach, describe, expect, it, vi } from 'vitest';

type Msg = { type: string; [k: string]: unknown };

/** Fresh module with an optional fake host (window.webkit.messageHandlers.vcsNative). */
async function load(host?: (m: Msg) => unknown) {
  vi.resetModules();
  const w: Record<string, unknown> = { setTimeout, clearTimeout };
  if (host) w.webkit = { messageHandlers: { vcsNative: { postMessage: async (m: Msg) => host(m) } } };
  (globalThis as { window?: unknown }).window = w;
  return await import('../src/platform/NativeBridge');
}

afterEach(() => {
  delete (globalThis as { window?: unknown }).window;
});

const CAPS = {
  host: 'VCSNative 0.1 (1)',
  os: 'iPadOS 18.3',
  model: 'iPad15,7',
  gpu: 'Apple A16 GPU',
  gpuFamilies: ['apple7', 'apple8'],
  metalfx: { framework: true, spatial: true, temporal: true },
  thermalState: 'nominal',
  lowPowerMode: false
};

describe('native bridge', () => {
  it('Browser Mode: no host, no MetalFX, upscaling refuses', async () => {
    const b = await load();
    expect(b.isNativeHost()).toBe(false);
    expect(await b.nativeCapabilities()).toBeNull();
    expect(b.metalFxSpatialAvailable()).toBe(false);
    expect(b.nativeState()).toMatchObject({ native: false, caps: null, lastRun: null });
    await expect(b.nativeUpscaleImage(new Blob([new Uint8Array([1])]), 100, 100, 'image/png')).rejects.toThrow(/native iPad host/);
  });

  it('Native Mode: support comes from the host answer, not from settings', async () => {
    const b = await load((m) => (m.type === 'capabilities' ? { ...CAPS, metalfx: { framework: true, spatial: false, temporal: false, reason: 'supportsDevice returned false' } } : null));
    const c = await b.nativeCapabilities();
    expect(b.isNativeHost()).toBe(true);
    expect(c?.gpu).toBe('Apple A16 GPU');
    expect(b.metalFxSpatialAvailable()).toBe(false);
    await expect(b.nativeUpscaleImage(new Blob([new Uint8Array([1])]), 100, 100, 'image/png')).rejects.toThrow(/supportsDevice returned false/);
    expect(b.nativeState().lastRun).toBeNull();
  });

  it('records a MetalFX run only from the host reply', async () => {
    const seen: Msg[] = [];
    const b = await load((m) => {
      seen.push(m);
      if (m.type === 'capabilities') return CAPS;
      if (m.type === 'upscaleImage') return { ok: true, image: btoa('PNGDATA'), executed: 'MTLFXSpatialScaler', inputWidth: 960, inputHeight: 540, outputWidth: 1920, outputHeight: 1080, gpuMs: 2.5 };
      return null;
    });
    await b.nativeCapabilities();
    expect(b.metalFxSpatialAvailable()).toBe(true);
    const r = await b.nativeUpscaleImage(new Blob([new TextEncoder().encode('IN')]), 1920, 1080, 'image/png');
    expect(r.executed).toBe('MTLFXSpatialScaler');
    expect(await r.blob.text()).toBe('PNGDATA');
    const up = seen.find((m) => m.type === 'upscaleImage')!;
    expect(atob(up.image as string)).toBe('IN');
    expect(up).toMatchObject({ type: 'upscaleImage', mime: 'image/png', outputWidth: 1920, outputHeight: 1080 });
    expect(b.nativeState().lastRun).toMatchObject({ executed: 'MTLFXSpatialScaler', inputWidth: 960, outputWidth: 1920, gpuMs: 2.5 });
  });

  it('a failed host run is an error, never a MetalFX success', async () => {
    const b = await load((m) => (m.type === 'capabilities' ? CAPS : { ok: false, error: 'makeSpatialScaler returned nil' }));
    await b.nativeCapabilities();
    await expect(b.nativeUpscaleImage(new Blob([new Uint8Array([1])]), 100, 100, 'image/png')).rejects.toThrow(/makeSpatialScaler/);
    expect(b.nativeState().lastRun).toBeNull();
  });
});
