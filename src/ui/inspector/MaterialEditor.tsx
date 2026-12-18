import { useMemo } from 'react';
import type { MaterialOverride } from '@/project/types';
import { useEditor } from '@/app/store';
import { defaultMaterial } from '@/project/defaults';
import { MATERIAL_PRESETS, presetMaterial } from '@/rendering/MaterialPresets';
import { Button, ColorField, Row, Section, Select, Slider } from '../components/ui';

const MAPS: Array<[keyof MaterialOverride['maps'], string]> = [
  ['baseColor', 'Base colour'],
  ['normal', 'Normal'],
  ['roughness', 'Roughness'],
  ['metalness', 'Metalness'],
  ['ao', 'Ambient occlusion'],
  ['emissive', 'Emissive'],
  ['opacity', 'Opacity'],
  ['height', 'Height (parallax)']
];

/** PBR material editor for props and imported models. `null` = keep the original material. */
export function MaterialEditor({ value, onChange, fallbackColor }: { value: MaterialOverride | null; onChange: (m: MaterialOverride | null, key?: string) => void; fallbackColor: string }) {
  const allAssets = useEditor((s) => s.project.assets);
  const textures = useMemo(() => allAssets.filter((a) => a.type === 'texture'), [allAssets]);
  if (!value) {
    return (
      <Section title="Material">
        <p className="text-[11px] text-ink-400">Using the object's original material.</p>
        <div className="flex gap-1">
          <Button size="sm" onClick={() => onChange(defaultMaterial(fallbackColor))}>
            Override material
          </Button>
          <Select value="" onChange={(id) => id && onChange(presetMaterial(id))} options={[{ value: '', label: 'Apply preset…' }, ...MATERIAL_PRESETS.map((p) => ({ value: p.id, label: p.name }))]} />
        </div>
      </Section>
    );
  }
  const set = <K extends keyof MaterialOverride>(k: K, v: MaterialOverride[K]) => onChange({ ...value, [k]: v, presetId: null }, `mat-${String(k)}`);
  return (
    <Section title="Material" actions={<Button size="sm" variant="ghost" onClick={() => onChange(null)}>Reset</Button>}>
      <Row label="Preset">
        <Select value={value.presetId ?? ''} onChange={(id) => id && onChange(presetMaterial(id))} options={[{ value: '', label: 'Custom' }, ...MATERIAL_PRESETS.map((p) => ({ value: p.id, label: p.name }))]} />
      </Row>
      <Row label="Base colour">
        <ColorField value={value.baseColor} onChange={(v) => set('baseColor', v)} />
      </Row>
      <Row label="Metalness">
        <Slider value={value.metalness} min={0} max={1} onChange={(v) => set('metalness', v)} />
      </Row>
      <Row label="Roughness">
        <Slider value={value.roughness} min={0} max={1} onChange={(v) => set('roughness', v)} />
      </Row>
      <Row label="Clearcoat">
        <Slider value={value.clearcoat} min={0} max={1} onChange={(v) => set('clearcoat', v)} />
      </Row>
      <Row label="Coat roughness">
        <Slider value={value.clearcoatRoughness} min={0} max={1} onChange={(v) => set('clearcoatRoughness', v)} />
      </Row>
      <Row label="Emissive">
        <ColorField value={value.emissive} onChange={(v) => set('emissive', v)} />
      </Row>
      <Row label="Emissive power">
        <Slider value={value.emissiveIntensity} min={0} max={20} step={0.1} onChange={(v) => set('emissiveIntensity', v)} />
      </Row>
      <Row label="Opacity">
        <Slider value={value.opacity} min={0} max={1} onChange={(v) => set('opacity', v)} />
      </Row>
      <Row label="Alpha cutoff">
        <Slider value={value.alphaCutoff} min={0} max={1} onChange={(v) => set('alphaCutoff', v)} />
      </Row>
      <Row label="IOR / refraction" hint="Refraction uses the engine's screen-space transmission; thickness is approximate.">
        <div className="grid grid-cols-2 gap-1">
          <Slider value={value.ior} min={1} max={2.5} onChange={(v) => set('ior', v)} />
          <Slider value={value.transmission} min={0} max={1} onChange={(v) => set('transmission', v)} />
        </div>
      </Row>
      <div className="pt-1 text-[11px] font-medium text-ink-300">Texture maps</div>
      {MAPS.map(([k, label]) => (
        <Row key={k} label={label}>
          <Select
            value={value.maps[k] ?? ''}
            onChange={(id) => onChange({ ...value, maps: { ...value.maps, [k]: id || undefined } }, `mat-map-${k}`)}
            options={[{ value: '', label: textures.length ? 'None' : 'None (import textures)' }, ...textures.map((t) => ({ value: t.id, label: t.name }))]}
          />
        </Row>
      ))}
      <Row label="Tiling">
        <div className="grid grid-cols-2 gap-1">
          <Slider value={value.tiling[0]} min={0.1} max={20} step={0.1} onChange={(v) => set('tiling', [v, value.tiling[1]])} />
          <Slider value={value.tiling[1]} min={0.1} max={20} step={0.1} onChange={(v) => set('tiling', [value.tiling[0], v])} />
        </div>
      </Row>
      <Row label="Offset">
        <div className="grid grid-cols-2 gap-1">
          <Slider value={value.offset[0]} min={-1} max={1} onChange={(v) => set('offset', [v, value.offset[1]])} />
          <Slider value={value.offset[1]} min={-1} max={1} onChange={(v) => set('offset', [value.offset[0], v])} />
        </div>
      </Row>
      <Row label="UV rotation">
        <Slider value={value.rotation} min={0} max={360} step={1} unit="°" onChange={(v) => set('rotation', v)} />
      </Row>
      <Row label="Normal strength">
        <Slider value={value.normalStrength} min={0} max={2} onChange={(v) => set('normalStrength', v)} />
      </Row>
      <Row label="Height scale">
        <Slider value={value.heightScale} min={0} max={0.2} step={0.005} precision={3} onChange={(v) => set('heightScale', v)} />
      </Row>
    </Section>
  );
}
