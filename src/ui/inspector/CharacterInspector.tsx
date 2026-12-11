import { useEffect, useMemo, useState } from 'react';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import type { CharacterInfo, HumanoidSlot, MaterialGroup } from '@/assets/CharacterAnalysis';
import type { ModelData, ObjectOfKind } from '@/project/types';
import { Badge, Button, ColorField, Row, Section, Select, Slider, Toggle, cx } from '../components/ui';

type ModelObj = ObjectOfKind<'model'>;

const upd = (id: string, recipe: (d: ModelData) => void, key?: string) => useEditor.getState().updateObject(id, (o) => recipe(o.data as ModelData), key);

const KIND_LABEL: Record<CharacterInfo['kinds'][number], string> = { rigged: 'Rigged', static: 'Static', animated: 'Animated', humanoid: 'Humanoid', 'non-humanoid': 'Non-humanoid' };
const SLOT_ORDER: HumanoidSlot[] = ['hips', 'spine', 'chest', 'neck', 'head', 'leftShoulder', 'leftUpperArm', 'leftLowerArm', 'leftHand', 'rightShoulder', 'rightUpperArm', 'rightLowerArm', 'rightHand', 'leftUpperLeg', 'leftLowerLeg', 'leftFoot', 'rightUpperLeg', 'rightLowerLeg', 'rightFoot'];
const SLOT_LABEL = (s: string) => s.replace(/([A-Z])/g, ' $1').replace(/^./, (c) => c.toUpperCase());
const GROUPS: MaterialGroup[] = ['skin', 'hair', 'eye', 'clothing', 'other'];

/** Live runtime of the model view (clips, skeleton), refreshed while the model loads. */
function useRuntime(id: string) {
  const [rt, setRt] = useState(() => engine()?.modelRuntime(id) ?? null);
  useEffect(() => {
    let n = 0;
    const t = setInterval(() => {
      const r = engine()?.modelRuntime(id) ?? null;
      setRt(r);
      if (r?.state === 'ready' || r?.state === 'error' || ++n > 120) clearInterval(t);
    }, 250);
    return () => clearInterval(t);
  }, [id]);
  return rt;
}

/**
 * Imported character: what the import detected (rig, humanoid map, clips, blendshapes, material
 * groups), clip playback (play / pause / loop / speed / offset), bone posing on top of the clip
 * or rest pose, and per-group material controls. Everything edits the model object, which the
 * engine's model view applies (anim layer time, bone rotations, cloned materials).
 */
