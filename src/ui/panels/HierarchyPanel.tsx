import { useMemo, useState } from 'react';
import { useEditor, useScene } from '@/app/store';
import type { SceneObject } from '@/project/types';
import { Icon } from '../components/Icon';
import { IconButton, SearchField, cx, Section, TextField } from '../components/ui';
import { addGroup, deleteSelection, duplicateSelection, lookThrough } from '@/app/actions';

const KIND_ICON: Record<SceneObject['kind'], string> = {
  character: 'user',
  prop: 'box',
  light: 'light',
  camera: 'camera',
  model: 'box',
  group: 'folder',
  splat: 'sparkles'
};

export function HierarchyPanel() {
  const scene = useScene();
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const [q, setQ] = useState('');
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const st = useEditor.getState;

  const children = useMemo(() => {
    const m = new Map<string | null, string[]>();
    for (const id of scene.order) {
      const o = scene.objects[id];
      if (!o) continue;
      const p = o.parentId && scene.objects[o.parentId] ? o.parentId : null;
      if (!m.has(p)) m.set(p, []);
      m.get(p)!.push(id);
    }
    return m;
  }, [scene.order, scene.objects]);

  const matches = (o: SceneObject) => !q || o.name.toLowerCase().includes(q.toLowerCase()) || o.kind.includes(q.toLowerCase());
  const flat: Array<{ o: SceneObject; depth: number }> = [];
  const walk = (parent: string | null, depth: number) => {
    for (const id of children.get(parent) ?? []) {
      const o = scene.objects[id];
      if (q) {
        if (matches(o)) flat.push({ o, depth: 0 });
        walk(id, 0);
        continue;
      }
      flat.push({ o, depth });
      if (!collapsed.has(id)) walk(id, depth + 1);
    }
  };
  walk(null, 0);

  const onClick = (e: React.MouseEvent, id: string) => {
    if (e.shiftKey && selection.length) {
      const ids = flat.map((f) => f.o.id);
      const a = ids.indexOf(selection[selection.length - 1]);
      const b = ids.indexOf(id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      st().select(ids.slice(lo, hi + 1), 'add');
    } else st().select([id], e.ctrlKey || e.metaKey ? 'toggle' : 'set');
  };

  return (
    <div className="flex h-full flex-col">
      <Section title="Scenes" defaultOpen={project.scenes.length > 1}>
        <div className="space-y-1">
          {project.scenes.map((sc) => (
            <div key={sc.id} className={cx('group flex items-center gap-1 rounded px-1.5 py-1', sc.id === project.activeSceneId ? 'bg-ink-700' : 'hover:bg-ink-750')}>
              <button type="button" className="flex-1 truncate text-left text-[12px]" onClick={() => st().switchScene(sc.id)}>
                {sc.name}
              </button>
              <IconButton icon="copy" title="Duplicate scene" size={13} className="h-6 min-w-6 opacity-60 group-hover:opacity-100" onClick={() => st().duplicateScene(sc.id)} />
              {project.scenes.length > 1 && <IconButton icon="trash" title="Delete scene" size={13} className="h-6 min-w-6 opacity-60 group-hover:opacity-100" onClick={() => confirm(`Delete scene "${sc.name}"?`) && st().deleteScene(sc.id)} />}
            </div>
          ))}
          <div className="flex gap-1">
            <button type="button" className="flex-1 rounded border border-dashed border-ink-600 py-1 text-[11px] text-ink-300 hover:text-ink-100" onClick={() => st().addScene()}>
              + New scene
            </button>
          </div>
          <TextField value={scene.name} onChange={(v) => st().renameScene(scene.id, v)} placeholder="Scene name" />
        </div>
      </Section>
      <div className="flex items-center gap-1 px-2 py-2">
        <div className="flex-1">
          <SearchField value={q} onChange={setQ} placeholder="Filter objects…" />
        </div>
        <IconButton icon="group" title="Group selection (Ctrl+G)" onClick={() => addGroup()} />
        <IconButton icon="copy" title="Duplicate (Ctrl+D)" onClick={duplicateSelection} disabled={!selection.length} />
        <IconButton icon="trash" title="Delete (Del)" onClick={deleteSelection} disabled={!selection.length} />
      </div>
      <div
        className="min-h-0 flex-1 overflow-y-auto pb-6"
        onDragOver={(e) => dragId && e.preventDefault()}
        onDrop={() => {
          if (dragId) st().setParent(dragId, null);
          setDragId(null);
        }}
      >
        {flat.length === 0 && <div className="px-3 py-6 text-center text-[12px] text-ink-400">{q ? 'No matches.' : 'Scene is empty. Add characters, props, lights or cameras from the library.'}</div>}
        {flat.map(({ o, depth }) => {
          const sel = selection.includes(o.id);
          const hasKids = (children.get(o.id)?.length ?? 0) > 0;
          const isActiveCam = o.kind === 'camera' && scene.activeCameraId === o.id;
          return (
            <div
              key={o.id}
              draggable
              onDragStart={(e) => {
                setDragId(o.id);
                e.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(e) => {
                if (dragId && dragId !== o.id) {
                  e.preventDefault();
                  e.stopPropagation();
                }
              }}
              onDrop={(e) => {
                e.stopPropagation();
                if (dragId && dragId !== o.id) {
                  if (e.altKey) st().reorder(dragId, o.id);
                  else st().setParent(dragId, o.id);
                }
                setDragId(null);
              }}
              onClick={(e) => onClick(e, o.id)}
              onDoubleClick={() => setRenaming(o.id)}
              className={cx('group flex h-7 cursor-default items-center gap-1 pr-1 text-[12px]', sel ? 'bg-accent/15 text-ink-100' : 'text-ink-200 hover:bg-ink-750', !o.visible && 'opacity-50')}
              style={{ paddingLeft: 6 + depth * 14 }}
            >
              <button
                type="button"
                className={cx('grid h-5 w-4 place-items-center text-ink-400', !hasKids && 'invisible')}
                onClick={(e) => {
                  e.stopPropagation();
                  const n = new Set(collapsed);
                  if (n.has(o.id)) n.delete(o.id);
                  else n.add(o.id);
                  setCollapsed(n);
                }}
                aria-label="Expand"
              >
                <Icon name={collapsed.has(o.id) ? 'chevron' : 'chevdown'} size={11} />
              </button>
              <Icon name={KIND_ICON[o.kind]} size={13} className={cx(o.kind === 'camera' ? 'text-cyan' : o.kind === 'light' ? 'text-amber-300' : 'text-ink-300')} />
              {renaming === o.id ? (
                <input
                  autoFocus
                  defaultValue={o.name}
                  className="h-5 min-w-0 flex-1 rounded bg-ink-900 px-1 text-[12px] outline-none ring-1 ring-accent"
                  onBlur={(e) => {
                    st().updateObject(o.id, (x) => void (x.name = e.target.value || x.name));
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setRenaming(null);
                    e.stopPropagation();
                  }}
                />
              ) : (
                <span className="min-w-0 flex-1 truncate">
                  {o.name}
                  {isActiveCam && <span className="ml-1 text-[10px] text-cyan">● active</span>}
                </span>
              )}
              {o.kind === 'camera' && (
                <button type="button" title="Look through" className="hidden h-5 w-5 place-items-center text-ink-400 hover:text-cyan group-hover:grid" onClick={(e) => (e.stopPropagation(), lookThrough(o.id))}>
                  <Icon name="eye" size={12} />
                </button>
              )}
              <button type="button" title={o.locked ? 'Unlock' : 'Lock'} className={cx('h-5 w-5 place-items-center hover:text-ink-100', o.locked ? 'grid text-amber-300' : 'hidden text-ink-400 group-hover:grid')} onClick={(e) => (e.stopPropagation(), st().updateObject(o.id, (x) => void (x.locked = !x.locked)))}>
                <Icon name={o.locked ? 'lock' : 'unlock'} size={12} />
              </button>
              <button type="button" title={o.visible ? 'Hide' : 'Show'} className="ib grid h-5 w-5 place-items-center text-ink-400 hover:text-ink-100" onClick={(e) => (e.stopPropagation(), st().updateObject(o.id, (x) => void (x.visible = !x.visible)))}>
                <Icon name={o.visible ? 'eye' : 'eyeoff'} size={12} />
              </button>
            </div>
          );
        })}
        <div className="px-3 pt-3 text-[10px] leading-4 text-ink-400">Drag onto an item to parent it (Alt-drop to reorder), drop on empty space to unparent. Double-click to rename.</div>
      </div>
    </div>
  );
}
