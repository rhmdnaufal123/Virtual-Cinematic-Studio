import { Storage } from './Storage';
import { validateProject } from './ProjectIO';
import type { ProjectDoc } from './types';

/**
 * Client for the companion backend (server/index.mjs): account auth, project metadata and asset
 * object storage. The session token is a per-user login token (not a third-party API key).
 */
const TOKEN_KEY = 'vcs.cloudToken';

export interface CloudUser {
  id: string;
  email: string;
}
export interface CloudProject {
  id: string;
  name: string;
  updatedAt: number;
  sizeBytes: number;
  assetIds: string[];
}

export const Cloud = {
  token: () => localStorage.getItem(TOKEN_KEY),
  logout: () => localStorage.removeItem(TOKEN_KEY),

  async req<T>(method: string, path: string, body?: BodyInit | object, raw = false): Promise<T> {
    const headers: Record<string, string> = {};
    const t = Cloud.token();
    if (t) headers.Authorization = `Bearer ${t}`;
    let payload: BodyInit | undefined;
    if (body instanceof Blob || body instanceof ArrayBuffer || typeof body === 'string') payload = body as BodyInit;
    else if (body) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const r = await fetch(`/api${path}`, { method, headers, body: payload });
    if (!r.ok) {
      let msg = `${r.status} ${r.statusText}`;
      try {
        msg = ((await r.json()) as { error?: string }).error ?? msg;
      } catch {
        /* not json */
      }
      throw new Error(msg);
    }
    return (raw ? r.blob() : r.status === 204 ? null : r.json()) as Promise<T>;
  },

  async login(email: string, password: string, register = false): Promise<CloudUser> {
    const r = await Cloud.req<{ token: string; user: CloudUser }>('POST', `/auth/${register ? 'register' : 'login'}`, { email, password });
    localStorage.setItem(TOKEN_KEY, r.token);
    return r.user;
  },

  me: () => Cloud.req<CloudUser>('GET', '/auth/me'),
  list: () => Cloud.req<CloudProject[]>('GET', '/projects'),
  remove: (id: string) => Cloud.req<null>('DELETE', `/projects/${encodeURIComponent(id)}`),

  async push(doc: ProjectDoc, onProgress?: (label: string) => void) {
    const existing = await Cloud.req<string[]>('GET', `/projects/${encodeURIComponent(doc.id)}/assets`).catch(() => [] as string[]);
    const have = new Set(existing);
    for (const a of doc.assets) {
      if (a.storage !== 'local' || have.has(a.id)) continue;
      const blob = await Storage.getBlob(a.id);
      if (!blob) continue;
      onProgress?.(`Uploading ${a.name}`);
      await Cloud.req('PUT', `/projects/${encodeURIComponent(doc.id)}/assets/${encodeURIComponent(a.id)}`, blob);
    }
    onProgress?.('Uploading project');
    await Cloud.req('PUT', `/projects/${encodeURIComponent(doc.id)}`, doc);
  },

  async pull(id: string, onProgress?: (label: string) => void): Promise<ProjectDoc> {
    const doc = validateProject(await Cloud.req<ProjectDoc>('GET', `/projects/${encodeURIComponent(id)}`));
    for (const a of doc.assets) {
      if (a.storage !== 'local' || (await Storage.getBlob(a.id))) continue;
      onProgress?.(`Downloading ${a.name}`);
      const blob = await Cloud.req<Blob>('GET', `/projects/${encodeURIComponent(id)}/assets/${encodeURIComponent(a.id)}`, undefined, true);
      await Storage.putBlob(a.id, blob);
    }
    await Storage.saveProject(doc, 'Pulled from cloud');
    return doc;
  }
};
