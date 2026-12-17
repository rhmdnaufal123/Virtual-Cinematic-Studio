import { useRef, useState, type ReactNode } from 'react';
import { useEditor, useScene, useSelectedObject } from '@/app/store';
import { CHARACTER_CATEGORY_LABELS, CHARACTER_PRESETS, ANIMATION_CLIPS } from '@/characters/CharacterLibrary';
import { PROPS, PROP_CATEGORY_LABELS } from '@/engine/PropLibrary';
import { ENVIRONMENTS, getEnvironment } from '@/environments/EnvironmentLibrary';
import { FIXTURES, FIXTURE_CATEGORIES, type Fixture, type FixtureCategory } from '@/lighting/Fixtures';
import { StageConsolePanel } from './StageConsolePanel';
import { fxInfo } from '@/lighting/LedFx';
import { LIGHTING_TEMPLATES } from '@/lighting/LightingTemplates';
import { LOOK_PRESETS, applyLook } from '@/rendering/Looks';
import { MATERIAL_PRESETS, presetMaterial } from '@/rendering/MaterialPresets';
import { CAMERA_MOVES, generateMove, type MoveId } from '@/animation/CameraMoves';
import { addCharacter, addLight, addProp, applyLightingTemplate } from '@/app/actions';
import { deletePrefab, placePrefab, renamePrefab, saveSelectionAsPrefab } from '@/app/prefabs';
import { Icon } from '../components/Icon';
import { PreviewPopover, SpecList, Thumb } from '../components/Thumb';
import type { ThumbKind } from '@/engine/Thumbnails';
import { Badge, Button, Chips, cx, Empty, NumberField, Row, SearchField, Section, Select } from '../components/ui';
import { EnvironmentEditor } from '../inspector/EnvironmentEditor';
import { kelvinToRgb } from '@/camera/Optics';
import type { Prefab } from '@/project/types';

function Card({ title, subtitle, swatch, onAdd, drag, children, thumb, preview }: { title: string; subtitle?: string; swatch?: string[] | string; onAdd: () => void; drag?: object; children?: ReactNode; thumb?: { kind: ThumbKind; id: string }; preview?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const timer = useRef(0);
  const swatchEl = swatch ? (
    typeof swatch === 'string' ? (
      <div className="h-full w-full" style={{ background: swatch }} />
    ) : (
      <div className="flex h-full w-full">
        {swatch.map((c, i) => (
          <div key={i} className="flex-1" style={{ background: c }} />
        ))}
      </div>
    )
  ) : null;
  return (
    <div
      ref={ref}
      className="group relative"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse' || !thumb) return;
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOpen(true), 450);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType !== 'mouse') return;
        window.clearTimeout(timer.current);
        setOpen(false);
      }}
    >
      <button
        type="button"
        draggable={!!drag}
        onDragStart={(e) => {
          if (!drag) return;
          setOpen(false);
          e.dataTransfer.setData('application/x-vcs-item', JSON.stringify(drag));
          e.dataTransfer.effectAllowed = 'copy';
        }}
        onClick={onAdd}
        title={`Add ${title} (or drag into the viewport)`}
        className="flex w-full flex-col overflow-hidden rounded-lg border border-ink-700 bg-ink-800 text-left transition hover:border-accent/60 hover:bg-ink-750"
      >
        {thumb ? <Thumb kind={thumb.kind} id={thumb.id} className="aspect-[4/3] w-full" fallback={swatchEl} /> : swatch && <div className="h-10 w-full">{swatchEl}</div>}
        <div className="flex items-start gap-1 p-2">
          <div className="min-w-0 flex-1">
            <div className="truncate text-[12px] font-medium text-ink-100">{title}</div>
            {subtitle && <div className="truncate text-[10px] text-ink-400">{subtitle}</div>}
            {children}
          </div>
          <Icon name="plus" size={14} className="mt-0.5 text-ink-400 group-hover:text-accent" />
        </div>
      </button>
      {thumb && (
        <button
          type="button"
          aria-label={`Preview ${title}`}
          title="Preview and details"
          onClick={() => setOpen((v) => !v)}
          className="touch-target absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full bg-ink-950/70 text-[12px] font-semibold text-ink-100 backdrop-blur hover:bg-accent hover:text-ink-950"
        >
          i
        </button>
      )}
      {thumb && (
        <PreviewPopover anchor={ref.current} open={open} onClose={() => setOpen(false)} kind={thumb.kind} id={thumb.id} title={title}>
          {preview}
        </PreviewPopover>
      )}
    </div>
  );
}

