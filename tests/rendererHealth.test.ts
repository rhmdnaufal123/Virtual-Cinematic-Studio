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
