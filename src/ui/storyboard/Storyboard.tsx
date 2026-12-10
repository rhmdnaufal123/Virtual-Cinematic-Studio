import { useState } from 'react';
import { useEditor, useScene } from '@/app/store';
import { captureShot, continuityDiff, gotoShot, recaptureShot, restoreBlocking } from '@/app/actions';
import { exportStoryboardCsv, exportStoryboardPdf, exportStoryboardPng, shotCameraLine } from '@/export/Exporters';
import { CAMERA_MOVES } from '@/animation/CameraMoves';
import type { Shot, ShotType } from '@/project/types';
import { Button, Empty, IconButton, Modal, NumberField, Select, TextField, cx } from '../components/ui';
import { Icon } from '../components/Icon';

const SHOT_TYPES: Array<[ShotType, string]> = [
  ['EWS', 'Extreme wide'],
  ['WS', 'Wide'],
  ['FS', 'Full shot'],
  ['MWS', 'Medium wide'],
  ['MS', 'Medium'],
  ['MCU', 'Medium close-up'],
  ['CU', 'Close-up'],
  ['ECU', 'Extreme close-up'],
  ['OTS', 'Over the shoulder'],
  ['TWO', 'Two shot'],
  ['POV', 'Point of view'],
  ['INSERT', 'Insert'],
  ['ESTABLISHING', 'Establishing']
];
const S = () => useEditor.getState();

function ShotCard({ shot, index, total, selected, onSelect, onCompare, comparing }: { shot: Shot; index: number; total: number; selected: boolean; onSelect: () => void; onCompare: () => void; comparing: boolean }) {
  const [busy, setBusy] = useState(false);
  const up = (recipe: (s: Shot) => void) => S().updateShot(shot.id, recipe);
  return (
    <div className={cx('flex w-[260px] shrink-0 flex-col overflow-hidden rounded-lg border bg-ink-850', selected ? 'border-accent' : comparing ? 'border-cyan' : 'border-ink-700')}>
      <button type="button" className="relative aspect-video w-full bg-black" onClick={onSelect} onDoubleClick={() => gotoShot(shot)} title="Click to edit · double-click to go to this shot">
        {shot.thumbnail ? <img src={shot.thumbnail} alt={shot.title} className="h-full w-full object-contain" /> : <span className="text-[11px] text-ink-500">no image</span>}
        <span className="absolute left-1 top-1 rounded bg-black/70 px-1.5 text-[11px] font-bold text-accent">{shot.number}</span>
        <span className="absolute right-1 top-1 rounded bg-black/70 px-1.5 text-[10px] text-ink-100">{shot.shotType}</span>
        <span className="absolute bottom-1 right-1 rounded bg-black/70 px-1.5 text-[10px] text-ink-200">{shot.durationSec}s</span>
      </button>
      <div className="space-y-1 p-2">
        <input value={shot.title} onChange={(e) => up((s) => void (s.title = e.target.value))} className="w-full bg-transparent text-[12px] font-semibold outline-none" aria-label="Shot title" />
        <div className="line-clamp-2 text-[10px] leading-4 text-ink-400" title={shotCameraLine(shot)}>
          {shotCameraLine(shot)}
        </div>
        <div className="flex items-center gap-0.5">
          <IconButton icon="camera" size={13} title="Go to shot (restores camera)" onClick={() => gotoShot(shot)} />
          <IconButton
            icon="image"
            size={13}
            title="Re-capture image"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              await recaptureShot(shot);
              setBusy(false);
            }}
          />
          <IconButton icon="layout" size={13} title="Compare with selected shot" active={comparing} onClick={onCompare} />
          <IconButton icon="chevron" size={13} className="rotate-180" title="Move left" disabled={index === 0} onClick={() => S().moveShot(shot.id, -1)} />
          <IconButton icon="chevron" size={13} title="Move right" disabled={index === total - 1} onClick={() => S().moveShot(shot.id, 1)} />
          <IconButton icon="trash" size={13} title="Delete shot" className="ml-auto" onClick={() => confirm(`Delete ${shot.title}?`) && S().removeShot(shot.id)} />
        </div>
      </div>
    </div>
  );
}