/** Supply of a generic fixture class (what a real unit of that class typically runs on). */
function fixtureSupply(f: Fixture): string | null {
  if (f.manufacturer) return null;
  if (f.lightType === 'directional') return null;
  if (f.id === 'rgb-backlight' || f.id === 'rgb-gaming') return '5 V USB (typical)';
  if (f.model === 'strip' || f.model === 'neon-sign' || f.model === 'floor-bar' || f.model === 'hex-panel') return '12–24 V DC adapter (typical)';
  if (f.model === 'bulb') return 'Mains, E27 socket';
  if (f.category === 'decor' || f.model === 'accent') return 'Mains (typical)';
  return 'Mains AC (typical)';
}

function fixtureSize(f: Fixture): string {
  const l = f.led;
  if (!l) return f.model === 'sun' ? '—' : `${Math.round(f.sizeM * 100)} cm emitter`;
  if (l.shape === 'circle') return `Ø ${Math.round(l.length * 100)} cm`;
  if (l.shape === 'line') return `${l.length} m × ${Math.round(l.width * 1000)} mm`;
  return `${l.length} × ${l.height} m`;
}

/** Info card for a light fixture: the lighting library's hover / tap preview. */
function FixtureInfo({ f }: { f: Fixture }) {
  const supply = fixtureSupply(f);
  return (
    <>
      <SpecList
        rows={[
          ['Type', `${f.lightType === 'point' ? 'Point / omni' : f.lightType === 'directional' ? 'Directional' : 'Spot'} · ${FIXTURE_CATEGORIES.find((c) => c.id === f.category)!.label}`],
          ['Output', f.lightType === 'directional' ? `${f.classOutputCd.toLocaleString()} lx (class default)` : `${f.classOutputCd.toLocaleString()} cd (class default)`],
          f.lightType !== 'directional' && ['Beam', f.lightType === 'point' ? '360° (omni)' : `${Math.min(170, f.beamAngle)}° (hot spot ${f.innerAngle}°)`],
          ['CCT', f.kelvinRange ? (f.kelvinRange[0] === f.kelvinRange[1] ? `${f.kelvinRange[0]} K` : `${f.kelvinRange[0]}–${f.kelvinRange[1]} K`) : f.rgb ? 'colour only' : `${f.defaultKelvin} K`],
          ['Colour', f.rgb ? (f.led && f.led.pixels > 1 ? `RGB / HSI, addressable (${f.led.pixels} px)` : 'RGB / HSI') : 'White only'],
          f.fx && f.fx.mode !== 'static' && ['Effect', `${fxInfo(f.fx.mode).label} (changeable)`],
          ['Dimensions', fixtureSize(f)],
          f.led && ['Real lights', `${f.led.lights} along the ${f.led.shape === 'line' ? 'strip' : 'shape'}`],
          f.head && ['Movement', f.head.pan ? `Pan ±${f.head.pan}° · tilt ±${f.head.tilt}° · programs, follow` : `Tilt ±${f.head.tilt}° · programs`],
          ['Power draw', f.watts !== null ? `~${f.watts} W (typical class)` : 'see product page'],
          supply && ['Supply', supply]
        ]}
      />
      {f.productUrl && (
        <a className="block text-[11px] text-cyan hover:underline" href={f.productUrl} target="_blank" rel="noreferrer noopener">
          {f.manufacturer} product page
        </a>
      )}
    </>
  );
}

