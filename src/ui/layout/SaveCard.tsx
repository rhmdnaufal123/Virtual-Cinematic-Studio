import { useSyncExternalStore } from 'react';
import { clearPendingFile, pendingFiles, sharePendingFile } from '@/project/FileSave';
import { useEditor } from '@/app/store';
import { Icon } from '../components/Icon';

/** "Tap to save" card for the installed iPad / iPhone app, "Saved · Share" card in the Android app (see project/FileSave.ts). */
export function SaveCard() {
  const p = useSyncExternalStore(pendingFiles.subscribe, pendingFiles.get);
  if (!p) return null;
  const b = p.file.size;
  const size = b < 1024 ? `${b} B` : b < 1024 ** 2 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1024 ** 2).toFixed(1)} MB`;
  const save = () => sharePendingFile().catch((e: Error) => useEditor.getState().toast(`Could not open the share sheet: ${e.message}`, 'error'));
  const saved = p.saved;
  return (
    <div role="dialog" aria-label="Save file" className="fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-[70] mx-auto flex w-[min(92vw,440px)] items-center gap-3 rounded-xl border border-ink-600 bg-ink-850/95 p-3 shadow-2xl backdrop-blur">
      <Icon name="download" size={20} className="shrink-0 text-accent" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13px] text-ink-100">{p.file.name}</div>
        <div className="text-[11px] text-ink-400">{saved ? `${size} · saved to ${saved.shownPath}` : `${size} · ready — tap Save, then “Save to Files”`}</div>
      </div>
      <button type="button" onClick={save} className="h-11 shrink-0 rounded-lg bg-accent px-4 text-[13px] font-semibold text-ink-950">
        {saved ? 'Share' : 'Save'}
      </button>
      <button type="button" onClick={clearPendingFile} title={saved ? 'Close (the file stays saved)' : 'Discard'} className="grid h-11 w-9 shrink-0 place-items-center text-ink-400">
        <Icon name="x" size={16} />
      </button>
    </div>
  );
}
