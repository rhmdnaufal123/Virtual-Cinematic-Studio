import { strFromU8, strToU8, unzipSync, zipSync, type Zippable } from 'fflate';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import { Storage } from './Storage';
import { createId } from './defaults';
import { DEFAULT_GI, type ProjectDoc } from './types';

const AUTOSAVE_MS = 30_000;
let autosaveTimer = 0;
let saving = false;

import { downloadBlob } from './FileSave';
export { downloadBlob };

export function safeFileName(name: string) {
  return name.replace(/[^\w\- .]+/g, '_').trim() || 'project';
}

/** Validate & migrate a parsed project document. Throws a readable error. */
export function validateProject(raw: unknown): ProjectDoc {
  const p = raw as ProjectDoc;
  if (!p || typeof p !== 'object' || p.format !== 'vcs-project') throw new Error('Not a Virtual Cinematic Studio project file.');
  if (p.formatVersion !== 1) throw new Error(`Unsupported project format version ${String(p.formatVersion)}.`);
  if (!Array.isArray(p.scenes) || !p.scenes.length) throw new Error('Project contains no scenes.');
  for (const s of p.scenes) {
    if (!s.objects || !Array.isArray(s.order) || !s.timeline || !s.environment) throw new Error(`Scene “${s.name}” is incomplete.`);
    s.shots ??= [];
    s.bookmarks ??= [];
    s.timeline.audio ??= [];
    s.timeline.markers ??= [];
    s.environment.gi ??= { ...DEFAULT_GI };
  }
  p.assets ??= [];
  if (!p.scenes.some((s) => s.id === p.activeSceneId)) p.activeSceneId = p.scenes[0].id;
  return p;
}

let lastThumb: { projectId: string; data: string } | null = null;

/**
 * Save the current project to IndexedDB (optionally as a named version).
 * A thumbnail is rendered for explicit saves and versions only: rendering it borrows the viewport
 * for a few frames, which would flicker on every background autosave.
 */
export async function saveProject(versionLabel?: string, opts: { thumbnail?: boolean } = {}) {
  if (saving) return;
  saving = true;
  const s = useEditor.getState();
  try {
    const projectId = s.project.id;
    if (opts.thumbnail ?? true) {
      try {
        const thumb = await engine()?.thumbnail(undefined, 320);
        if (thumb) lastThumb = { projectId, data: thumb };
      } catch {
        /* thumbnail optional */
      }
    }
    // read the project after the (async) thumbnail so edits made meanwhile are included
    const current = useEditor.getState().project;
    const thumbnail = lastThumb?.projectId === current.id ? lastThumb.data : current.thumbnail;
    const doc = thumbnail ? { ...current, thumbnail } : current;
    await Storage.saveProject(doc, versionLabel);
    if (useEditor.getState().project === current) useEditor.getState().markSaved();
    if (versionLabel) s.toast(`Saved version “${versionLabel}”`, 'success');
  } catch (e) {
    s.toast(`Save failed: ${(e as Error).message}`, 'error');
  } finally {
    saving = false;
  }
}

/** Starts the autosave loop: every 30 s when dirty, plus an autosave version every 10 minutes. */
export function startAutosave() {
  if (autosaveTimer) return;
  let lastVersion = Date.now();
  autosaveTimer = window.setInterval(() => {
    const s = useEditor.getState();
    if (!s.dirty || s.playback.playing) return;
    const versionDue = Date.now() - lastVersion > 10 * 60_000;
    if (versionDue) lastVersion = Date.now();
    void saveProject(versionDue ? 'Autosave' : undefined, { thumbnail: versionDue });
  }, AUTOSAVE_MS);
  // iPadOS / iOS Safari may never fire beforeunload (app switch, tab closed from the overview,
  // the installed app swiped away): save as soon as the page is hidden
  const flush = () => {
    if (useEditor.getState().dirty) void saveProject(undefined, { thumbnail: false });
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);
  window.addEventListener('beforeunload', (e) => {
    if (useEditor.getState().dirty) {
      void saveProject(undefined, { thumbnail: false });
      e.preventDefault();
    }
  });
}

