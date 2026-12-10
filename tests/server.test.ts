/// <reference types="node" />
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import type { Server } from 'node:http';

let server: Server;
let base = '';
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'vcs-server-test-'));

beforeAll(async () => {
  process.env.DATA_DIR = dataDir;
  process.env.AUTH_SECRET = 'test-secret';
  process.env.SKETCHFAB_API_TOKEN = '';
  // @ts-expect-error plain ESM module without types
  const mod = await import('../server/index.mjs');
  server = mod.createServer();
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}/api`;
});
afterAll(() => {
  server?.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const json = (method: string, url: string, body?: unknown, token?: string) =>
  fetch(base + url, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body === undefined ? undefined : JSON.stringify(body) });

describe('backend', () => {
  let tokenA = '';
  let tokenB = '';
  it('reports health and provider availability', async () => {
    const h = await (await fetch(base + '/health')).json();
    expect(h.ok).toBe(true);
    expect(h.providers.sketchfab.enabled).toBe(false);
    expect(h.providers.sketchfab.userAccounts).toBe(true);
  });
  it('registers, rejects bad input and wrong passwords', async () => {
    expect((await json('POST', '/auth/register', { email: 'not-an-email', password: 'longenough' })).status).toBe(400);
    expect((await json('POST', '/auth/register', { email: 'a@example.com', password: 'short' })).status).toBe(400);
    const r = await json('POST', '/auth/register', { email: 'a@example.com', password: 'password-a' });
    expect(r.status).toBe(201);
    tokenA = (await r.json()).token;
    expect((await json('POST', '/auth/register', { email: 'A@example.com', password: 'password-a' })).status).toBe(409);
    expect((await json('POST', '/auth/login', { email: 'a@example.com', password: 'nope-nope' })).status).toBe(401);
    tokenB = (await (await json('POST', '/auth/register', { email: 'b@example.com', password: 'password-b' })).json()).token;
    const me = await (await json('GET', '/auth/me', undefined, tokenA)).json();
    expect(me.email).toBe('a@example.com');
  });
  it('rejects forged tokens', async () => {
    const [payload] = tokenA.split('.');
    expect((await json('GET', '/projects', undefined, `${payload}.AAAA`)).status).toBe(401);
    expect((await json('GET', '/projects')).status).toBe(401);
  });
  it('stores projects and assets per user', async () => {
    const doc = { id: 'p1', name: 'Shoot', scenes: [], assets: [{ id: 'a1' }] };
    expect((await json('PUT', '/projects/p1', doc, tokenA)).status).toBe(200);
    expect((await json('PUT', '/projects/p1', { ...doc, id: 'other' }, tokenA)).status).toBe(400);
    const put = await fetch(base + '/projects/p1/assets/a1', { method: 'PUT', headers: { Authorization: `Bearer ${tokenA}`, 'Content-Type': 'image/png' }, body: new Uint8Array([9, 8, 7]) });
    expect(put.status).toBe(200);
    const list = await (await json('GET', '/projects', undefined, tokenA)).json();
    expect(list.map((p: { id: string }) => p.id)).toEqual(['p1']);
    const asset = await fetch(base + '/projects/p1/assets/a1', { headers: { Authorization: `Bearer ${tokenA}` } });
    expect(asset.headers.get('content-type')).toBe('image/png');
    expect(Array.from(new Uint8Array(await asset.arrayBuffer()))).toEqual([9, 8, 7]);
    // another user cannot see it
    expect((await json('GET', '/projects/p1', undefined, tokenB)).status).toBe(404);
    expect(await (await json('GET', '/projects', undefined, tokenB)).json()).toEqual([]);
  });
  it('refuses unsafe ids and arbitrary proxy files', async () => {
    expect((await json('GET', '/projects/..%2F..%2Fusers', undefined, tokenA)).status).toBe(400);
    expect((await fetch(base + '/providers/ambientcg/download?file=../../x.zip')).status).toBe(400);
    expect((await fetch(base + '/providers/ambientcg/download?file=https://evil.example/x.zip')).status).toBe(400);
    expect((await fetch(base + '/providers/sketchfab/download/abc')).status).toBe(400);
    expect((await fetch(base + '/providers/sketchfab/download/' + 'a'.repeat(32))).status).toBe(503);
  });
  it('connects a user Sketchfab account, keeps the token encrypted and uses it for downloads', async () => {
    const GOOD = 'f'.repeat(32);
    const realFetch = globalThis.fetch;
    const seen: string[] = [];
    // stand-in for api.sketchfab.com and its file storage; local requests pass through
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.startsWith('https://')) return realFetch(input, init);
      const auth = new Headers(init?.headers).get('authorization') ?? '';
      seen.push(`${url} ${auth}`);
      if (url === 'https://api.sketchfab.com/v3/me') return auth === `Token ${GOOD}` ? Response.json({ username: 'jane', displayName: 'Jane D' }) : new Response('{}', { status: 401 });
      if (url.startsWith('https://api.sketchfab.com/v3/models/')) return auth === `Token ${GOOD}` ? Response.json({ glb: { url: 'https://sketchfab-prod-media.s3.amazonaws.com/m.glb' } }) : new Response('{}', { status: 401 });
      if (url === 'https://sketchfab-prod-media.s3.amazonaws.com/m.glb') return new Response(new Uint8Array([0x67, 0x6c, 0x54, 0x46]), { headers: { 'content-type': 'model/gltf-binary' } });
      return new Response('nope', { status: 404 });
    }) as typeof fetch;
    try {
      expect((await json('PUT', '/me/connections/sketchfab', { token: GOOD })).status).toBe(401);
      expect((await json('PUT', '/me/connections/sketchfab', { token: 'short' }, tokenA)).status).toBe(400);
      expect((await json('PUT', '/me/connections/sketchfab', { token: 'e'.repeat(32) }, tokenA)).status).toBe(400);
      const ok = await json('PUT', '/me/connections/sketchfab', { token: GOOD }, tokenA);
      expect(ok.status).toBe(200);
      expect((await ok.json()).user).toEqual({ username: 'jane', displayName: 'Jane D' });
      // stored encrypted, never echoed back
      const files = fs.readdirSync(path.join(dataDir, 'users'), { recursive: true }).map(String).filter((f) => f.endsWith('connections.json'));
      expect(files.length).toBe(1);
      expect(fs.readFileSync(path.join(dataDir, 'users', files[0]), 'utf8')).not.toContain(GOOD);
      const list = await (await json('GET', '/me/connections', undefined, tokenA)).json();
      expect(list.sketchfab).toMatchObject({ connected: true, user: { username: 'jane' } });
      expect(JSON.stringify(list)).not.toContain(GOOD);
      // download with the user's own token
      const uid = '0123456789abcdef0123456789abcdef';
      const dl = await fetch(`${base}/providers/sketchfab/download/${uid}`, { headers: { Authorization: `Bearer ${tokenA}` } });
      expect(dl.status).toBe(200);
      expect(Array.from(new Uint8Array(await dl.arrayBuffer()))).toEqual([0x67, 0x6c, 0x54, 0x46]);
      expect(seen).toContain(`https://api.sketchfab.com/v3/models/${uid}/download Token ${GOOD}`);
      // another user has no account connected and there is no server token
      expect((await fetch(`${base}/providers/sketchfab/download/${uid}`, { headers: { Authorization: `Bearer ${tokenB}` } })).status).toBe(503);
      expect((await json('DELETE', '/me/connections/sketchfab', undefined, tokenA)).status).toBe(204);
      expect((await (await json('GET', '/me/connections', undefined, tokenA)).json()).sketchfab.connected).toBe(false);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
  it('deletes projects', async () => {
    expect((await json('DELETE', '/projects/p1', undefined, tokenA)).status).toBe(204);
    expect(await (await json('GET', '/projects', undefined, tokenA)).json()).toEqual([]);
  });
});
