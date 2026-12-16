import type { ProjectDoc } from './types';

/**
 * Local persistence in IndexedDB:
 *  - `projects`: latest ProjectDoc per project id
 *  - `versions`: autosave / manual snapshots (version history), capped per project
 *  - `blobs`: binary asset payloads (models, textures, HDRIs, audio, splats) keyed by asset id
 */

const DB_NAME = 'virtual-cinematic-studio';
const DB_VERSION = 1;
const MAX_VERSIONS = 30;

export interface ProjectSummary {
  id: string;
  name: string;
  updatedAt: number;
  createdAt: number;
  thumbnail: string | null;
  scenes: number;
}

export interface VersionEntry {
  key: string;
  projectId: string;
  savedAt: number;
  label: string;
  doc: ProjectDoc;
}

let dbPromise: Promise<IDBDatabase> | null = null;

function hasIdb() {
  return typeof indexedDB !== 'undefined';
}

function open(): Promise<IDBDatabase> {
  if (!hasIdb()) return Promise.reject(new Error('IndexedDB is not available in this browser.'));
  if (!dbPromise)
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('versions')) {
          const v = db.createObjectStore('versions', { keyPath: 'key' });
          v.createIndex('projectId', 'projectId');
        }
        if (!db.objectStoreNames.contains('blobs')) db.createObjectStore('blobs');
        if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta');
      };
      req.onsuccess = () => {
        const db = req.result;
        // another tab upgrading the database: close so it is not blocked by this one
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        dbPromise = null;
        reject(req.error);
      };
      // an older copy of the app open in another tab / the installed app holds the database:
      // say so instead of waiting forever
      req.onblocked = () => {
        dbPromise = null;
        reject(new Error('Project storage is blocked by another open copy of the studio (another tab or the installed app). Close it and try again.'));
      };
    });
  return dbPromise;
}

/** Transactions that never complete (storage quota prompts, a wedged database) fail after this. */
const TX_TIMEOUT_MS = 60000;

function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(`Project storage did not answer within ${TX_TIMEOUT_MS / 1000} s (${store}).`)), TX_TIMEOUT_MS);
        const done = (f: () => void) => () => {
          clearTimeout(timer);
          f();
        };
        let t: IDBTransaction;
        let req: IDBRequest<T> | void;
        try {
          t = db.transaction(store, mode);
          req = fn(t.objectStore(store));
        } catch (e) {
          clearTimeout(timer);
          dbPromise = null; // a closed connection: reopen next time
          reject(e);
          return;
        }
        t.oncomplete = done(() => resolve(req ? (req.result as T) : (undefined as T)));
        t.onerror = done(() => reject(t.error));
        t.onabort = done(() => reject(t.error ?? new Error('Project storage transaction aborted (storage full?)')));
      })
  );
}

export const Storage = {
  async saveProject(doc: ProjectDoc, versionLabel?: string) {
    const copy = { ...doc, updatedAt: Date.now() };
    await tx('projects', 'readwrite', (s) => s.put(copy));
    await tx('meta', 'readwrite', (s) => s.put(copy.id, 'lastProjectId'));
    if (versionLabel) await this.addVersion(copy, versionLabel);
    return copy.updatedAt;
  },

  async loadProject(id: string): Promise<ProjectDoc | null> {
    return (await tx<ProjectDoc | undefined>('projects', 'readonly', (s) => s.get(id))) ?? null;
  },

  async lastProjectId(): Promise<string | null> {
    try {
      return (await tx<string | undefined>('meta', 'readonly', (s) => s.get('lastProjectId'))) ?? null;
    } catch {
      return null;
    }
  },

  async listProjects(): Promise<ProjectSummary[]> {
    const all = (await tx<ProjectDoc[]>('projects', 'readonly', (s) => s.getAll())) ?? [];
    return all
      .map((p) => ({ id: p.id, name: p.name, updatedAt: p.updatedAt, createdAt: p.createdAt, thumbnail: p.thumbnail, scenes: p.scenes.length }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  },

  async deleteProject(id: string) {
    const doc = await this.loadProject(id);
    await tx('projects', 'readwrite', (s) => s.delete(id));
    const versions = await this.listVersions(id);
    for (const v of versions) await tx('versions', 'readwrite', (s) => s.delete(v.key));
    if (doc) for (const a of doc.assets) if (a.storage === 'local') await this.deleteBlob(a.id);
  },

  async addVersion(doc: ProjectDoc, label: string) {
    const entry: VersionEntry = { key: `${doc.id}:${Date.now()}`, projectId: doc.id, savedAt: Date.now(), label, doc };
    await tx('versions', 'readwrite', (s) => s.put(entry));
    const versions = await this.listVersions(doc.id);
    for (const v of versions.slice(MAX_VERSIONS)) await tx('versions', 'readwrite', (s) => s.delete(v.key));
  },

  async listVersions(projectId: string): Promise<VersionEntry[]> {
    const db = await open();
    return new Promise((resolve, reject) => {
      const t = db.transaction('versions', 'readonly');
      const req = t.objectStore('versions').index('projectId').getAll(projectId);
      req.onsuccess = () => resolve((req.result as VersionEntry[]).sort((a, b) => b.savedAt - a.savedAt));
      req.onerror = () => reject(req.error);
    });
  },

  async putBlob(id: string, blob: Blob) {
    await tx('blobs', 'readwrite', (s) => s.put(blob, id));
    // a replaced file (e.g. smaller textures) must not be served from the old object URL
    const url = urlCache.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      urlCache.delete(id);
    }
  },

  async getBlob(id: string): Promise<Blob | null> {
    return (await tx<Blob | undefined>('blobs', 'readonly', (s) => s.get(id))) ?? null;
  },

  async deleteBlob(id: string) {
    await tx('blobs', 'readwrite', (s) => s.delete(id));
    // an asset's kept full-resolution original goes with it
    if (!id.startsWith('orig:')) await tx('blobs', 'readwrite', (s) => s.delete(`orig:${id}`));
    const url = urlCache.get(id);
    if (url) URL.revokeObjectURL(url);
    urlCache.delete(id);
  },

  async estimate(): Promise<{ usage: number; quota: number } | null> {
    if (!navigator.storage?.estimate) return null;
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  }
};

const urlCache = new Map<string, string>();

/** Object URL for a locally stored asset blob (cached for the session). */
export async function blobUrl(assetId: string): Promise<string | null> {
  const cached = urlCache.get(assetId);
  if (cached) return cached;
  const blob = await Storage.getBlob(assetId);
  if (!blob) return null;
  const url = URL.createObjectURL(blob);
  urlCache.set(assetId, url);
  return url;
}
