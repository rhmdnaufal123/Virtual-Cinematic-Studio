import { useScene } from '@/app/store';
import type { SceneObject } from '@/project/types';
import { Select } from './ui';

/** Select of the scene's objects (optionally of some kinds, without one). */
export function ObjectPicker({ value, onChange, exclude, kinds, placeholder = 'None' }: { value: string | null; onChange: (v: string | null) => void; exclude?: string; kinds?: SceneObject['kind'][]; placeholder?: string }) {
  const scene = useScene();
  const opts = scene.order.map((id) => scene.objects[id]).filter((o) => o && o.id !== exclude && (!kinds || kinds.includes(o.kind)));
  return <Select value={value ?? ''} onChange={(v) => onChange(v || null)} options={[{ value: '', label: placeholder }, ...opts.map((o) => ({ value: o.id, label: `${o.name} (${o.kind})` }))]} />;
}
