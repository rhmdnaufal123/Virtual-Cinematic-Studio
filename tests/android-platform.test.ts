import { describe, expect, it } from 'vitest';
import { isAndroidApp, pickerAccept, toBase64 } from '@/platform/Android';

describe('Android app helpers', () => {
  it('outside the Android app pickers keep their filter', () => {
    expect(isAndroidApp()).toBe(false);
    expect(pickerAccept('.glb,.zip')).toBe('.glb,.zip');
  });

  it('chunked base64 of 3 MB parts concatenates to the base64 of the whole file', () => {
    const size = 3 * 1024 * 1024 * 2 + 12345;
    const all = new Uint8Array(size);
    for (let i = 0; i < size; i++) all[i] = (i * 2654435761) >>> 24;
    const CHUNK = 3 * 1024 * 1024;
    let joined = '';
    for (let at = 0; at < size; at += CHUNK) joined += toBase64(all.subarray(at, at + CHUNK));
    expect(joined).toBe(Buffer.from(all).toString('base64'));
  });
});
