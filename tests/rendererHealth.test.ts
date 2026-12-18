import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();

beforeEach(() => {
  store.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k)
  });
  vi.stubGlobal('navigator', { userAgent: 'TestBrowser/1' });
});
afterEach(() => vi.unstubAllGlobals());

describe('WebGPU failure record', () => {
  it('is trusted for the same browser and renderer revision', async () => {
    const H = await import('@/engine/RendererHealth');
    H.markWebgpuFailed('shader compile');
    expect(H.webgpuFailure()?.reason).toBe('shader compile');
    expect(H.webgpuFailure()?.rev).toBe(H.WEBGPU_RENDERER_REV);
  });

  it('is ignored after a browser update', async () => {
    const H = await import('@/engine/RendererHealth');
    H.markWebgpuFailed('x');
    vi.stubGlobal('navigator', { userAgent: 'TestBrowser/2' });
    expect(H.webgpuFailure()).toBeNull();
  });

  it('is ignored when recorded by an older renderer revision, so a fixed build retries WebGPU', async () => {
    const H = await import('@/engine/RendererHealth');
    store.set('vcs:webgpu-failed', JSON.stringify({ reason: 'old', at: 1, ua: 'TestBrowser/1' }));
    expect(H.webgpuFailure()).toBeNull();
    store.set('vcs:webgpu-failed', JSON.stringify({ reason: 'old', at: 1, ua: 'TestBrowser/1', rev: H.WEBGPU_RENDERER_REV - 1 }));
    expect(H.webgpuFailure()).toBeNull();
  });
});

describe('Android backend default', () => {
  const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Infinix X6873 Build/BP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0 Mobile Safari/537.36';

  it('auto uses WebGL 2 on Android without probing WebGPU', async () => {
    vi.stubGlobal('navigator', { userAgent: ANDROID, gpu: { requestAdapter: () => Promise.reject(new Error('must not probe')) } });
    const H = await import('@/engine/RendererHealth');
    const c = await H.chooseBackends();
    expect(c.order).toEqual(['webgl2']);
    expect(c.note).toBe(H.ANDROID_NOTE);
  });

  it('WebGPU forced in Graphics settings is still tried on Android', async () => {
    vi.stubGlobal('navigator', { userAgent: ANDROID });
    const H = await import('@/engine/RendererHealth');
    H.setPreferredBackend('webgpu');
    const c = await H.chooseBackends();
    // no navigator.gpu here, so the probe fails and it falls back, but it was attempted
    expect(c.probe?.api).toBe(false);
  });

  it('desktop browsers are not treated as Android', async () => {
    const H = await import('@/engine/RendererHealth');
    expect(H.isAndroidUa('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15')).toBe(false);
    expect(H.isAndroidUa(ANDROID)).toBe(true);
  });
});