export async function openProject(id: string) {
  // switching projects never loses work: unsaved changes are saved first
  if (useEditor.getState().dirty && useEditor.getState().project.id !== id) await saveProject(undefined, { thumbnail: false });
  const doc = await Storage.loadProject(id);
  if (!doc) throw new Error('Project not found.');
  const s = useEditor.getState();
  s.loadProject(validateProject(doc));
  s.setUi({ dialog: null });
  s.markSaved();
  s.toast(`Opened ${doc.name}`, 'success');
}

export function exportProjectJson() {
  const p = useEditor.getState().project;
  const blob = new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' });
  downloadBlob(blob, `${safeFileName(p.name)}.vcs.json`);
}

/** ZIP with project.json + every locally stored asset blob. */
export async function exportProjectZip() {
  const s = useEditor.getState();
  const p = s.project;
  const files: Zippable = { 'project.json': strToU8(JSON.stringify(p)) };
  let missing = 0;
  for (const a of p.assets) {
    if (a.storage !== 'local') continue;
    const blob = await Storage.getBlob(a.id);
    if (!blob) {
      missing++;
      continue;
    }
    files[`assets/${a.id}/${safeFileName(a.fileName)}`] = [new Uint8Array(await blob.arrayBuffer()), { level: 0 }];
  }
  const credits = p.assets
    .filter((a) => a.license.author || a.license.attributionRequired || a.provider)
    .map((a) => `${a.name} — ${a.license.author ?? 'unknown author'} — ${a.license.name}${a.license.sourceUrl ? ` — ${a.license.sourceUrl}` : ''}`);
  if (credits.length) files['CREDITS.txt'] = strToU8(`Asset credits for “${p.name}”\n\n${credits.join('\n')}\n`);
  const zipped = zipSync(files, { level: 6 });
  downloadBlob(new Blob([zipped as BlobPart], { type: 'application/zip' }), `${safeFileName(p.name)}.vcs.zip`);
  if (missing) s.toast(`${missing} asset file(s) were missing locally and not included`, 'warning');
}

/** Imports a .vcs.json or .vcs.zip project as a new local project. */
export async function importProjectFile(file: File) {
  const s = useEditor.getState();
  let doc: ProjectDoc;
  if (/\.zip$/i.test(file.name)) {
    const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
    const pj = entries['project.json'];
    if (!pj) throw new Error('ZIP does not contain project.json');
    doc = validateProject(JSON.parse(strFromU8(pj)));
    for (const [path, data] of Object.entries(entries)) {
      const m = /^assets\/([^/]+)\//.exec(path);
      if (!m) continue;
      const meta = doc.assets.find((a) => a.id === m[1]);
      await Storage.putBlob(m[1], new Blob([data as BlobPart], { type: meta?.mime ?? 'application/octet-stream' }));
    }
  } else {
    doc = validateProject(JSON.parse(await file.text()));
  }
  // never overwrite an existing local project silently
  const existing = await Storage.loadProject(doc.id);
  if (existing) {
    doc = { ...doc, id: createId('proj'), name: `${doc.name} (imported)` };
  }
  s.loadProject(doc);
  await Storage.saveProject(doc, 'Imported');
  s.markSaved();
  s.setUi({ dialog: null });
  s.toast(`Imported project ${doc.name}`, 'success');
}

/** Restores the last opened project on startup; returns false if none. */
export async function restoreLastProject(): Promise<boolean> {
  try {
    const id = await Storage.lastProjectId();
    if (!id) return false;
    const doc = await Storage.loadProject(id);
    if (!doc) return false;
    useEditor.getState().loadProject(validateProject(doc));
    useEditor.getState().markSaved();
    return true;
  } catch {
    return false;
  }
}
