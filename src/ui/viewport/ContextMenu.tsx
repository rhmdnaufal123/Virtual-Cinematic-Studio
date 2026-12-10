import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useEditor } from '@/app/store';
import { addCamera, deleteSelection, duplicateSelection, focusSelection, keySelection, lookThrough, snapSelection } from '@/app/actions';
import { Icon } from '../components/Icon';
import { cx } from '../components/ui';

type Item = { label: string; icon: string; run: () => void; danger?: boolean; disabled?: boolean } | 'sep';

/**
 * Viewport context menu: long press (touch / Pencil) or right click without dragging. The engine
 * picks and selects the object under the finger first (Engine.openContextMenu), so every
 * action works on the selection, exactly like the toolbar, keyboard and inspector versions.
 */
export function ViewportContextMenu() {
  const [at, setAt] = useState<{ x: number; y: number; id: string | null } | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const objects = useEditor((s) => s.scene().objects);
  const selection = useEditor((s) => s.selection);

  useEffect(() => {
    const on = (e: Event) => setAt((e as CustomEvent<{ x: number; y: number; id: string | null }>).detail);
    window.addEventListener('vcs:context-menu', on);
    return () => window.removeEventListener('vcs:context-menu', on);
  }, []);
  useLayoutEffect(() => {
    if (!at) return setPos(null);
    const el = ref.current;
    const w = el?.offsetWidth ?? 220;
    const h = el?.offsetHeight ?? 300;
    // beside the finger (not under it), kept on screen
    let left = at.x + 14;
    if (left + w > window.innerWidth - 8) left = Math.max(8, at.x - w - 14);
    const top = Math.max(8, Math.min(at.y - 20, window.innerHeight - h - 8));
    setPos({ left, top });
  }, [at]);
  useEffect(() => {
    if (!at) return;
    const close = () => setAt(null);
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close();
    // registered after the opening gesture, so the finger that opened it does not close it
    const t = window.setTimeout(() => {
      window.addEventListener('pointerdown', down, true);
      window.addEventListener('keydown', key);
    }, 0);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('pointerdown', down, true);
      window.removeEventListener('keydown', key);
    };
  }, [at]);
  if (!at) return null;

  const s = useEditor.getState;
  const obj = at.id ? objects[at.id] : null;
  const sel = selection.filter((id) => objects[id]);
  const many = sel.length > 1;
  const items: Item[] = [];
  if (obj) {
    const allHidden = sel.every((id) => !objects[id].visible);
    const allLocked = sel.every((id) => objects[id].locked);
    items.push(
      { label: 'Frame in view', icon: 'focus', run: focusSelection },
      { label: 'Properties', icon: 'settings', run: () => (window.innerWidth < 720 ? s().setUi({ sheet: 'inspector' }) : s().setUi({ rightOpen: true })) }
    );
    if (obj.kind === 'camera' && !many) items.push({ label: 'Look through camera', icon: 'camera', run: () => lookThrough(obj.id) });
    if (obj.kind === 'light' && !many) items.push({ label: 'Aim at… (tap target)', icon: 'target', run: () => useEditor.setState({ aimPick: obj.id }) });
    items.push(
      'sep',
      { label: 'Snap to floor', icon: 'download', run: () => snapSelection('floor') },
      { label: 'Snap onto surface below', icon: 'box', run: () => snapSelection('surface') },
      { label: 'Keyframe transform', icon: 'key', run: keySelection },
      'sep',
      { label: many ? `Duplicate ${sel.length}` : 'Duplicate', icon: 'copy', run: duplicateSelection },
      { label: allHidden ? 'Show' : 'Hide', icon: allHidden ? 'eye' : 'eyeoff', run: () => s().mutateScene((sc) => sel.forEach((id) => (sc.objects[id].visible = allHidden))) },
      { label: allLocked ? 'Unlock' : 'Lock', icon: allLocked ? 'unlock' : 'lock', run: () => s().mutateScene((sc) => sel.forEach((id) => (sc.objects[id].locked = !allLocked))) },
      { label: many ? `Delete ${sel.length}` : 'Delete', icon: 'trash', danger: true, run: deleteSelection }
    );
  } else {
    items.push(
      { label: 'Add camera from this view', icon: 'camera', run: () => addCamera({ fromView: true }) },
      { label: 'Open library', icon: 'folder', run: () => (window.innerWidth < 720 ? s().setUi({ sheet: 'library' }) : s().setUi({ leftOpen: true })) },
      'sep',
      { label: 'Undo', icon: 'undo', run: () => s().undo(), disabled: !s().history.past.length },
      { label: 'Redo', icon: 'redo', run: () => s().redo(), disabled: !s().history.future.length }
    );
  }

  return createPortal(
    <div
      ref={ref}
      role="menu"
      aria-label={obj ? `${obj.name} actions` : 'Viewport actions'}
      data-testid="viewport-menu"
      className="fixed z-[90] min-w-[210px] overflow-hidden rounded-xl border border-ink-600 bg-ink-850/95 py-1 shadow-2xl backdrop-blur"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999 }}
      onContextMenu={(e) => e.preventDefault()}
    >
      <div className="truncate px-3 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-400">{obj ? (many ? `${sel.length} selected` : obj.name) : 'Viewport'}</div>
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="my-1 border-t border-ink-700" />
        ) : (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={() => {
              setAt(null);
              it.run();
            }}
            className={cx('menu-item flex w-full items-center gap-2.5 px-3 py-1.5 text-left text-[13px] disabled:opacity-40', it.danger ? 'text-red-300 hover:bg-red-500/15' : 'text-ink-100 hover:bg-ink-700')}
          >
            <Icon name={it.icon} size={15} className="text-ink-300" />
            {it.label}
          </button>
        )
      )}
    </div>,
    document.body
  );
}