function ShotEditor({ shot }: { shot: Shot }) {
  const up = (recipe: (s: Shot) => void) => S().updateShot(shot.id, recipe);
  const diff = continuityDiff(shot);
  return (
    <div className="grid gap-2 p-2 text-[12px] sm:grid-cols-2 lg:grid-cols-4">
      <label className="space-y-0.5">
        <span className="text-ink-400">Shot #</span>
        <TextField value={shot.number} onChange={(v) => up((s) => void (s.number = v))} />
      </label>
      <label className="space-y-0.5">
        <span className="text-ink-400">Type</span>
        <Select value={shot.shotType} onChange={(v) => up((s) => void (s.shotType = v))} options={SHOT_TYPES.map(([v, l]) => ({ value: v, label: `${v} — ${l}` }))} />
      </label>
      <label className="space-y-0.5">
        <span className="text-ink-400">Movement</span>
        <Select value={shot.movement} onChange={(v) => up((s) => void (s.movement = v))} options={Array.from(new Set(['Static', 'Animated (see timeline)', shot.movement, ...CAMERA_MOVES.map((m) => m.name)])).map((m) => ({ value: m, label: m }))} />
      </label>
      <div className="grid grid-cols-3 gap-1">
        <label className="space-y-0.5">
          <span className="text-ink-400">Dur. s</span>
          <NumberField value={shot.durationSec} step={0.5} onChange={(v) => up((s) => void (s.durationSec = Math.max(0, v)))} />
        </label>
        <label className="space-y-0.5">
          <span className="text-ink-400">In</span>
          <NumberField value={shot.startFrame} step={1} precision={0} onChange={(v) => up((s) => void (s.startFrame = Math.round(v)))} />
        </label>
        <label className="space-y-0.5">
          <span className="text-ink-400">Out</span>
          <NumberField value={shot.endFrame} step={1} precision={0} onChange={(v) => up((s) => void (s.endFrame = Math.round(v)))} />
        </label>
      </div>
      <label className="space-y-0.5 sm:col-span-2">
        <span className="text-ink-400">Description / action</span>
        <TextField multiline value={shot.description} onChange={(v) => up((s) => void (s.description = v))} />
      </label>
      <label className="space-y-0.5">
        <span className="text-ink-400">Lighting</span>
        <TextField multiline value={shot.lighting} onChange={(v) => up((s) => void (s.lighting = v))} />
      </label>
      <label className="space-y-0.5">
        <span className="text-ink-400">Notes</span>
        <TextField multiline value={shot.notes} onChange={(v) => up((s) => void (s.notes = v))} />
      </label>
      <div className="space-y-1 sm:col-span-2 lg:col-span-4">
        <div className="flex items-center gap-2">
          <span className="font-semibold">Continuity</span>
          {diff.length ? <span className="text-amber-300">{diff.length} object(s) changed since capture</span> : <span className="text-emerald-400">Scene matches the captured blocking</span>}
          {diff.length > 0 && (
            <Button size="sm" onClick={() => restoreBlocking(shot)}>
              Restore blocking
            </Button>
          )}
        </div>
        {diff.length > 0 && (
          <div className="flex flex-wrap gap-1 text-[10px]">
            {diff.slice(0, 20).map((d) => (
              <span key={d.id} className="rounded bg-ink-800 px-1.5 py-0.5">
                {d.missing ? `${d.name}: deleted` : `${d.name}: ${d.moved > 0.01 ? `${d.moved.toFixed(2)} m` : ''}${d.rotated > 0.5 ? ` ${d.rotated.toFixed(0)}°` : ''}`}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CompareModal({ a, b, onClose }: { a: Shot; b: Shot; onClose: () => void }) {
  const rows: Array<[string, (s: Shot) => string]> = [
    ['Type', (s) => s.shotType],
    ['Camera', (s) => shotCameraLine(s)],
    ['Position', (s) => s.camera?.transform.position.map((v) => v.toFixed(2)).join(', ') ?? '—'],
    ['Rotation', (s) => s.camera?.transform.rotation.map((v) => v.toFixed(1)).join(', ') ?? '—'],
    ['Movement', (s) => s.movement],
    ['Duration', (s) => `${s.durationSec}s`],
    ['Lighting', (s) => s.lighting]
  ];
  return (
    <Modal title={`Compare ${a.title} ↔ ${b.title}`} onClose={onClose} wide>
      <div className="grid grid-cols-2 gap-3">
        {[a, b].map((s) => (
          <div key={s.id} className="aspect-video bg-black">
            {s.thumbnail && <img src={s.thumbnail} alt={s.title} className="h-full w-full object-contain" />}
          </div>
        ))}
      </div>
      <table className="mt-3 w-full text-[12px]">
        <tbody>
          {rows.map(([label, f]) => {
            const va = f(a);
            const vb = f(b);
            return (
              <tr key={label} className="border-b border-ink-800">
                <td className="py-1 pr-2 text-ink-400">{label}</td>
                <td className={cx('py-1 pr-2', va !== vb && 'text-amber-200')}>{va}</td>
                <td className={cx('py-1', va !== vb && 'text-amber-200')}>{vb}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Modal>
  );
}

export function Storyboard() {
  const scene = useScene();
  const shots = scene.shots;
  const [sel, setSel] = useState<string | null>(null);
  const [cmp, setCmp] = useState<string | null>(null);
  const [showCompare, setShowCompare] = useState(false);
  const [busy, setBusy] = useState(false);
  const current = shots.find((s) => s.id === sel) ?? null;
  return (
    <div className="flex h-full flex-col bg-ink-900">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-ink-700 px-2 py-1">
        <Icon name="storyboard" size={16} className="text-accent" />
        <span className="text-[12px] font-semibold">Storyboard · {scene.name}</span>
        <span className="text-[11px] text-ink-400">{shots.length} shots · {shots.reduce((a, s) => a + s.durationSec, 0).toFixed(1)}s</span>
        <Button
          size="sm"
          variant="primary"
          className="ml-2"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            const s = await captureShot();
            setBusy(false);
            if (s) setSel(s.id);
          }}
        >
          <Icon name="plus" size={13} /> Capture shot
        </Button>
        <div className="ml-auto flex items-center gap-1">
          {cmp && sel && cmp !== sel && (
            <Button size="sm" onClick={() => setShowCompare(true)}>
              Compare
            </Button>
          )}
          <Button size="sm" disabled={!shots.length} onClick={() => void exportStoryboardPdf(shots)}>
            PDF
          </Button>
          <Button size="sm" disabled={!shots.length} onClick={() => void exportStoryboardPng(shots)}>
            PNG
          </Button>
          <Button size="sm" disabled={!shots.length} onClick={() => exportStoryboardCsv(shots)}>
            Shot list CSV
          </Button>
          <IconButton icon="x" title="Close storyboard" onClick={() => S().setUi({ storyboardOpen: false })} />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex gap-2 overflow-x-auto p-2">
          {shots.map((s, i) => (
            <ShotCard key={s.id} shot={s} index={i} total={shots.length} selected={sel === s.id} comparing={cmp === s.id} onSelect={() => setSel(sel === s.id ? null : s.id)} onCompare={() => setCmp(cmp === s.id ? null : s.id)} />
          ))}
          {!shots.length && <Empty>Frame a shot through the active camera, then press “Capture shot” (Ctrl+Shift+S). Each shot stores the camera, lens, settings, blocking and a frame grab.</Empty>}
        </div>
        {current && <ShotEditor shot={current} />}
      </div>
      {showCompare && cmp && sel && <CompareModal a={shots.find((s) => s.id === sel)!} b={shots.find((s) => s.id === cmp)!} onClose={() => setShowCompare(false)} />}
    </div>
  );
}
