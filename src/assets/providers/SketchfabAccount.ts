import { ImportError } from '../ImportManager';
import { Cloud } from '@/project/CloudClient';
import { backendHealth, fetchBytes } from './net';

/**
 * Connecting the user's own Sketchfab account so models can be downloaded from inside the app.
 *
 * The Sketchfab Data API only serves downloads to an authenticated user, with that user's personal
 * API token (sketchfab.com → Settings → Password & API). The app never ships a token of its own.
 * Where the token is kept is the user's choice:
 *
 * - **Cloud account** (companion backend signed in): the token is sent once to the backend, which
 *   checks it with Sketchfab and stores it encrypted (AES-256-GCM) with the user's account. The
 *   browser only learns the Sketchfab user name; downloads go through the backend.
 * - **This device** (no backend, e.g. the GitHub Pages / iPad build): the token stays in this
 *   browser's local storage and is only ever sent to api.sketchfab.com (which allows these
 *   cross-origin requests). Anyone using this browser profile can use it, so disconnect on shared
 *   devices.
 *
 * A server-wide token (SKETCHFAB_API_TOKEN on the backend) still works as a fallback.
 */

const DEVICE_KEY = 'vcs.sketchfab.token';
const DEVICE_USER_KEY = 'vcs.sketchfab.user';
const API = 'https://api.sketchfab.com/v3';

export interface SketchfabUser {
  username: string;
  displayName: string;
}

export type SketchfabRoute = { via: 'device'; user: SketchfabUser | null } | { via: 'cloud'; user: SketchfabUser | null } | { via: 'server' } | { via: 'none'; reason: string };

/** Personal API tokens are 32 hex characters; reject anything else before it leaves the page. */
export function normaliseToken(raw: string): string {
  const t = raw.trim().replace(/^Token\s+/i, '');
  if (!/^[A-Za-z0-9]{20,64}$/.test(t)) throw new Error('That does not look like a Sketchfab API token (letters and digits only, as shown under Settings → Password & API).');
  return t;
}

/** Ask Sketchfab who the token belongs to (also proves it is valid). */
export async function verifyToken(token: string, signal?: AbortSignal): Promise<SketchfabUser> {
  const r = await fetch(`${API}/me`, { headers: { Authorization: `Token ${token}` }, signal });
  if (r.status === 401 || r.status === 403) throw new Error('Sketchfab rejected this token. Copy it again from Settings → Password & API.');
  if (!r.ok) throw new Error(`Sketchfab responded ${r.status}`);
  const me = (await r.json()) as { username?: string; displayName?: string };
  return { username: me.username ?? '?', displayName: me.displayName || me.username || '?' };
}

function deviceUser(): SketchfabUser | null {
  try {
    return JSON.parse(localStorage.getItem(DEVICE_USER_KEY) ?? 'null') as SketchfabUser | null;
  } catch {
    return null;
  }
}

/** Is the companion backend up and is the user signed in to it? */
async function cloudSession() {
  const health = await backendHealth();
  return { health, signedIn: !!health && !!Cloud.token() };
}

export const SketchfabAccount = {
  hasDeviceToken: () => !!localStorage.getItem(DEVICE_KEY),

  /** Validate and save on this device. */
  async connectDevice(raw: string): Promise<SketchfabUser> {
    const token = normaliseToken(raw);
    const user = await verifyToken(token);
    localStorage.setItem(DEVICE_KEY, token);
    localStorage.setItem(DEVICE_USER_KEY, JSON.stringify(user));
    return user;
  },

  disconnectDevice() {
    localStorage.removeItem(DEVICE_KEY);
    localStorage.removeItem(DEVICE_USER_KEY);
  },

  /** Validate (on the backend) and save encrypted with the signed-in cloud account. */
  async connectCloud(raw: string): Promise<SketchfabUser> {
    const token = normaliseToken(raw);
    const r = await Cloud.req<{ user: SketchfabUser }>('PUT', '/me/connections/sketchfab', { token });
    return r.user;
  },

  disconnectCloud: () => Cloud.req<null>('DELETE', '/me/connections/sketchfab'),

  async cloudStatus(): Promise<SketchfabUser | null> {
    const { signedIn } = await cloudSession();
    if (!signedIn) return null;
    const r = await Cloud.req<{ sketchfab: { connected: boolean; user?: SketchfabUser } }>('GET', '/me/connections').catch(() => null);
    return r?.sketchfab.connected ? (r.sketchfab.user ?? null) : null;
  },

  /** How a download would be authorised right now. */
  async route(): Promise<SketchfabRoute> {
    const { health, signedIn } = await cloudSession();
    if (signedIn) {
      const u = await SketchfabAccount.cloudStatus();
      if (u) return { via: 'cloud', user: u };
    }
    if (SketchfabAccount.hasDeviceToken()) return { via: 'device', user: deviceUser() };
    if (health?.providers.sketchfab?.enabled) return { via: 'server' };
    return { via: 'none', reason: 'Connect your Sketchfab account (API token) to download models inside the app.' };
  },

  /**
   * Download a model's GLB (or glTF ZIP) bytes with whichever authorisation is available. `format`
   * asks for one archive (when the model offers it); default: GLB, else the glTF ZIP.
   */
  async download(uid: string, onProgress?: (p: number, label: string) => void, signal?: AbortSignal, onBytes?: (loaded: number, total: number) => void, format?: 'glb' | 'gltf'): Promise<Uint8Array> {
    if (!/^[a-f0-9]{32}$/i.test(uid)) throw new Error('Invalid Sketchfab model id');
    const route = await SketchfabAccount.route();
    if (route.via === 'none') throw new Error(route.reason);
    const progress = (label: string) => (l: number, t: number) => {
      onBytes?.(l, t);
      onProgress?.(t ? l / t : 0, label);
    };
    if (route.via === 'device') {
      const token = localStorage.getItem(DEVICE_KEY)!;
      onProgress?.(0, 'Requesting download');
      // the download request itself must answer within 30 s (the file transfer has its own stall timeout)
      const ac = new AbortController();
      const timer = setTimeout(() => ac.abort(new DOMException('Sketchfab did not answer the download request within 30 s', 'TimeoutError')), 30000);
      const relay = () => ac.abort(signal?.reason);
      signal?.addEventListener('abort', relay, { once: true });
      const r = await fetch(`${API}/models/${uid}/download`, { headers: { Authorization: `Token ${token}` }, signal: ac.signal }).finally(() => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', relay);
      });
      if (r.status === 401) throw new Error('Sketchfab no longer accepts the saved token. Connect your account again.');
      if (r.status === 403 || r.status === 404) throw new Error('This model is not downloadable (the author may have changed its settings).');
      if (r.status === 429) throw new ImportError('rate-limit', 'Sketchfab download limit reached — try again later.');
      if (!r.ok) throw new Error(`Sketchfab responded ${r.status}`);
      const d = (await r.json()) as { glb?: { url: string; size?: number }; gltf?: { url: string; size?: number } };
      const file = (format ? d[format] : null) ?? d.glb ?? d.gltf;
      if (!file?.url) throw new Error('Sketchfab offers no glTF/GLB download for this model.');
      // the signed file URL is public for a short time and served with CORS by Sketchfab's storage
      return fetchBytes(file.url, progress('Downloading model'), signal);
    }
    const headers: Record<string, string> = {};
    const t = Cloud.token();
    if (t) headers.Authorization = `Bearer ${t}`;
    return fetchBytes(`/api/providers/sketchfab/download/${uid}${format ? `?format=${format}` : ''}`, progress('Downloading model'), signal, { headers });
  }
};