export function CharacterSections({ obj, info }: { obj: ModelObj; info: CharacterInfo | undefined }) {
  const rt = useRuntime(obj.id);
  const d = obj.data;
  const clips = rt?.clips ?? info?.clips.map((c) => ({ name: c.name, duration: c.duration })) ?? [];
  const active = clips.find((c) => c.name === d.clip) ?? null;
  const playing = d.clipPlaying ?? true;
  const [bone, setBone] = useState('');
  const [showTree, setShowTree] = useState(false);
  const tree = rt?.tree ?? [];
  const bones = useMemo(() => tree.map((b) => b.name), [tree]);
  const pose = d.pose ?? {};
  const cur = (bone && pose[bone]) || [0, 0, 0];
  const setPose = (axis: 0 | 1 | 2, v: number) =>
    upd(
      obj.id,
      (x) => {
        const p = { ...(x.pose ?? {}) };
        const e: [number, number, number] = [...((p[bone] as [number, number, number] | undefined) ?? [0, 0, 0])];
        e[axis] = v;
        if (e.every((a) => Math.abs(a) < 1e-6)) delete p[bone];
        else p[bone] = e;
        x.pose = p;
      },
      `pose-${obj.id}-${bone}-${axis}`
    );

  const pause = () =>
    upd(obj.id, (x) => {
      // hold the pose that is on screen: the clip time becomes the offset
      x.clipOffset = engine()?.modelRuntime(obj.id)?.time ?? x.clipOffset ?? 0;
      x.clipPlaying = false;
    });
  const play = () => upd(obj.id, (x) => void ((x.clipPlaying = true), (x.clipOffset = 0)));

  if (!info && !clips.length && !bones.length) return null;
  return (
    <>
      <Section title="Character">
        {info ? (
          <div className="flex flex-wrap gap-1" data-testid="character-kinds">
            {info.kinds.map((k) => (
              <Badge key={k} tone={k === 'static' ? 'default' : 'info'}>
                {KIND_LABEL[k]}
              </Badge>
            ))}
            {info.morphTargets > 0 && <Badge tone="info">{info.morphTargets} blendshapes</Badge>}
          </div>
        ) : (
          <div className="text-[10px] text-ink-400">Imported before character analysis existed: re-import to see rig details.</div>
        )}
        {rt?.state === 'loading' && <div className="text-[10px] text-ink-400">Loading the model…</div>}
        {rt?.state === 'error' && <div className="text-[10px] text-red-300">The model failed to load.</div>}
        {info && info.textures.count > 0 && (
          <div className="text-[10px] text-ink-400">
            {info.textures.count} texture{info.textures.count > 1 ? 's' : ''}
            {info.textures.maxWidth ? `, up to ${info.textures.maxWidth}×${info.textures.maxHeight}` : ''}
          </div>
        )}
      </Section>

      {(info?.rigged || bones.length > 0) && (
        <Section title="Rig" defaultOpen={false}>
          <div className="grid grid-cols-2 gap-x-2 gap-y-0.5 text-[11px]">
            <span className="text-ink-400">Skeleton</span>
            <span>
              {info?.skins ?? '?'} skin{info?.skins === 1 ? '' : 's'} · {info?.joints ?? bones.length} bones
            </span>
            <span className="text-ink-400">Root bone</span>
            <span className="truncate" title={info?.rootBone ?? ''}>
              {info?.rootBone ?? tree[0]?.name ?? '—'}
            </span>
            <span className="text-ink-400">Humanoid</span>
            <span>{info ? (info.humanoid ? 'Yes (hips, head, arms, legs mapped)' : 'No — posing uses bone names') : '—'}</span>
          </div>
          {info && Object.keys(info.humanoidMap).length > 0 && (
            <details className="text-[10px]">
              <summary className="cursor-pointer text-ink-300">Humanoid mapping ({Object.keys(info.humanoidMap).length})</summary>
              <div className="mt-1 grid grid-cols-2 gap-x-2">
                {SLOT_ORDER.filter((s) => info.humanoidMap[s]).map((s) => (
                  <button key={s} type="button" className="contents text-left" onClick={() => setBone(info.humanoidMap[s]!)}>
                    <span className="text-ink-400">{SLOT_LABEL(s)}</span>
                    <span className="truncate text-ink-200 hover:text-accent">{info.humanoidMap[s]}</span>
                  </button>
                ))}
              </div>
            </details>
          )}
          {tree.length > 0 && (
            <>
              <Button size="sm" className="w-full" onClick={() => setShowTree((v) => !v)}>
                {showTree ? 'Hide bone hierarchy' : `Bone hierarchy (${tree.length})`}
              </Button>
              {showTree && (
                <div className="max-h-48 overflow-y-auto rounded bg-ink-900 p-1 text-[10px]" role="tree">
                  {tree.map((b) => (
                    <button key={b.name} type="button" role="treeitem" aria-selected={bone === b.name} onClick={() => setBone(b.name)} className={cx('block w-full truncate rounded px-1 text-left', bone === b.name ? 'bg-accent/20 text-accent' : 'text-ink-200 hover:bg-ink-700', pose[b.name] && 'font-semibold')} style={{ paddingLeft: 4 + Math.min(b.depth, 14) * 8 }}>
                      {b.name}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </Section>
      )}

      {clips.length > 0 && (
        <Section title="Animation">
          <Row label="Clip">
            <Select value={d.clip ?? ''} onChange={(v) => upd(obj.id, (x) => void (x.clip = v || null))} options={[{ value: '', label: 'None (rest / pose)' }, ...clips.map((c) => ({ value: c.name, label: `${c.name} · ${c.duration.toFixed(2)} s` }))]} />
          </Row>
          {active && (
            <>
              <div className="grid grid-cols-2 gap-1">
                <Button size="sm" variant={playing ? 'default' : 'primary'} onClick={playing ? pause : play} data-testid="clip-play">
                  {playing ? 'Pause' : 'Play'}
                </Button>
                <Toggle checked={d.clipLoop ?? true} onChange={(v) => upd(obj.id, (x) => void (x.clipLoop = v))} label="Loop" />
              </div>
              <Row label="Speed">
                <Slider value={d.clipSpeed ?? 1} min={0} max={3} onChange={(v) => upd(obj.id, (x) => void (x.clipSpeed = v), `clipspeed-${obj.id}`)} unit="×" />
              </Row>
              <Row label={playing ? 'Offset' : 'Frame'} hint={playing ? 'Clip time added to the timeline time' : 'Scrub the held pose'}>
                <Slider value={d.clipOffset ?? 0} min={0} max={Math.max(0.01, active.duration)} step={0.01} unit="s" onChange={(v) => upd(obj.id, (x) => void (x.clipOffset = v), `clipoff-${obj.id}`)} />
              </Row>
              <p className="text-[10px] leading-4 text-ink-400">The clip follows the timeline while it plays or is scrubbed, so renders and previews match; otherwise it runs live.</p>
            </>
          )}
          {info && info.morphNames.length > 0 && <div className="text-[10px] text-ink-400">Blendshapes: {info.morphNames.slice(0, 12).join(', ')}{info.morphNames.length > 12 ? '…' : ''}</div>}
        </Section>
      )}

      {bones.length > 0 && (
        <Section title="Pose" defaultOpen={false}>
          <Row label="Bone">
            <Select value={bone} onChange={setBone} options={[{ value: '', label: 'Choose a bone…' }, ...bones.map((b) => ({ value: b, label: b }))]} />
          </Row>
          {bone && (
            <>
              {(['X', 'Y', 'Z'] as const).map((a, i) => (
                <Row key={a} label={`Rotate ${a}`}>
                  <Slider value={cur[i]} min={-180} max={180} step={1} unit="°" precision={0} onChange={(v) => setPose(i as 0 | 1 | 2, v)} />
                </Row>
              ))}
              <div className="grid grid-cols-2 gap-1">
                <Button size="sm" onClick={() => upd(obj.id, (x) => void (x.pose && delete x.pose[bone]))}>
                  Reset bone
                </Button>
                <Button size="sm" onClick={() => upd(obj.id, (x) => void (x.pose = {}))} disabled={!Object.keys(pose).length}>
                  Reset all ({Object.keys(pose).length})
                </Button>
              </div>
            </>
          )}
          <p className="text-[10px] leading-4 text-ink-400">Rotations are added on top of the playing clip (or the rest pose when no clip is chosen) and saved with the project.</p>
        </Section>
      )}

      {info && info.materials.length > 0 && !d.material && (
        <Section title="Character materials" defaultOpen={false}>
          {GROUPS.filter((g) => info.materials.some((m) => m.group === g)).map((g) => {
            const v = d.materialGroups?.[g] ?? {};
            const names = info.materials.filter((m) => m.group === g).map((m) => m.name);
            const set = (r: (x: NonNullable<NonNullable<ModelData['materialGroups']>[MaterialGroup]>) => void, key?: string) =>
              upd(
                obj.id,
                (x) => {
                  const groups = { ...(x.materialGroups ?? {}) };
                  const cur2 = { ...(groups[g] ?? {}) };
                  r(cur2);
                  groups[g] = cur2;
                  x.materialGroups = groups;
                },
                key
              );
            return (
              <div key={g} className="space-y-1 rounded border border-ink-700 p-1.5">
                <div className="flex items-center gap-2">
                  <span className="flex-1 text-[11px] font-medium capitalize" title={names.join(', ')}>
                    {g} <span className="text-ink-500">({names.length})</span>
                  </span>
                  <Toggle checked={v.visible !== false} onChange={(on) => set((x) => void (x.visible = on))} label="Visible" />
                </div>
                <Row label="Tint">
                  <ColorField value={v.tint ?? '#ffffff'} onChange={(c) => set((x) => void (x.tint = c), `grp-tint-${obj.id}-${g}`)} />
                </Row>
                <Row label="Roughness">
                  <Slider value={v.roughness ?? 0.5} min={0} max={1} onChange={(r) => set((x) => void (x.roughness = r), `grp-r-${obj.id}-${g}`)} />
                </Row>
                {(v.tint !== undefined || v.roughness !== undefined || v.visible === false) && (
                  <Button size="sm" onClick={() => upd(obj.id, (x) => void (x.materialGroups && delete x.materialGroups[g]))}>
                    Reset {g}
                  </Button>
                )}
              </div>
            );
          })}
          <p className="text-[10px] leading-4 text-ink-400">Groups come from material names. Tint multiplies the original colour and textures are kept. A whole-model material override (below) replaces these.</p>
        </Section>
      )}
    </>
  );
}
