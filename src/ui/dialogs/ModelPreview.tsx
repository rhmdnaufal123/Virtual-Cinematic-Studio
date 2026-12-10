import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { engine } from '@/app/engineRef';
import { useEditor } from '@/app/store';
import { placeAsset } from '@/assets/Importer';
import type { ModelPreviewInfo } from '@/engine/AssetPreview';
import { makeObject } from '@/project/defaults';
import { Storage, blobUrl } from '@/project/Storage';
import type { AssetMeta } from '@/project/types';
import { Button, Modal } from '../components/ui';
import { LicenseInfo } from '../inspector/Inspector';

/**
 * 3D model previewer shown before a model enters the scene (and from the asset library):
 * orbitable preview, dimensions, polygon / mesh / material / texture counts, animation list,
 * file size and bounding box, with Import, Import and Place, Replace Selected and Cancel.
 */
export interface PreviewItem {
  assetId: string;
  /** Unit conversion suggested by the importer (OBJ cm, STL mm). */
  scale?: number;
  /** Just imported: Cancel removes it again. From the library: only Close. */
  fresh: boolean;
}

export const usePreviewQueue = create<{ items: PreviewItem[]; push: (items: PreviewItem[]) => void; next: () => void; clear: () => void }>((set) => ({
  items: [],
  push: (items) => set((s) => ({ items: [...s.items, ...items.filter((i) => !s.items.some((x) => x.assetId === i.assetId))] })),
  next: () => set((s) => ({ items: s.items.slice(1) })),
  clear: () => set({ items: [] })
}));

const fmtM = (v: number) => (v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3));

/** Swap the selected objects for this model, keeping transform, parent and name order. */
export function replaceSelectedWith(meta: AssetMeta, scale = 1) {
  const s = useEditor.getState();
  const scene = s.scene();
  const ids = s.selection.filter((id) => scene.objects[id]);
  if (!ids.length) return 0;
  s.updateAsset(meta.id, (a) => void (a.lastUsedAt = Date.now()));
  const created: string[] = [];
  for (const id of ids) {
    const old = scene.objects[id];
    if (old.kind === 'model') {
      s.updateObject(id, (o) => {
        if (o.kind !== 'model') return;
        o.data.assetId = meta.id;
        o.data.material = null;
        o.data.clip = meta.stats?.animations?.[0] ?? null;
        o.name = meta.name;
      });
      created.push(id);
      continue;
    }
    const t = old.transform;
    const obj = makeObject('model', { assetId: meta.id, material: null, clip: meta.stats?.animations?.[0] ?? null, physics: 'none' }, { name: meta.name, parentId: old.parentId, transform: { position: [...t.position], rotation: [...t.rotation], scale: [t.scale[0] * scale, t.scale[1] * scale, t.scale[2] * scale] } });
    s.addObject(obj, { select: false });
    created.push(obj.id);
    s.removeObjects([id]);
  }
  s.select(created);
  return created.length;
}