export function CharactersPanel() {
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const list = CHARACTER_PRESETS.filter((c) => (cat === 'all' || c.category === cat) && (!q || c.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="space-y-2 p-2">
      <SearchField value={q} onChange={setQ} placeholder="Search characters…" />
      <Chips value={cat} onChange={setCat} items={[{ value: 'all', label: 'All' }, ...Object.entries(CHARACTER_CATEGORY_LABELS).map(([value, label]) => ({ value, label }))]} />
      <div className="grid grid-cols-2 gap-2">
        {list.map((c) => (
          <Card
            key={c.id}
            title={c.name}
            subtitle={`${CHARACTER_CATEGORY_LABELS[c.category]} · ${c.heightM.toFixed(2)} m`}
            swatch={[c.skinTone, c.colors.top, c.colors.bottom, c.colors.hair]}
            thumb={{ kind: 'character', id: c.id }}
            preview={<SpecList rows={[['Category', CHARACTER_CATEGORY_LABELS[c.category]], ['Height', `${c.heightM.toFixed(2)} m`], ['Rig', 'Articulated mannequin, procedural clips']]} />}
            onAdd={() => addCharacter(c.id)}
            drag={{ type: 'character', id: c.id }}
          />
        ))}
      </div>
      {!list.length && <Empty>No characters match.</Empty>}
      <p className="text-[10px] leading-4 text-ink-400">Characters are built-in articulated mannequins with procedural animation clips (idle, walk, run, sit, talk, fight, dance…). Import rigged GLB characters from the Assets panel for production models.</p>
    </div>
  );
}

export function PropsPanel() {
  const [cat, setCat] = useState('all');
  const [q, setQ] = useState('');
  const list = PROPS.filter((p) => (cat === 'all' || p.category === cat) && (!q || p.name.toLowerCase().includes(q.toLowerCase())));
  return (
    <div className="space-y-2 p-2">
      <PrefabList q={q} />
      <SearchField value={q} onChange={setQ} placeholder="Search props…" />
      <Chips value={cat} onChange={setCat} items={[{ value: 'all', label: 'All' }, ...Object.entries(PROP_CATEGORY_LABELS).map(([value, label]) => ({ value, label }))]} />
      <div className="grid grid-cols-2 gap-2">
        {list.map((p) => (
          <Card
            key={p.id}
            title={p.name}
            subtitle={`${p.size.map((v) => v.toFixed(1)).join(' × ')} m`}
            swatch={[p.color]}
            thumb={{ kind: 'prop', id: p.id }}
            preview={<SpecList rows={[['Category', PROP_CATEGORY_LABELS[p.category] ?? p.category], ['Size (W × H × D)', `${p.size.map((v) => v.toFixed(2)).join(' × ')} m`]]} />}
            onAdd={() => addProp(p.id)}
            drag={{ type: 'prop', id: p.id }}
          />
        ))}
      </div>
      {!list.length && <Empty>No props match.</Empty>}
    </div>
  );
}

export function EnvironmentsPanel() {
  const scene = useScene();
  const [cat, setCat] = useState<'interior' | 'exterior' | 'special'>('interior');
  const setPreset = (id: string) => {
    const p = getEnvironment(id);
    useEditor.getState().mutateScene((s) => {
      const e = s.environment;
      e.presetId = id;
      e.params = { __clear: e.params.__clear ?? 0 };
      e.sky.mode = p.sky.mode ?? 'dynamic';
      if (p.sky.color) e.sky.color = p.sky.color;
      e.sky.elevation = p.sky.elevation;
      e.sky.azimuth = p.sky.azimuth;
      e.sky.clouds = p.sky.clouds;
      e.sky.cloudCoverage = p.sky.coverage;
      e.sky.useTimeOfDay = false;
      e.weather.fogDensity = p.sky.fog ?? 0;
    });
  };
  return (
    <div className="flex flex-col">
      <div className="space-y-2 p-2">
        <Chips value={cat} onChange={setCat} items={[{ value: 'interior', label: 'Interiors' }, { value: 'exterior', label: 'Exteriors' }, { value: 'special', label: 'Special' }]} />
        <div className="space-y-1">
          {ENVIRONMENTS.filter((e) => e.category === cat).map((e) => (
            <button key={e.id} type="button" onClick={() => setPreset(e.id)} className={cx('flex w-full flex-col rounded-md border px-2 py-1.5 text-left', scene.environment.presetId === e.id ? 'border-accent/70 bg-accent/10' : 'border-ink-700 bg-ink-800 hover:bg-ink-750')}>
              <span className="text-[12px] font-medium">{e.name}</span>
              <span className="text-[10px] text-ink-400">{e.description}</span>
            </button>
          ))}
        </div>
      </div>
      <EnvironmentEditor />
    </div>
  );
}

/** Swatch for a fixture card: its colour, Kelvin tint or effect palette. */
function fixtureSwatch(f: Fixture): string {
  if (f.fx && (f.fx.mode === 'rainbow')) return 'linear-gradient(90deg,#f00,#ff0,#0f0,#0ff,#00f,#f0f)';
  if (f.fx && fxInfo(f.fx.mode).colour) return `linear-gradient(90deg,${f.fx.palette.join(',')})`;
  if (f.color) return f.color;
  const [r, g, b] = kelvinToRgb(f.defaultKelvin);
  return `rgb(${r * 255},${g * 255},${b * 255})`;
}

function fixtureSubtitle(f: Fixture): string {
  const parts: string[] = [f.lightType];
  if (f.led) parts.push(f.led.shape === 'circle' ? `Ø ${f.led.length} m` : f.led.shape === 'line' ? `${f.led.length} m` : `${f.led.length}×${f.led.height} m`);
  parts.push(f.kelvinRange ? (f.kelvinRange[0] === f.kelvinRange[1] ? `${f.kelvinRange[0]}K` : `${f.kelvinRange[0]}–${f.kelvinRange[1]}K`) : f.rgb ? 'colour' : `${f.defaultKelvin}K`);
  if (f.rgb) parts.push(f.led && f.led.pixels > 1 ? 'RGBIC' : 'RGB');
  if (f.fx && f.fx.mode !== 'static') parts.push(fxInfo(f.fx.mode).label.toLowerCase());
  return parts.join(' · ');
}

export function LightingPanel() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<'all' | 'led' | FixtureCategory>('all');
  const inCat = (f: Fixture) => cat === 'all' || (cat === 'led' ? f.category !== 'studio' && f.category !== 'stage' : f.category === cat);
  const list = FIXTURES.filter((f) => inCat(f) && (!q || f.name.toLowerCase().includes(q.toLowerCase())));
  const groups = FIXTURE_CATEGORIES.map((c) => ({ ...c, items: list.filter((f) => f.category === c.id) })).filter((g) => g.items.length);
  return (
    <div>
      <Section title="Lighting setups">
        <p className="text-[10px] leading-4 text-ink-400">Placed around the selected subject (or first character) relative to the active camera. Lights are grouped so they can be moved together.</p>
        <div className="grid grid-cols-2 gap-1.5">
          {LIGHTING_TEMPLATES.map((t) => (
            <button key={t.id} type="button" title={t.description} onClick={() => applyLightingTemplate(t)} className="rounded-md border border-ink-700 bg-ink-800 px-2 py-1.5 text-left hover:border-accent/60">
              <div className="text-[12px] font-medium">{t.name}</div>
              <div className="line-clamp-2 text-[10px] text-ink-400">{t.description}</div>
            </button>
          ))}
        </div>
      </Section>
      <StageConsolePanel />
      <Section title="Fixtures">
        <SearchField value={q} onChange={setQ} placeholder="Search fixtures…" />
        <Chips
          value={cat === 'all' || cat === 'studio' || cat === 'stage' ? cat : 'led'}
          onChange={setCat}
          items={[
            { value: 'all', label: 'All' },
            { value: 'studio', label: 'Film & studio' },
            { value: 'led', label: 'LED & RGB Lighting' },
            { value: 'stage', label: 'Stage' }
          ]}
        />
        {cat !== 'all' && cat !== 'studio' && cat !== 'stage' && (
          <Chips
            value={cat}
            onChange={setCat}
            items={[
              { value: 'led', label: 'All LED' },
              { value: 'led-strip', label: 'Strips' },
              { value: 'rgb', label: 'RGB' },
              { value: 'decor', label: 'Decorative' }
            ]}
          />
        )}
        {groups.map((g) => (
          <div key={g.id} className="space-y-1.5">
            <div className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-ink-400">{g.id === 'studio' || g.id === 'stage' ? g.label : `LED & RGB · ${g.label}`}</div>
            <div className="grid grid-cols-2 gap-2">
              {g.items.map((f) => (
                <Card key={f.id} title={f.name} subtitle={fixtureSubtitle(f)} swatch={fixtureSwatch(f)} thumb={{ kind: 'light', id: f.id }} preview={<FixtureInfo f={f} />} onAdd={() => addLight(f.id)} drag={{ type: 'light', id: f.id }}>
                  <div className="mt-1 flex items-center gap-1">
                    <span className="h-2 w-6 shrink-0 rounded" style={{ background: fixtureSwatch(f) }} />
                    {f.manufacturer ? <Badge tone="info">{f.manufacturer}</Badge> : <Badge>Generic</Badge>}
                  </div>
                </Card>
              ))}
            </div>
          </div>
        ))}
        {!list.length && <div className="text-[11px] text-ink-400">No fixture matches.</div>}
        <p className="text-[10px] leading-4 text-ink-400">Output and power are generic class values for previsualization, not manufacturer photometric data — check the linked product pages for official specifications.</p>
      </Section>
    </div>
  );
}

