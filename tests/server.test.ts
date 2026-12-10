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
    expect((await fetch(base + '/providers/sketchfab/download/abc')).status).toBe(503);
  });
  it('deletes projects', async () => {
    expect((await json('DELETE', '/projects/p1', undefined, tokenA)).status).toBe(204);
    expect(await (await json('GET', '/projects', undefined, tokenA)).json()).toEqual([]);
  });
});