export function ModelPreviewDialog() {
  const items = usePreviewQueue((s) => s.items);
  const item = items[0];
  const meta = useEditor((s) => (item ? s.project.assets.find((a) => a.id === item.assetId) : undefined));
  const selection = useEditor((s) => s.selection);
  const [info, setInfo] = useState<ModelPreviewInfo | null>(null);
  const [img, setImg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const view = useRef({ yaw: 35, pitch: 20, busy: false, pending: false });
  const drag = useRef<{ x: number; y: number } | null>(null);

  const draw = async () => {
    const e = engine();
    const v = view.current;
    if (!e) return;
    if (v.busy) {
      v.pending = true;
      return;
    }
    v.busy = true;
    try {
      setImg(await e.preview.render(v.yaw, v.pitch, 320));
    } catch (x) {
      setErr((x as Error).message);
    } finally {
      v.busy = false;
      if (v.pending) {
        v.pending = false;
        void draw();
      }
    }
  };

  useEffect(() => {
    if (!item || !meta) return;
    let cancelled = false;
    setInfo(null);
    setImg(null);
    setErr(null);
    view.current.yaw = 35;
    view.current.pitch = 20;
    void (async () => {
      const e = engine();
      const url = await blobUrl(meta.id);
      if (!e || !url) {
        setErr('The model file is not in this project’s storage.');
        return;
      }
      try {
        const i = await e.preview.open(url, meta.fileName);
        if (cancelled) return;
        setInfo(i);
        await draw();
        // library thumbnail + exact statistics, once
        const thumb = meta.thumbnail ? null : await e.preview.thumbnail();
        if (cancelled) return;
        useEditor.getState().updateAsset(meta.id, (a) => {
          if (thumb) a.thumbnail = thumb;
          a.stats = { ...(a.stats ?? {}), triangles: i.triangles, meshes: i.meshes, materials: i.materials, textures: i.textures, animations: i.animations, bounds: i.size };
        });
      } catch (x) {
        if (!cancelled) setErr(`Could not preview the model: ${(x as Error).message}`);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [item?.assetId, meta?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => engine()?.preview.close(), []);

  if (!item) return null;
  if (!meta) {
    // asset was removed meanwhile
    queueMicrotask(() => usePreviewQueue.getState().next());
    return null;
  }

  const done = () => {
    usePreviewQueue.getState().next();
    if (usePreviewQueue.getState().items.length === 0) engine()?.preview.close();
  };
  const cancel = () => {
    if (item.fresh) {
      useEditor.getState().removeAsset(meta.id);
      void Storage.deleteBlob(meta.id);
      useEditor.getState().toast(`${meta.name} not imported`, 'info');
    }
    done();
  };
  const place = () => {
    placeAsset(meta, null, item.scale ?? 1);
    useEditor.getState().toast(`${meta.name} placed`, 'success');
    done();
  };
  const replace = () => {
    const n = replaceSelectedWith(meta, item.scale ?? 1);
    useEditor.getState().toast(`Replaced ${n} object(s) with ${meta.name}`, 'success');
    done();
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const v = view.current;
    v.yaw -= (e.clientX - drag.current.x) * 0.6;
    v.pitch = Math.max(-80, Math.min(80, v.pitch + (e.clientY - drag.current.y) * 0.4));
    drag.current = { x: e.clientX, y: e.clientY };
    void draw();
  };

  const rows: Array<[string, string]> = info
    ? [
        ['Dimensions', `${fmtM(info.size[0] * (item.scale ?? 1))} × ${fmtM(info.size[1] * (item.scale ?? 1))} × ${fmtM(info.size[2] * (item.scale ?? 1))} m (W × H × D)${item.scale && item.scale !== 1 ? ` · unit scale ×${item.scale}` : ''}`],
        ['Polygons', `${info.triangles.toLocaleString()} triangles`],
        ['Meshes', String(info.meshes)],
        ['Materials', String(info.materials)],
        ['Textures', info.textures ? `${info.textures} (largest ${info.maxTextureSize} px)` : 'none'],
        ['Animations', info.animations.length ? info.animations.join(', ') : 'none'],
        ['File size', meta.size >= 1048576 ? `${(meta.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(meta.size / 1024))} KB`],
        ['Bounding box', `min (${info.min.map(fmtM).join(', ')}) · size (${info.size.map(fmtM).join(', ')})`],
        ['File', meta.fileName]
      ]
    : [];

  return (
    <Modal
      title={`Model preview — ${meta.name}${items.length > 1 ? ` (1 of ${items.length})` : ''}`}
      onClose={done}
      wide
      footer={
        <>
          <Button variant="ghost" onClick={cancel}>
            {item.fresh ? 'Cancel' : 'Close'}
          </Button>
          {item.fresh && <Button onClick={done}>Import</Button>}
          <Button onClick={replace} disabled={!selection.length || !info} title={selection.length ? `Replace the ${selection.length} selected object(s), keeping their transforms` : 'Select objects in the scene first'}>
            Replace selected
          </Button>
          <Button variant="primary" onClick={place} disabled={!info}>
            {item.fresh ? 'Import and place' : 'Place in scene'}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 md:grid-cols-[320px_1fr]" data-testid="model-preview">
        <div
          className="relative aspect-square w-full max-w-[320px] cursor-grab touch-none select-none overflow-hidden rounded-lg bg-ink-900"
          onPointerDown={(e) => {
            drag.current = { x: e.clientX, y: e.clientY };
            (e.target as HTMLElement).setPointerCapture(e.pointerId);
          }}
          onPointerMove={onMove}
          onPointerUp={() => (drag.current = null)}
          onPointerCancel={() => (drag.current = null)}
          title="Drag to orbit"
        >
          {img ? <img src={img} alt={`Preview of ${meta.name}`} draggable={false} className="h-full w-full" /> : <div className="grid h-full place-items-center text-[11px] text-ink-400">{err ? '—' : 'Loading preview…'}</div>}
          {img && <div className="absolute bottom-1 left-1 rounded bg-black/50 px-1.5 text-[10px] text-white/80">drag to orbit</div>}
        </div>
        <div className="space-y-2 text-[12px]">
          {err && <div className="rounded bg-red-500/10 p-2 text-[11px] text-red-200">{err}</div>}
          <table className="w-full">
            <tbody>
              {rows.map(([k, v]) => (
                <tr key={k} className="border-b border-ink-800 align-top">
                  <td className="w-28 py-1 pr-2 text-ink-400">{k}</td>
                  <td className="py-1 text-ink-100">{v}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <LicenseInfo license={meta.license} />
        </div>
      </div>
    </Modal>
  );
}