export function EffectsPanel() {
  const scene = useScene();
  const camId = scene.activeCameraId;
  const cam = camId ? scene.objects[camId] : null;
  if (!cam || cam.kind !== 'camera') return <Empty>Add a camera to apply looks. Looks are stored per camera.</Empty>;
  return (
    <div className="space-y-1.5 p-2">
      <div className="text-[11px] text-ink-300">
        Look for <span className="text-cyan">{cam.name}</span> (active camera)
      </div>
      {LOOK_PRESETS.map((l) => (
        <button
          key={l.id}
          type="button"
          onClick={() => useEditor.getState().updateObject(cam.id, (o) => void (o.kind === 'camera' && (o.data.post = applyLook(o.data.post, l.id))))}
          className={cx('w-full rounded-md border px-2 py-1.5 text-left', cam.data.post.lookId === l.id ? 'border-accent/70 bg-accent/10' : 'border-ink-700 bg-ink-800 hover:bg-ink-750')}
        >
          <div className="text-[12px] font-medium">{l.name}</div>
          <div className="text-[10px] text-ink-400">{l.description}</div>
        </button>
      ))}
      <p className="pt-1 text-[10px] leading-4 text-ink-400">Looks are creative grades built only from parameters the renderer implements (tone curve, grading, bloom, vignette, grain, colour enhance). They are not emulations of specific film stocks. Fine-tune in the camera inspector → Post.</p>
    </div>
  );
}

