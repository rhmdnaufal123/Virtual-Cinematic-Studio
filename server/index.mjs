#!/usr/bin/env node
/**
 * Virtual Cinematic Studio — companion backend (zero dependencies, Node ≥ 20).
 *
 *  - Accounts: scrypt password hashes, HMAC-signed bearer tokens (AUTH_SECRET).
 *  - Projects: JSON documents + per-project asset blobs (object storage on disk; see docs/BACKEND.md
 *    for the PostgreSQL + S3 layout used in production deployments).
 *  - Provider proxies: keeps third-party API keys on the server, never in the browser.
 *      /api/providers/ambientcg/search    (ambientCG has no CORS → must be proxied)
 *      /api/providers/ambientcg/download  (whitelisted file names only)
 *      /api/providers/sketchfab/download/:uid[?format=glb|gltf]  (the signed-in user's connected Sketchfab account,
 *                                               else SKETCHFAB_API_TOKEN)
 *  - Connected accounts: /api/me/connections — a user's own third-party token (Sketchfab) is
 *    verified with the provider and stored encrypted (AES-256-GCM, key derived from AUTH_SECRET);
 *    it is never returned to the browser.
 *
 * Environment (see .env.example): PORT, HOST, DATA_DIR, AUTH_SECRET, SKETCHFAB_API_TOKEN,
 * MAX_ASSET_MB, MAX_PROJECT_MB, ALLOW_REGISTRATION, CORS_ORIGIN, STATIC_DIR.
 */
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Readable, Transform } from 'node:stream';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
loadDotEnv(path.join(__dirname, '..', '.env'));

const VERSION = '0.1.0';
const PORT = Number(process.env.PORT ?? 8787);
const HOST = process.env.HOST ?? '127.0.0.1';
const DATA_DIR = path.resolve(process.env.DATA_DIR ?? path.join(__dirname, 'data'));
const MAX_ASSET = Number(process.env.MAX_ASSET_MB ?? 512) * 1024 * 1024;
const MAX_PROJECT = Number(process.env.MAX_PROJECT_MB ?? 32) * 1024 * 1024;
const ALLOW_REGISTRATION = (process.env.ALLOW_REGISTRATION ?? 'true') !== 'false';
const CORS_ORIGIN = process.env.CORS_ORIGIN ?? '';
const STATIC_DIR = process.env.STATIC_DIR ? path.resolve(process.env.STATIC_DIR) : null;
const SKETCHFAB_TOKEN = process.env.SKETCHFAB_API_TOKEN ?? '';
const TOKEN_TTL_S = 60 * 60 * 24 * 30;
const USER_AGENT = 'VirtualCinematicStudio/0.1 (+self-hosted previs tool)';

/** Persisted secret: generated once if AUTH_SECRET is not provided. */
const AUTH_SECRET = process.env.AUTH_SECRET || (await ensureSecret());

// ─────────────────────────────── helpers ───────────────────────────────

function loadDotEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || m[1] in process.env) continue;
    process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, '');
  }
}

async function ensureSecret() {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  const f = path.join(DATA_DIR, '.secret');
  try {
    return (await fsp.readFile(f, 'utf8')).trim();
  } catch {
    const s = crypto.randomBytes(32).toString('hex');
    await fsp.writeFile(f, s, { mode: 0o600 });
    return s;
  }
}

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
function safeId(id, what = 'id') {
  if (typeof id !== 'string' || !SAFE_ID.test(id)) throw new HttpError(400, `Invalid ${what}`);
  return id;
}

function send(res, status, body, headers = {}) {
  if (body === null || body === undefined) {
    res.writeHead(status, headers);
    return res.end();
  }
  const json = JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(json), ...headers });
  res.end(json);
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > limit) throw new HttpError(413, `Payload too large (limit ${Math.round(limit / 1048576)} MB)`);
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}

async function readJson(req, limit = 1024 * 1024) {
  const buf = await readBody(req, limit);
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Body is not valid JSON');
  }
}

async function readJsonFile(file, fallback) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

/** Atomic write (tmp + rename) so a crash never leaves a half-written document. */
async function writeFileAtomic(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmp, data);
  await fsp.rename(tmp, file);
}

