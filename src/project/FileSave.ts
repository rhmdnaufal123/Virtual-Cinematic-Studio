import { isIOS, isStandalone } from '@/app/pwa';
import { isAndroidApp, saveToDocuments, shareSaved, type SavedFile } from '@/platform/Android';

/**
 * Saving generated files (renders, storyboards, project files).
 *
 * Browsers: a regular `<a download>` link.
 * iPad / iPhone app installed on the Home Screen: a download link there opens a full-screen
 * preview with no way back into the app, so files go through the share sheet instead
 * ("Save to Files", AirDrop, Mail …). The share sheet needs a fresh tap: after a long render the
 * tap that started it has expired, so the file waits in a "Save" card until the user taps it.
 * Android app (WebView): no downloads at all, so the file is written to
 * Documents/Virtual Cinematic Studio and the card offers the Android share sheet.
 */

export interface PendingFile {
  file: File;
  url: string;
  /** Android app: where the file was written */
  saved?: SavedFile;
}

let pending: PendingFile | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const pendingFiles = {
  subscribe(l: () => void) {
    listeners.add(l);
    return () => void listeners.delete(l);
  },
  get: () => pending
};

export function clearPendingFile() {
  if (pending) URL.revokeObjectURL(pending.url);
  pending = null;
  emit();
}

function useShareSheet(file: File): boolean {
  if (!isIOS() || !isStandalone()) return false;
  try {
    return !!navigator.canShare?.({ files: [file] });
  } catch {
    return false;
  }
}

/** Opens the share sheet for the pending file. Call from a tap handler. */
export async function sharePendingFile(): Promise<void> {
  if (!pending) return;
  if (pending.saved) {
    await shareSaved(pending.saved);
    return;
  }
  try {
    await navigator.share({ files: [pending.file] });
    clearPendingFile();
  } catch (e) {
    if ((e as Error).name === 'AbortError') return; // user closed the sheet: keep the card
    throw e;
  }
}

function anchorDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

function saveOnAndroid(file: File) {
  saveToDocuments(file, file.name)
    .then((saved) => {
      if (pending) URL.revokeObjectURL(pending.url);
      pending = { file, url: URL.createObjectURL(file), saved };
      emit();
    })
    .catch(async (e: Error) => {
      const { useEditor } = await import('@/app/store');
      useEditor.getState().toast(`Could not save ${file.name}: ${e.message}`, 'error', 8000);
    });
}

export function downloadBlob(blob: Blob, fileName: string) {
  const file = new File([blob], fileName, { type: blob.type || 'application/octet-stream' });
  if (isAndroidApp()) {
    saveOnAndroid(file);
    return;
  }
  if (!useShareSheet(file)) {
    anchorDownload(blob, fileName);
    return;
  }
  if (pending) URL.revokeObjectURL(pending.url);
  pending = { file, url: URL.createObjectURL(file) };
  const active = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation?.isActive;
  if (active) {
    // Still inside the user's tap (quick exports): open the sheet straight away.
    sharePendingFile().catch(() => emit());
    return;
  }
  emit();
}
