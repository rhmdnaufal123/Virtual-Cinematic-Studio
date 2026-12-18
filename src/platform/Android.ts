import { Capacitor } from '@capacitor/core';

/**
 * Android app (Capacitor wrapper in android/, see docs/ANDROID.md).
 *
 * The same web build runs inside an Android System WebView. Three things a browser tab gets for
 * free do not exist there and are done natively instead:
 * - downloads: a WebView ignores `<a download>` (blob URLs never reach the Downloads app), so
 *   generated files are written to Documents/Virtual Cinematic Studio with the Filesystem plugin
 *   and can be passed on with the Android share sheet;
 * - file pickers: Capacitor turns `accept=".glb,.fbx,…"` into MIME types and drops extensions
 *   Android has no MIME type for, so the picker would hide .glb / .fbx / .splat files (or fail when
 *   none is left); on Android the picker is opened unfiltered and the importer checks the files;
 * - the back button closes the open dialog / sheet / panel instead of quitting the app.
 */

export function isAndroidApp(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

/** The `accept` attribute for a file input: unfiltered in the Android app (see above). */
export function pickerAccept(accept: string): string | undefined {
  return isAndroidApp() ? undefined : accept;
}

export const ANDROID_FOLDER = 'Virtual Cinematic Studio';

/** base64 of a byte range; chunked so large renders never build one huge string */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Unique name in the folder: "shot.png", "shot (2).png", … */
async function freeName(dir: string, fileName: string): Promise<string> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  let existing: string[] = [];
  try {
    existing = (await Filesystem.readdir({ path: dir, directory: Directory.Documents })).files.map((f) => f.name);
  } catch {
    /* folder not there yet */
  }
  if (!existing.includes(fileName)) return fileName;
  const dot = fileName.lastIndexOf('.');
  const base = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  for (let n = 2; ; n++) {
    const name = `${base} (${n})${ext}`;
    if (!existing.includes(name)) return name;
  }
}

export interface SavedFile {
  /** content:// or file:// URI the share sheet can open */
  uri: string;
  /** shown to the user, e.g. "Documents/Virtual Cinematic Studio/shot.png" */
  shownPath: string;
  name: string;
}

/** Writes a generated file to Documents/Virtual Cinematic Studio in 3 MB chunks. */
export async function saveToDocuments(blob: Blob, fileName: string): Promise<SavedFile> {
  const { Filesystem, Directory } = await import('@capacitor/filesystem');
  const name = await freeName(ANDROID_FOLDER, fileName.replace(/[\\/:*?"<>|]/g, '_'));
  const path = `${ANDROID_FOLDER}/${name}`;
  const CHUNK = 3 * 1024 * 1024; // multiple of 3: chunks encode without base64 padding in between
  const first = new Uint8Array(await blob.slice(0, CHUNK).arrayBuffer());
  await Filesystem.writeFile({ path, data: toBase64(first), directory: Directory.Documents, recursive: true });
  for (let at = CHUNK; at < blob.size; at += CHUNK) {
    const part = new Uint8Array(await blob.slice(at, at + CHUNK).arrayBuffer());
    await Filesystem.appendFile({ path, data: toBase64(part), directory: Directory.Documents });
  }
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Documents });
  return { uri, shownPath: `Documents/${path}`, name };
}

/** Opens the Android share sheet for a saved file (Drive, Gmail, WhatsApp, Nearby Share …). */
export async function shareSaved(file: SavedFile): Promise<void> {
  const { Share } = await import('@capacitor/share');
  await Share.share({ title: file.name, files: [file.uri], dialogTitle: `Share ${file.name}` });
}

interface BackHandlers {
  /** returns true when it closed something */
  closeTopmost: () => boolean;
}

/** Full-screen viewport, back button, keep the WebView's storage. Call once at start-up. */
export async function initAndroidApp(h: BackHandlers): Promise<void> {
  if (!isAndroidApp()) return;
  document.documentElement.classList.add('android-app');
  const { SystemBars } = await import('@capacitor/core');
  // more room for the viewport: bars come back with a swipe from the edge
  SystemBars.hide().catch(() => {});
  const { App } = await import('@capacitor/app');
  App.addListener('backButton', () => {
    if (h.closeTopmost()) return;
    // nothing left to close: send the app to the background (the project stays as it is)
    void App.minimizeApp();
  });
  App.addListener('resume', () => SystemBars.hide().catch(() => {}));
}