// ─────────────────────────────── auth ───────────────────────────────

const usersFile = path.join(DATA_DIR, 'users.json');
let usersLock = Promise.resolve();
/** Serialises read-modify-write of users.json. */
function withUsers(fn) {
  const run = usersLock.then(async () => {
    const users = await readJsonFile(usersFile, {});
    const r = await fn(users);
    await writeFileAtomic(usersFile, JSON.stringify(users, null, 2));
    return r;
  });
  usersLock = run.catch(() => {});
  return run;
}

const scrypt = (pw, salt) => new Promise((ok, fail) => crypto.scrypt(pw, salt, 64, { N: 16384, r: 8, p: 1 }, (e, k) => (e ? fail(e) : ok(k))));
const b64u = (b) => Buffer.from(b).toString('base64url');

function signToken(userId) {
  const payload = b64u(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL_S }));
  const sig = b64u(crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest());
  return `${payload}.${sig}`;
}

function verifyToken(token) {
  const [payload, sig] = String(token).split('.');
  if (!payload || !sig) return null;
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest();
  const given = Buffer.from(sig, 'base64url');
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return p.exp > Date.now() / 1000 ? p.sub : null;
  } catch {
    return null;
  }
}

async function requireUser(req) {
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization ?? '');
  const id = m && verifyToken(m[1]);
  if (!id) throw new HttpError(401, 'Sign in required');
  const users = await readJsonFile(usersFile, {});
  const u = Object.values(users).find((x) => x.id === id);
  if (!u) throw new HttpError(401, 'Account no longer exists');
  return { id: u.id, email: u.email };
}

/** Simple fixed-window rate limiter for auth endpoints (per IP). */
const attempts = new Map();
function rateLimit(req, key, max = 20, windowMs = 10 * 60 * 1000) {
  const ip = req.socket.remoteAddress ?? '?';
  const k = `${key}:${ip}`;
  const now = Date.now();
  const e = attempts.get(k);
  if (!e || now - e.t > windowMs) attempts.set(k, { t: now, n: 1 });
  else if (++e.n > max) throw new HttpError(429, 'Too many attempts — try again later');
}

async function register(req) {
  if (!ALLOW_REGISTRATION) throw new HttpError(403, 'Registration is disabled on this server');
  rateLimit(req, 'register', 10);
  const { email, password } = await readJson(req);
  const mail = String(email ?? '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail) || mail.length > 200) throw new HttpError(400, 'Enter a valid email address');
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw new HttpError(400, 'Password must be at least 8 characters');
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt);
  const user = await withUsers((users) => {
    if (users[mail]) throw new HttpError(409, 'An account with this email already exists');
    const u = { id: crypto.randomUUID(), email: mail, salt: salt.toString('hex'), hash: hash.toString('hex'), createdAt: Date.now() };
    users[mail] = u;
    return u;
  });
  return { token: signToken(user.id), user: { id: user.id, email: user.email } };
}

async function login(req) {
  rateLimit(req, 'login', 30);
  const { email, password } = await readJson(req);
  const mail = String(email ?? '').trim().toLowerCase();
  const users = await readJsonFile(usersFile, {});
  const u = users[mail];
  // constant-ish time: hash even when the user does not exist
  const salt = u ? Buffer.from(u.salt, 'hex') : crypto.randomBytes(16);
  const hash = await scrypt(String(password ?? ''), salt);
  if (!u || !crypto.timingSafeEqual(hash, Buffer.from(u.hash, 'hex'))) throw new HttpError(401, 'Wrong email or password');
  return { token: signToken(u.id), user: { id: u.id, email: u.email } };
}

// ─────────────────────────────── projects ───────────────────────────────

const userDir = (uid) => path.join(DATA_DIR, 'users', safeId(uid, 'user'));
const projectDir = (uid, pid) => path.join(userDir(uid), 'projects', safeId(pid, 'project id'));

