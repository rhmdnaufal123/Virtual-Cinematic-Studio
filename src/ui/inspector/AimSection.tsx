import { useEffect, useState } from 'react';
import { useEditor, useScene } from '@/app/store';
import { engine } from '@/app/engineRef';
import { Engine } from '@/engine/Engine';
import type { ObjectOfKind, Vec3T } from '@/project/types';
import { Button, Row, Section, Toggle } from '../components/ui';
import { ObjectPicker } from '../components/ObjectPicker';

/** Live distance / beam / illuminance at the aim target (polled from the engine). */
function useReadout(id: string, active: boolean) {
  const [r, setR] = useState<ReturnType<Engine['aimReadout']>>(null);
  useEffect(() => {
    if (!active) {
      setR(null);
      return;
    }
    const tick = () => setR(engine()?.aimReadout(id) ?? null);
    tick();
    const t = window.setInterval(tick, 300);
    return () => window.clearInterval(t);
  }, [id, active]);
  return r;
}

/**
 * Aim a light at an object or a surface point. The target is a reference, never the light's
 * parent; "Follow" keeps it pointed while either moves, "Lock rotation" keeps the rotate tool off.
 */
export function AimSection({ obj }: { obj: ObjectOfKind<'light'> }) {
  const d = obj.data;
  const scene = useScene();
  const picking = useEditor((s) => s.aimPick === obj.id);
  const selection = useEditor((s) => s.selection);
  const canAim = Engine.canAim(d);
  const hasTarget = !!(d.aimTargetId && scene.objects[d.aimTargetId]) || !!d.aimPoint;
  const readout = useReadout(obj.id, hasTarget);
  const others = selection.filter((id) => id !== obj.id && scene.objects[id]);
  const S = useEditor.getState;
  const aim = (target: { id?: string | null; point?: Vec3T | null }, follow?: boolean) => {
    const ok = engine()?.aimLight(obj.id, target, follow);
    if (ok === false) S().toast('The light is at the target — move it away first', 'warning');
  };
  const centroid = (ids: string[]): Vec3T | null => {
    const e = engine();
    if (!e || !ids.length) return null;
    const c = [0, 0, 0];
    for (const id of ids) {
      const v = e.views.get(id);
      if (!v) continue;
      const p = v.focusPoint();
      c[0] += p.x / ids.length;
      c[1] += p.y / ids.length;
      c[2] += p.z / ids.length;
    }
    return [c[0], c[1], c[2]];
  };
  const set = (recipe: (x: typeof d) => void) => S().updateObject(obj.id, (o) => void (o.kind === 'light' && recipe(o.data as typeof d)));
  if (!canAim) {
    return (
      <Section title="Aim" defaultOpen={false}>
        <p className="text-[11px] text-ink-400">This fixture lights all around (omni bulb / lantern / practical): there is no beam to aim.</p>
      </Section>
    );
  }
  const targetName = d.aimTargetId ? scene.objects[d.aimTargetId]?.name : d.aimPoint ? `point ${d.aimPoint.map((v) => v.toFixed(2)).join(', ')}` : null;
  return (
    <Section title="Aim">
      <div className="space-y-1.5" data-testid="aim-section">
        <Row label="Follow object" hint="The light keeps pointing at this object wherever you move the light or the object (also while playing and in renders).">
          <div className="min-w-0 flex-1" data-testid="aim-object">
            <ObjectPicker
              value={d.aimTargetId && scene.objects[d.aimTargetId] ? d.aimTargetId : null}
              exclude={obj.id}
              placeholder={d.aimPoint ? 'A point (picked)' : 'None'}
              onChange={(id) => {
                if (id) aim({ id }, true);
                else
                  set((x) => {
                    x.aimTargetId = null;
                    x.aimFollow = false;
                  });
              }}
            />
          </div>
        </Row>
        <Row label="Target">
          <span className="flex-1 truncate text-[12px]" data-testid="aim-target">
            {targetName ?? <span className="text-ink-400">none</span>}
            {hasTarget && <span className={d.aimFollow ? 'ml-1 text-emerald-300' : 'ml-1 text-ink-400'}>{d.aimFollow ? '· following' : '· aimed once'}</span>}
          </span>
        </Row>
        {readout && (
          <div className="grid grid-cols-3 gap-1 text-center text-[11px]" data-testid="aim-readout">
            <div className="rounded bg-ink-850 px-1 py-1"><div className="text-ink-400">distance</div>{readout.distance.toFixed(2)} m</div>
            <div className="rounded bg-ink-850 px-1 py-1"><div className="text-ink-400">beam ⌀</div>{readout.beam != null ? `${readout.beam.toFixed(2)} m` : '—'}</div>
            <div className="rounded bg-ink-850 px-1 py-1"><div className="text-ink-400">at target</div>{readout.lux >= 100 ? Math.round(readout.lux) : readout.lux.toFixed(1)} lx</div>
          </div>
        )}
        <div className="grid grid-cols-2 gap-1">
          <Button size="sm" variant={picking ? 'primary' : 'default'} className="min-h-[36px]" title="Then tap an object (or a floor / wall point) in the viewport. Esc cancels." onClick={() => useEditor.setState({ aimPick: picking ? null : obj.id })}>
            {picking ? 'Tap a target… (cancel)' : 'Aim at object…'}
          </Button>
          <Button size="sm" className="min-h-[36px]" disabled={!others.length} title={others.length ? 'Aim at the other selected objects (their centre), and follow' : 'Select the light and the object(s) to aim at (Shift+click)'} onClick={() => (others.length === 1 ? aim({ id: others[0] }, true) : aim({ point: centroid(others) }, false))}>
            Aim at selection
          </Button>
          <Button size="sm" className="min-h-[36px]" title="Aim at the centre of the scene's characters, props and cameras" onClick={() => {
            const ids = Object.values(scene.objects).filter((o) => o.kind === 'character' || o.kind === 'prop' || o.kind === 'model').map((o) => o.id);
            const p = centroid(ids);
            if (p) aim({ point: p }, false);
            else S().toast('No characters or props to aim at', 'warning');
          }}>
            Aim at centre
          </Button>
          <Button size="sm" className="min-h-[36px]" disabled={!scene.activeCameraId} title="Aim at the active camera (e.g. a flare or eye light)" onClick={() => scene.activeCameraId && aim({ id: scene.activeCameraId }, true)}>
            Aim at camera
          </Button>
          <Button size="sm" variant="ghost" className="min-h-[36px]" disabled={!hasTarget} title="Forget the target; the light keeps its current direction" onClick={() => set((x) => {
            x.aimTargetId = null;
            x.aimPoint = null;
            x.aimFollow = false;
          })}>
            Clear target
          </Button>
          <Button size="sm" variant="ghost" className="min-h-[36px]" title="Clear the target and level the light (heading kept)" onClick={() => S().updateObject(obj.id, (o) => {
            if (o.kind !== 'light') return;
            o.data.aimTargetId = null;
            o.data.aimPoint = null;
            o.data.aimFollow = false;
            o.transform = { ...o.transform, rotation: [0, o.transform.rotation[1], o.transform.rotation[2]] };
          })}>
            Reset direction
          </Button>
        </div>
        <Toggle label="Follow target (keep aimed as things move)" checked={!!d.aimFollow} onChange={(v) => {
          if (v && !hasTarget) return S().toast('Pick a target first', 'warning');
          set((x) => void (x.aimFollow = v));
          if (v) aim({ id: d.aimTargetId, point: d.aimPoint }, true);
        }} />
        <Toggle label="Lock rotation" checked={!!d.aimLock} onChange={(v) => set((x) => void (x.aimLock = v))} />
        <p className="text-[10px] leading-4 text-ink-400">
          Spot, Fresnel, COB and softbox: the beam centre goes to the target. Panels turn their face to it; tubes keep their roll (vertical stays vertical). The target is a reference, not a parent.
        </p>
      </div>
    </Section>
  );
}
