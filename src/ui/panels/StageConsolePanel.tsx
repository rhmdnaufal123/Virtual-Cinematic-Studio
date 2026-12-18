import { useState } from 'react';
import { useEditor, useScene } from '@/app/store';
import { applyStageRig, stageConsole } from '@/app/actions';
import type { HeadProgram, LedFxMode } from '@/project/types';
import { HEAD_PROGRAMS } from '@/lighting/MovingHead';
import { STAGE_RIGS } from '@/lighting/StageRigs';
import { consoleTargets, stageGroups, type ConsoleScope } from '@/lighting/StageConsole';
import { Button, Row, Section, Select, Slider, cx } from '../components/ui';
import { ObjectPicker } from '../components/ObjectPicker';

const COLOURS = ['#ffffff', '#ff2d2d', '#ff8a00', '#ffd400', '#00e05a', '#00d4ff', '#2d5bff', '#7c4dff', '#ff2df0', '#ff2d6f'];
const FX: Array<{ id: LedFxMode; label: string }> = [
  { id: 'static', label: 'Static' },
  { id: 'cycle', label: 'Colour chase' },
  { id: 'flash', label: 'Flash' },
  { id: 'breathing', label: 'Breathe' },
  { id: 'pulse', label: 'Pulse' },
  { id: 'strobe', label: 'Strobe' },
  { id: 'rainbow', label: 'Rainbow' }
];

const chip = (on: boolean) => cx('h-7 rounded px-2 text-[11px]', on ? 'bg-accent text-white' : 'bg-ink-800 text-ink-200 hover:bg-ink-700');

/**
 * Stage console: rig presets, haze, and one set of controls for many fixtures at once (all stage
 * fixtures, moving heads only, the selection or a console group). Every control writes the
 * fixtures' own data (one undo step; drags coalesce), so the viewport, playback, renders and the
 * saved project all show the same rig.
 */