async function listProjects(user) {
  const dir = path.join(userDir(user.id), 'projects');
  const ids = await fsp.readdir(dir).catch(() => []);
  const out = [];
  for (const id of ids) {
    const meta = await readJsonFile(path.join(dir, id, 'meta.json'), null);
    if (meta) out.push(meta);
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

async function putProject(user, pid, req) {
  const buf = await readBody(req, MAX_PROJECT);
  let doc;
  try {
    doc = JSON.parse(buf.toString('utf8'));
  } catch {
    throw new HttpError(400, 'Project is not valid JSON');
  }
  if (!doc || typeof doc !== 'object' || doc.id !== pid || !Array.isArray(doc.scenes) || !Array.isArray(doc.assets)) throw new HttpError(400, 'Not a Virtual Cinematic Studio project');
  const dir = projectDir(user.id, pid);
  await writeFileAtomic(path.join(dir, 'project.json'), buf);
  const meta = { id: pid, name: String(doc.name ?? 'Untitled').slice(0, 200), updatedAt: Date.now(), sizeBytes: buf.length, assetIds: doc.assets.map((a) => a.id).filter((x) => typeof x === 'string') };
  await writeFileAtomic(path.join(dir, 'meta.json'), JSON.stringify(meta));
  return meta;
}

async function getProject(user, pid, res) {
  const file = path.join(projectDir(user.id, pid), 'project.json');
  if (!fs.existsSync(file)) throw new HttpError(404, 'Project not found');
  res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  await pipeline(fs.createReadStream(file), res);
}

async function deleteProject(user, pid) {
  await fsp.rm(projectDir(user.id, pid), { recursive: true, force: true });
}

async function listAssets(user, pid) {
  return (await fsp.readdir(path.join(projectDir(user.id, pid), 'assets')).catch(() => [])).filter((f) => SAFE_ID.test(f));
}

async function putAsset(user, pid, aid, req) {
  safeId(aid, 'asset id');
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > MAX_ASSET) throw new HttpError(413, `Asset too large (limit ${Math.round(MAX_ASSET / 1048576)} MB)`);
  const dir = path.join(projectDir(user.id, pid), 'assets');
  await fsp.mkdir(dir, { recursive: true });
  const tmp = path.join(dir, `.${aid}.${Date.now()}.part`);
  let size = 0;
  const limiter = new Transform({
    transform(chunk, _e, cb) {
      size += chunk.length;
      cb(size > MAX_ASSET ? new HttpError(413, 'Asset too large') : null, chunk);
    }
  });
  try {
    await pipeline(req, limiter, fs.createWriteStream(tmp));
    await fsp.rename(tmp, path.join(dir, aid));
  } catch (e) {
    await fsp.rm(tmp, { force: true });
    throw e;
  }
  await fsp.writeFile(path.join(dir, `${aid}.type`), String(req.headers['content-type'] ?? 'application/octet-stream').slice(0, 100));
  return { id: aid, size };
}

async function getAsset(user, pid, aid, res) {
  safeId(aid, 'asset id');
  const file = path.join(projectDir(user.id, pid), 'assets', aid);
  const st = await fsp.stat(file).catch(() => null);
  if (!st) throw new HttpError(404, 'Asset not found');
  const type = await fsp.readFile(`${file}.type`, 'utf8').catch(() => 'application/octet-stream');
  res.writeHead(200, { 'Content-Type': type, 'Content-Length': st.size });
  await pipeline(fs.createReadStream(file), res);
}

// ─────────────────────────────── provider proxies ───────────────────────────────

async function upstream(url, init = {}) {
  const r = await fetch(url, { ...init, headers: { 'User-Agent': USER_AGENT, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(init.timeout ?? 30000), redirect: 'follow' });
  return r;
}

/** Streams an upstream response to the client with its length/type. */
async function relay(r, res, fallbackType) {
  const headers = { 'Content-Type': r.headers.get('content-type') ?? fallbackType, 'Cache-Control': 'private, max-age=3600' };
  const len = r.headers.get('content-length');
  if (len) headers['Content-Length'] = len;
  res.writeHead(200, headers);
  await pipeline(Readable.fromWeb(r.body), res);
}

const searchCache = new Map();
async function ambientcgSearch(url) {
  const q = String(url.searchParams.get('q') ?? '').slice(0, 100);
  const offset = Math.max(0, Math.min(10000, Number(url.searchParams.get('offset') ?? 0) | 0));
  const key = `${q}|${offset}`;
  const hit = searchCache.get(key);
  if (hit && Date.now() - hit.t < 10 * 60 * 1000) return hit.data;
  const api = new URL('https://ambientcg.com/api/v2/full_json');
  api.searchParams.set('type', 'Material');
  api.searchParams.set('limit', '24');
  api.searchParams.set('offset', String(offset));
  api.searchParams.set('include', 'imageData,downloadData');
  if (q) api.searchParams.set('q', q);
  else api.searchParams.set('sort', 'Popular');
  const r = await upstream(api);
  if (!r.ok) throw new HttpError(502, `ambientCG responded ${r.status}`);
  const d = await r.json();
  // pass through only what the client needs
  const data = {
    numberOfResults: d.numberOfResults ?? 0,
    foundAssets: (d.foundAssets ?? []).map((a) => ({
      assetId: a.assetId,
      displayName: a.displayName,
      shortLink: a.shortLink,
      previewImage: a.previewImage,
      downloadFolders: { default: { downloadFiletypeCategories: { zip: { downloads: (a.downloadFolders?.default?.downloadFiletypeCategories?.zip?.downloads ?? []).map((x) => ({ fileName: x.fileName, attribute: x.attribute, size: x.size })) } } } }
    }))
  };
  searchCache.set(key, { t: Date.now(), data });
  if (searchCache.size > 500) searchCache.delete(searchCache.keys().next().value);
  return data;
}

async function ambientcgDownload(url, res) {
  const file = String(url.searchParams.get('file') ?? '');
  // only ambientCG material archives, e.g. Wood049_1K-JPG.zip — no arbitrary URL fetching
  if (!/^[A-Za-z0-9]{1,60}_[0-9]{1,2}K-(JPG|PNG)\.zip$/.test(file)) throw new HttpError(400, 'Invalid ambientCG file name');
  const r = await upstream(`https://ambientcg.com/get?file=${encodeURIComponent(file)}`, { timeout: 120000 });
  if (!r.ok || !r.body) throw new HttpError(502, `ambientCG download failed (${r.status})`);
  await relay(r, res, 'application/zip');
}

// ─────────────────────────────── connected accounts ───────────────────────────────

const connKey = crypto.hkdfSync('sha256', AUTH_SECRET, 'vcs-connections', 'provider-tokens', 32);
const connFile = (uid) => path.join(userDir(uid), 'connections.json');

function sealSecret(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(connKey), iv);
  const data = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
  return { iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
}

function openSecret(box) {
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', Buffer.from(connKey), Buffer.from(box.iv, 'base64'));
    d.setAuthTag(Buffer.from(box.tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8');
  } catch {
    return null; // AUTH_SECRET changed or file tampered with: treat as not connected
  }
}

async function sketchfabMe(token) {
  const r = await upstream('https://api.sketchfab.com/v3/me', { headers: { Authorization: `Token ${token}` } });
  if (r.status === 401 || r.status === 403) throw new HttpError(400, 'Sketchfab rejected this token. Copy it again from Settings → Password & API.');
  if (!r.ok) throw new HttpError(502, `Sketchfab responded ${r.status}`);
  const me = await r.json();
  return { username: String(me.username ?? '?').slice(0, 100), displayName: String(me.displayName || me.username || '?').slice(0, 100) };
}

async function listConnections(user) {
  const c = await readJsonFile(connFile(user.id), {});
  return { sketchfab: c.sketchfab ? { connected: true, user: c.sketchfab.user, savedAt: c.sketchfab.savedAt } : { connected: false } };
}

async function putSketchfabConnection(user, req) {
  rateLimit(req, 'connect', 30);
  const { token } = await readJson(req, 4096);
  if (typeof token !== 'string' || !/^[A-Za-z0-9]{20,64}$/.test(token)) throw new HttpError(400, 'That does not look like a Sketchfab API token');
  const sfUser = await sketchfabMe(token);
  const c = await readJsonFile(connFile(user.id), {});
  c.sketchfab = { box: sealSecret(token), user: sfUser, savedAt: Date.now() };
  await writeFileAtomic(connFile(user.id), JSON.stringify(c));
  return { user: sfUser };
}

async function deleteConnection(user, provider) {
  const c = await readJsonFile(connFile(user.id), {});
  delete c[provider];
  await writeFileAtomic(connFile(user.id), JSON.stringify(c));
}

/** The signed-in user's own Sketchfab token, if they connected one. */
async function userSketchfabToken(req) {
  if (!/^Bearer\s+/i.test(req.headers.authorization ?? '')) return null;
  const user = await requireUser(req).catch(() => null);
  if (!user) return null;
  const c = await readJsonFile(connFile(user.id), {});
  return c.sketchfab ? openSecret(c.sketchfab.box) : null;
}

async function sketchfabDownload(uid, req, res, format) {
  if (!/^[a-f0-9]{32}$/i.test(uid)) throw new HttpError(400, 'Invalid Sketchfab model id');
  // which archive: glb (single file) or gltf (ZIP, which some models offer with larger textures)
  const want = format === 'gltf' || format === 'glb' ? format : null;
  const own = await userSketchfabToken(req);
  const token = own ?? SKETCHFAB_TOKEN;
  if (!token) throw new HttpError(503, 'Connect your Sketchfab account (Online panel → Sketchfab) to download models');
  const r = await upstream(`https://api.sketchfab.com/v3/models/${uid}/download`, { headers: { Authorization: `Token ${token}` } });
  if (r.status === 401) throw new HttpError(502, own ? 'Sketchfab no longer accepts your saved token — connect your account again' : 'Sketchfab rejected the server token');
  if (r.status === 403) throw new HttpError(403, 'This model is not downloadable');
  if (r.status === 429) throw new HttpError(429, 'Sketchfab download limit reached — try again later');
  if (r.status === 404) throw new HttpError(404, 'Model not found or not downloadable');
  if (!r.ok) throw new HttpError(502, `Sketchfab responded ${r.status}`);
  const d = await r.json();
  // the archive asked for when offered; else a single-file GLB, else the glTF ZIP (the client packs it into a GLB)
  const pick = (want && d[want]?.url ? want : null) ?? (d.glb?.url ? 'glb' : d.gltf?.url ? 'gltf' : null);
  if (!pick) throw new HttpError(404, 'No glTF/GLB download offered for this model');
  const f = await upstream(d[pick].url, { timeout: 600000 });
  if (!f.ok || !f.body) throw new HttpError(502, `Sketchfab file download failed (${f.status})`);
  await relay(f, res, pick === 'glb' ? 'model/gltf-binary' : 'application/zip');
}

// ─────────────────────────────── static (optional) ───────────────────────────────

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.wasm': 'application/wasm', '.glb': 'model/gltf-binary', '.hdr': 'application/octet-stream', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

async function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  let file = path.join(STATIC_DIR, path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!file.startsWith(STATIC_DIR)) throw new HttpError(403, 'Forbidden');
  let st = await fsp.stat(file).catch(() => null);
  if (!st || st.isDirectory()) {
    file = path.join(STATIC_DIR, 'index.html'); // SPA fallback
    st = await fsp.stat(file).catch(() => null);
    if (!st) throw new HttpError(404, 'Not found');
  }
  const ext = path.extname(file);
  // Only Vite's content-hashed bundles (/assets/*) are immutable; public files such as the
  // decoders under /wasm keep their names across releases.
  const hashed = path.relative(STATIC_DIR, file).split(path.sep)[0] === 'assets';
  const cache = ext === '.html' || /(^|[/\\])(sw\.js|manifest\.webmanifest)$/.test(file) ? 'no-cache' : hashed ? 'public, max-age=31536000, immutable' : 'public, max-age=3600';
  res.writeHead(200, { 'Content-Type': MIME[ext] ?? 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': cache, 'Cross-Origin-Opener-Policy': 'same-origin' });
  if (req.method === 'HEAD') return res.end();
  await pipeline(fs.createReadStream(file), res);
}

// ─────────────────────────────── router ───────────────────────────────

async function route(req, res) {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const p = url.pathname;
  const m = req.method ?? 'GET';

  if (CORS_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    res.setHeader('Access-Control-Allow-Methods', 'GET, PUT, POST, DELETE, OPTIONS');
    if (m === 'OPTIONS') return send(res, 204, null);
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');

  if (!p.startsWith('/api/')) {
    if (STATIC_DIR && (m === 'GET' || m === 'HEAD')) return serveStatic(req, res, p);
    throw new HttpError(404, 'Not found');
  }

  if (p === '/api/health' && m === 'GET')
    return send(res, 200, {
      ok: true,
      version: VERSION,
      auth: true,
      registration: ALLOW_REGISTRATION,
      providers: {
        ambientcg: { enabled: true },
        sketchfab: SKETCHFAB_TOKEN ? { enabled: true, userAccounts: true } : { enabled: false, userAccounts: true, reason: 'no server token; users can connect their own Sketchfab account' },
        polyhaven: { enabled: true }
      }
    });

  // auth
  if (p === '/api/auth/register' && m === 'POST') return send(res, 201, await register(req));
  if (p === '/api/auth/login' && m === 'POST') return send(res, 200, await login(req));
  if (p === '/api/auth/me' && m === 'GET') return send(res, 200, await requireUser(req));

  // connected third-party accounts (tokens are write-only from the browser's point of view)
  if (p === '/api/me/connections' && m === 'GET') return send(res, 200, await listConnections(await requireUser(req)));
  if (p === '/api/me/connections/sketchfab') {
    const user = await requireUser(req);
    if (m === 'PUT') return send(res, 200, await putSketchfabConnection(user, req));
    if (m === 'DELETE') return send(res, 204, await deleteConnection(user, 'sketchfab'));
  }

  // providers
  if (p === '/api/providers/ambientcg/search' && m === 'GET') return send(res, 200, await ambientcgSearch(url));
  if (p === '/api/providers/ambientcg/download' && m === 'GET') return ambientcgDownload(url, res);
  let mm = /^\/api\/providers\/sketchfab\/download\/([^/]+)$/.exec(p);
  if (mm && m === 'GET') return sketchfabDownload(mm[1], req, res, url.searchParams.get('format'));

  // projects
  if (p === '/api/projects' && m === 'GET') return send(res, 200, await listProjects(await requireUser(req)));
  mm = /^\/api\/projects\/([^/]+)$/.exec(p);
  if (mm) {
    const user = await requireUser(req);
    const pid = safeId(decodeURIComponent(mm[1]), 'project id');
    if (m === 'GET') return getProject(user, pid, res);
    if (m === 'PUT') return send(res, 200, await putProject(user, pid, req));
    if (m === 'DELETE') return send(res, 204, await deleteProject(user, pid));
  }
  mm = /^\/api\/projects\/([^/]+)\/assets$/.exec(p);
  if (mm && m === 'GET') return send(res, 200, await listAssets(await requireUser(req), safeId(decodeURIComponent(mm[1]), 'project id')));
  mm = /^\/api\/projects\/([^/]+)\/assets\/([^/]+)$/.exec(p);
  if (mm) {
    const user = await requireUser(req);
    const pid = safeId(decodeURIComponent(mm[1]), 'project id');
    const aid = decodeURIComponent(mm[2]);
    if (m === 'PUT') return send(res, 200, await putAsset(user, pid, aid, req));
    if (m === 'GET') return getAsset(user, pid, aid, res);
  }
  throw new HttpError(404, 'Unknown endpoint');
}

export function createServer() {
  return http.createServer(async (req, res) => {
    try {
      await route(req, res);
    } catch (e) {
      if (e?.code === 'ERR_STREAM_PREMATURE_CLOSE') return; // client went away mid-stream
      const status = e instanceof HttpError ? e.status : 500;
      if (status === 500) console.error(`[${new Date().toISOString()}] ${req.method} ${req.url}`, e);
      if (!res.headersSent) send(res, status, { error: status === 500 ? 'Internal server error' : e.message });
      else res.destroy();
    }
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await fsp.mkdir(DATA_DIR, { recursive: true });
  createServer().listen(PORT, HOST, () => {
    console.log(`Virtual Cinematic Studio backend ${VERSION} on http://${HOST}:${PORT}  (data: ${DATA_DIR})`);
    console.log(`  Sketchfab downloads: users' connected accounts${SKETCHFAB_TOKEN ? ' + server token' : ''}`);
    if (STATIC_DIR) console.log(`  Serving static app from ${STATIC_DIR}`);
  });
}