export function MaterialsPanel() {
  const sel = useSelectedObject();
  const ok = sel && (sel.kind === 'prop' || sel.kind === 'model');
  return (
    <div className="space-y-2 p-2">
      {!ok && <div className="rounded-md bg-ink-800 p-2 text-[11px] text-ink-300">Select a prop or imported model, then click a material to apply it. Edit values in the inspector.</div>}
      <div className="grid grid-cols-2 gap-1.5">
        {MATERIAL_PRESETS.map((m) => (
          <button
            key={m.id}
            type="button"
            disabled={!ok}
            onClick={() => sel && useEditor.getState().updateObject(sel.id, (o) => void ((o.kind === 'prop' || o.kind === 'model') && (o.data.material = presetMaterial(m.id))))}
            className="flex items-center gap-2 rounded-md border border-ink-700 bg-ink-800 p-1.5 text-left hover:border-accent/60 disabled:opacity-50"
          >
            <span
              className="h-7 w-7 shrink-0 rounded-full"
              style={{
                background: `radial-gradient(circle at 35% 30%, #ffffff${m.values.metalness ? 'cc' : '55'} 0%, ${m.values.baseColor} ${30 + (m.values.roughness ?? 0.5) * 30}%, #000 120%)`,
                boxShadow: m.values.emissiveIntensity ? `0 0 10px ${m.values.emissive}` : undefined,
                opacity: m.values.opacity ?? 1
              }}
            />
            <span className="truncate text-[12px]">{m.name}</span>
          </button>
        ))}
      </div>
      {ok && (
        <Button size="sm" variant="ghost" onClick={() => sel && useEditor.getState().updateObject(sel.id, (o) => void ((o.kind === 'prop' || o.kind === 'model') && (o.data.material = null)))}>
          Reset to original material
        </Button>
      )}
    </div>
  );
}

