import type { Draft } from 'immer';
import { useScene } from '@/app/store';
import type { HeadProgram, LightData, ObjectOfKind } from '@/project/types';
import { getFixture } from '@/lighting/Fixtures';
import { HEAD_PROGRAMS, defaultHead, programInfo } from '@/lighting/MovingHead';
import { stageGroups } from '@/lighting/StageConsole';
import { Row, Section, Select, Slider } from '../components/ui';
import { ObjectPicker } from '../components/ObjectPicker';

type SetLight = (recipe: (d: Draft<LightData>) => void, key?: string) => void;

/**
 * Pan / tilt yoke of a moving-head fixture: home position, movement program, speed and size,
 * phase / fan for group effects, follow target and console group. The engine poses the head
 * from these every frame (timeline time while playing or rendering).
 */
export function MovingHeadSection({ obj, set }: { obj: ObjectOfKind<'light'>; set: SetLight }) {
  const d = obj.data;
  const spec = getFixture(d.fixtureId).head;
  const scene = useScene();
  const groups = stageGroups(scene);
  if (!spec || !d.head) return null;
  const h = d.head;
  const info = programInfo(h.program);
  const setHead = (recipe: (x: NonNullable<LightData['head']>) => void, key?: string) =>
    set((x) => {
      if (!x.head) x.head = defaultHead();
      recipe(x.head);
    }, key);
  const moving = h.program !== 'static' && h.program !== 'follow';
  const panOnly = spec.pan === 0;
  return (
    <Section title="Moving head">
      <Row label="Program">
        <Select value={h.program} onChange={(v: HeadProgram) => setHead((x) => void (x.program = v))} options={HEAD_PROGRAMS.filter((p) => !(panOnly && (p.id === 'pan-sweep' || p.id === 'circle' || p.id === 'figure8' || p.id === 'fan'))).map((p) => ({ value: p.id, label: p.label }))} />
      </Row>
      <p className="pl-[104px] text-[10px] leading-4 text-ink-400">{info.help}</p>
      {!panOnly && (
        <Row label="Pan" hint={`Home pan, ±${spec.pan}° range`}>
          <Slider value={h.pan} min={-spec.pan} max={spec.pan} step={0.5} precision={1} unit="°" onChange={(v) => setHead((x) => void (x.pan = v), `hp-${obj.id}`)} />
        </Row>
      )}
      <Row label="Tilt" hint={`Home tilt from the base axis (0 = straight out of the base, 90 = level), ±${spec.tilt}°`}>
        <Slider value={h.tilt} min={-spec.tilt} max={spec.tilt} step={0.5} precision={1} unit="°" onChange={(v) => setHead((x) => void (x.tilt = v), `ht-${obj.id}`)} />
      </Row>
      {moving && (
        <>
          <Row label="Speed" hint="Program cycles per second">
            <Slider value={h.speed} min={0} max={2} step={0.01} unit="Hz" onChange={(v) => setHead((x) => void (x.speed = v), `hs-${obj.id}`)} />
          </Row>
          {!panOnly && h.program !== 'tilt-wave' && (
            <Row label="Pan size" hint="Pan amplitude around home">
              <Slider value={h.size} min={0} max={180} step={1} precision={0} unit="°" onChange={(v) => setHead((x) => void (x.size = v), `hz-${obj.id}`)} />
            </Row>
          )}
          {h.program !== 'pan-sweep' && (
            <Row label="Tilt size" hint="Tilt amplitude around home">
              <Slider value={h.tiltSize} min={0} max={90} step={1} precision={0} unit="°" onChange={(v) => setHead((x) => void (x.tiltSize = v), `hy-${obj.id}`)} />
            </Row>
          )}
          <Row label="Phase" hint="Offset in the cycle: different phases across fixtures make waves and chases">
            <Slider value={h.phase} min={0} max={1} step={0.01} onChange={(v) => setHead((x) => void (x.phase = v), `hph-${obj.id}`)} />
          </Row>
          {h.program === 'fan' && (
            <Row label="Fan position" hint="−1 = left edge of the fan, +1 = right edge">
              <Slider value={h.fan} min={-1} max={1} step={0.01} onChange={(v) => setHead((x) => void (x.fan = v), `hf-${obj.id}`)} />
            </Row>
          )}
        </>
      )}
      {h.program === 'follow' && (
        <Row label="Follow">
          <ObjectPicker value={h.targetId ?? d.aimTargetId ?? null} exclude={obj.id} onChange={(v) => setHead((x) => void (x.targetId = v))} placeholder="Aim target / none" />
        </Row>
      )}
      <Row label="Console group">
        <Select
          value={d.stageGroup ?? ''}
          onChange={(v) => {
            if (v === '__new') {
              const name = window.prompt('New group name', `Group ${groups.length + 1}`)?.trim();
              if (name) set((x) => void (x.stageGroup = name));
              return;
            }
            set((x) => void (v ? (x.stageGroup = v) : delete x.stageGroup));
          }}
          options={[{ value: '', label: 'None' }, ...groups.map((g) => ({ value: g, label: g })), { value: '__new', label: '+ New group…' }]}
        />
      </Row>
      <p className="pl-[104px] text-[10px] leading-4 text-ink-400">Movement plays live in the editor and follows timeline time during playback and rendering, so every render repeats it exactly. Gobos, prisms and colour wheels are not simulated.</p>
    </Section>
  );
}