export function StageConsolePanel() {
  const scene = useScene();
  const selection = useEditor((s) => s.selection);
  const [scopeKey, setScopeKey] = useState('all');
  const [program, setProgram] = useState<HeadProgram>('circle');
  const [mv, setMv] = useState({ speed: 0.2, size: 40, tiltSize: 20, spread: 1 });
  const [pos, setPos] = useState({ pan: 0, tilt: 45 });
  const [fx, setFx] = useState<{ mode: LedFxMode; speed: number; spread: number }>({ mode: 'static', speed: 1, spread: 1 });
  const [dimmer, setDimmer] = useState(1);
  const [zoom, setZoom] = useState(15);
  const [follow, setFollow] = useState<string | null>(null);
  const [groupName, setGroupName] = useState('');
  const groups = stageGroups(scene);
  const scope: ConsoleScope = scopeKey === 'all' ? { kind: 'all' } : scopeKey === 'heads' ? { kind: 'heads' } : scopeKey === 'selection' ? { kind: 'selection' } : { kind: 'group', name: scopeKey.slice(6) };
  const ids = consoleTargets(scene, scope, selection);
  const heads = ids.filter((id) => (scene.objects[id]?.data as { head?: unknown })?.head).length;
  const haze = scene.environment.stageHaze ?? 0;
  const run = (op: Parameters<typeof stageConsole>[1], key?: string) => stageConsole(scope, op, key ? `${key}-${scopeKey}` : undefined);
  const move = (p: HeadProgram, v = mv, key?: string) => run({ kind: 'program', program: p, ...v }, key);
  return (
    <Section title="Stage console">
      <div className="grid grid-cols-3 gap-1.5">
        {STAGE_RIGS.map((r) => (
          <button key={r.id} type="button" title={r.description} onClick={() => applyStageRig(r.id)} className="rounded-md border border-ink-700 bg-ink-800 px-2 py-1.5 text-left hover:border-accent/60" data-testid={`stage-rig-${r.id}`}>
            <div className="text-[12px] font-medium">{r.name}</div>
          </button>
        ))}
      </div>
      <Row label="Haze" hint="How visible stage beams are in the air (0 = clean air, no beams)">
        <Slider value={haze} min={0} max={1} step={0.01} onChange={(v) => useEditor.getState().mutateScene((sc) => void (sc.environment.stageHaze = v), { key: 'stage-haze' })} />
      </Row>
      <Row label="Control">
        <Select
          value={scopeKey}
          onChange={setScopeKey}
          options={[
            { value: 'all', label: 'All stage fixtures' },
            { value: 'heads', label: 'Moving heads' },
            { value: 'selection', label: 'Selected lights' },
            ...groups.map((g) => ({ value: `group:${g}`, label: `Group · ${g}` }))
          ]}
        />
      </Row>
      <div className="pl-[104px] text-[10px] text-ink-400" data-testid="console-count">
        {ids.length} fixture{ids.length === 1 ? '' : 's'} · {heads} moving head{heads === 1 ? '' : 's'}
      </div>
      {!ids.length && <p className="text-[10px] leading-4 text-ink-400">Add a stage rig above or stage fixtures from the library (Fixtures → Stage), or select lights.</p>}
      {ids.length > 0 && (
        <>
          <div className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Movement</div>
          <div className="flex flex-wrap gap-1">
            {HEAD_PROGRAMS.filter((p) => p.id !== 'follow').map((p) => (
              <button key={p.id} type="button" title={p.help} disabled={!heads} className={cx(chip(program === p.id), 'disabled:opacity-40')} onClick={() => (setProgram(p.id), move(p.id))} data-testid={`console-prog-${p.id}`}>
                {p.label}
              </button>
            ))}
          </div>
          {(['speed', 'size', 'tiltSize', 'spread'] as const).map((k) => (
            <Row key={k} label={k === 'speed' ? 'Speed' : k === 'size' ? 'Pan size' : k === 'tiltSize' ? 'Tilt size' : 'Spread'} hint={k === 'spread' ? 'Phase offset across the fixtures (0 = in unison, 1 = one full wave across the rig)' : undefined}>
              <Slider
                value={mv[k]}
                min={0}
                max={k === 'speed' ? 2 : k === 'size' ? 180 : k === 'tiltSize' ? 90 : 1}
                step={k === 'speed' || k === 'spread' ? 0.01 : 1}
                precision={k === 'speed' || k === 'spread' ? 2 : 0}
                unit={k === 'speed' ? 'Hz' : k === 'spread' ? '' : '°'}
                onChange={(v) => {
                  const next = { ...mv, [k]: v };
                  setMv(next);
                  if (heads) move(program, next, 'console-mv');
                }}
              />
            </Row>
          ))}
          <div className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Position</div>
          {(['pan', 'tilt'] as const).map((k) => (
            <Row key={k} label={k === 'pan' ? 'Pan' : 'Tilt'}>
              <Slider
                value={pos[k]}
                min={k === 'pan' ? -270 : -135}
                max={k === 'pan' ? 270 : 135}
                step={0.5}
                precision={1}
                unit="°"
                onChange={(v) => {
                  const next = { ...pos, [k]: v };
                  setPos(next);
                  if (heads) run({ kind: 'position', ...next }, 'console-pos');
                }}
              />
            </Row>
          ))}
          <Row label="Follow">
            <div className="flex items-center gap-1">
              <div className="min-w-0 flex-1">
                <ObjectPicker value={follow} onChange={setFollow} kinds={['character', 'prop', 'model', 'camera']} placeholder="Choose object" />
              </div>
              <Button size="sm" disabled={!heads || !follow} onClick={() => run({ kind: 'follow', targetId: follow })}>
                Follow
              </Button>
            </div>
          </Row>
          <div className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Colour & effect</div>
          <div className="flex flex-wrap gap-1">
            {COLOURS.map((c) => (
              <button key={c} type="button" aria-label={`Colour ${c}`} title={c === '#ffffff' ? 'White (RGB)' : c} className="h-6 w-6 rounded border border-ink-600" style={{ background: c }} onClick={() => run({ kind: 'colour', color: c })} />
            ))}
            <button type="button" className={chip(false)} title="Fixtures' white (Kelvin)" onClick={() => run({ kind: 'white', kelvin: 6500 })}>
              White K
            </button>
          </div>
          <div className="flex flex-wrap gap-1">
            {FX.map((m) => (
              <button key={m.id} type="button" className={chip(fx.mode === m.id)} onClick={() => (setFx({ ...fx, mode: m.id }), run({ kind: 'fx', mode: m.id, speed: fx.speed, spread: fx.spread }))} data-testid={`console-fx-${m.id}`}>
                {m.label}
              </button>
            ))}
          </div>
          {fx.mode !== 'static' && (
            <>
              <Row label="FX speed">
                <Slider value={fx.speed} min={0.02} max={fx.mode === 'strobe' ? 20 : 6} step={0.01} unit="Hz" onChange={(v) => (setFx({ ...fx, speed: v }), run({ kind: 'fx', mode: fx.mode, speed: v, spread: fx.spread }, 'console-fx'))} />
              </Row>
              <Row label="Chase" hint="Phase offset across the fixtures">
                <Slider value={fx.spread} min={0} max={1} step={0.01} onChange={(v) => (setFx({ ...fx, spread: v }), run({ kind: 'fx', mode: fx.mode, speed: fx.speed, spread: v }, 'console-fx'))} />
              </Row>
              {fx.mode === 'strobe' && fx.speed > 3 && <p className="pl-[104px] text-[10px] leading-4 text-amber-300">Flashing above ~3 Hz can trigger photosensitive seizures; warn viewers of the final film.</p>}
            </>
          )}
          <div className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Intensity & beam</div>
          <Row label="Dimmer">
            <Slider value={dimmer} min={0} max={1} step={0.01} onChange={(v) => (setDimmer(v), run({ kind: 'dimmer', value: v }, 'console-dim'))} />
          </Row>
          <div className="flex gap-1 pl-[104px]">
            <Button size="sm" onClick={() => (setDimmer(0), run({ kind: 'dimmer', value: 0 }))}>
              Blackout
            </Button>
            <Button size="sm" onClick={() => (setDimmer(1), run({ kind: 'dimmer', value: 1 }))}>
              Full
            </Button>
          </div>
          <Row label="Zoom" hint="Beam angle of every spot fixture in the scope">
            <Slider value={zoom} min={2} max={60} step={0.5} precision={1} unit="°" onChange={(v) => (setZoom(v), run({ kind: 'zoom', beam: v }, 'console-zoom'))} />
          </Row>
          <div className="pt-1 text-[10px] font-semibold uppercase tracking-wide text-ink-400">Groups</div>
          <div className="flex items-center gap-1">
            <input value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Group name" className="h-7 min-w-0 flex-1 rounded bg-ink-800 px-2 text-[12px] text-ink-100 outline-none focus:ring-1 focus:ring-accent" />
            <Button size="sm" disabled={!groupName.trim() || !selection.length} title="Put the selected lights in this group" onClick={() => (stageConsole({ kind: 'selection' }, { kind: 'group', name: groupName.trim() }), setScopeKey(`group:${groupName.trim()}`))}>
              Group selection
            </Button>
          </div>
        </>
      )}
      <p className="text-[10px] leading-4 text-ink-400">Beams in haze are drawn as additive light cones (not volumetric: objects do not shadow them). Output values are generic class defaults, not manufacturer photometrics.</p>
    </Section>
  );
}