export function AnimationPanel() {
  const scene = useScene();
  const sel = useSelectedObject();
  const frame = useEditor((s) => s.playback.frame);
  const [move, setMove] = useState<MoveId>('dolly-in');
  const def = CAMERA_MOVES.find((m) => m.id === move)!;
  const [amount, setAmount] = useState(def.defaultAmount);
  const [dur, setDur] = useState(4);
  const cam = sel?.kind === 'camera' ? sel : scene.activeCameraId ? scene.objects[scene.activeCameraId] : null;
  const apply = () => {
    if (!cam || cam.kind !== 'camera') return;
    const s = useEditor.getState();
    const fps = scene.timeline.fps;
    const start = Math.round(frame);
    const r = generateMove(move, cam, start, Math.round(dur * fps), amount);
    s.mutateScene((sc) => {
      const put = (property: 'transform' | 'focalLength' | 'focusDistance', keys: typeof r.transform) => {
        if (!keys) return;
        let t = sc.timeline.tracks.find((x) => x.targetId === cam.id && x.property === property);
        if (!t) {
          t = { id: `trk_${Math.random().toString(36).slice(2, 10)}`, targetId: cam.id, property, keys: [], muted: false };
          sc.timeline.tracks.push(t);
        }
        const lo = keys[0].frame;
        const hi = keys[keys.length - 1].frame;
        t.keys = [...t.keys.filter((k) => k.frame < lo || k.frame > hi), ...keys].sort((a, b) => a.frame - b.frame);
      };
      put('transform', r.transform);
      put('focalLength', r.focalLength);
      put('focusDistance', r.focusDistance);
      if (r.shake !== null) {
        const o = sc.objects[cam.id];
        if (o.kind === 'camera') o.data.shake = r.shake;
      }
      const end = start + Math.round(dur * fps);
      if (end > sc.timeline.durationFrames) sc.timeline.durationFrames = end;
    });
    s.toast(`${def.name} keyed on ${cam.name}`, 'success');
  };
  const groups = ['Rotation', 'Translation', 'Combined', 'Lens', 'Rig feel'] as const;
  return (
    <div>
      <Section title="Camera moves">
        {!cam ? (
          <Empty>Add or select a camera.</Empty>
        ) : (
          <>
            <div className="text-[11px] text-ink-300">
              Target: <span className="text-cyan">{cam.name}</span> · starts at frame {Math.round(frame)}
            </div>
            <Row label="Move">
              <Select
                value={move}
                onChange={(v) => {
                  setMove(v);
                  setAmount(CAMERA_MOVES.find((m) => m.id === v)!.defaultAmount);
                }}
                options={groups.flatMap((g) => CAMERA_MOVES.filter((m) => m.group === g).map((m) => ({ value: m.id, label: m.name, group: g })))}
              />
            </Row>
            <div className="text-[10px] text-ink-400">{def.description}</div>
            <Row label={def.amountLabel}>
              <NumberField value={amount} onChange={setAmount} step={0.1} />
            </Row>
            <Row label="Duration">
              <NumberField value={dur} onChange={(v) => setDur(Math.max(0.1, v))} step={0.5} unit="s" />
            </Row>
            <Button variant="primary" className="w-full" onClick={apply}>
              Generate keyframes
            </Button>
          </>
        )}
      </Section>
      <Section title="Character clips">
        {sel?.kind !== 'character' ? (
          <Empty>Select a character to change its animation.</Empty>
        ) : (
          <div className="grid grid-cols-2 gap-1">
            {ANIMATION_CLIPS.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => useEditor.getState().updateObject(sel.id, (o) => void (o.kind === 'character' && ((o.data.clip = c.id), (o.data.rootMotion = c.speed > 0))))}
                className={cx('rounded border px-2 py-1 text-left text-[12px]', sel.data.clip === c.id ? 'border-accent/70 bg-accent/10' : 'border-ink-700 bg-ink-800 hover:bg-ink-750')}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

const NO_PREFABS: Prefab[] = [];
const KIND_ICONS: Record<string, string> = { character: 'user', prop: 'box', light: 'light', camera: 'camera', model: 'box', group: 'group', splat: 'sparkles' };

/** Project prefabs (Edit → Save selection as prefab): click to place, drag into the viewport. */
function PrefabList({ q }: { q: string }) {
  const prefabs = useEditor((s) => s.project.prefabs) ?? NO_PREFABS;
  const sel = useEditor((s) => s.selection.length);
  const list = prefabs.filter((p) => !q || p.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-1.5 rounded-lg border border-ink-700 bg-ink-900/60 p-2" data-testid="prefabs">
      <div className="flex items-center justify-between text-[11px] font-medium">
        Prefabs <span className="text-ink-400">({prefabs.length})</span>
        <Button size="sm" disabled={!sel} onClick={() => { const n = prompt('Prefab name', ''); if (n !== null) saveSelectionAsPrefab(n); }} title="Save the selected objects (with their children) as a reusable prefab">
          Save selection
        </Button>
      </div>
      {list.map((p) => {
        const kinds = [...new Set(p.objects.map((o) => o.kind))];
        return (
          <div
            key={p.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/x-vcs-item', JSON.stringify({ type: 'prefab', id: p.id }));
              e.dataTransfer.effectAllowed = 'copy';
            }}
            className="flex items-center gap-2 rounded-md border border-ink-700 bg-ink-800 p-1.5"
          >
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => placePrefab(p.id)} title={`Place ${p.name} (or drag into the viewport)`}>
              <div className="truncate text-[12px]">{p.name}</div>
              <div className="flex items-center gap-1 text-[10px] text-ink-400">
                {kinds.map((k) => (
                  <Icon key={k} name={KIND_ICONS[k] ?? 'box'} size={11} />
                ))}
                {p.objects.length} object{p.objects.length > 1 ? 's' : ''}
              </div>
            </button>
            <button type="button" className="text-[10px] text-ink-400 hover:text-ink-100" onClick={() => { const n = prompt('Rename prefab', p.name); if (n) renamePrefab(p.id, n); }}>
              Rename
            </button>
            <button type="button" className="text-[10px] text-red-300 hover:text-red-200" onClick={() => confirm(`Delete prefab “${p.name}”? Placed copies stay in the scene.`) && deletePrefab(p.id)}>
              Delete
            </button>
          </div>
        );
      })}
      {!prefabs.length && <div className="text-[10px] leading-4 text-ink-400">Select objects (a set, a dressed desk, a light rig…) and choose Save selection to reuse them in any scene of this project.</div>}
    </div>
  );
}
