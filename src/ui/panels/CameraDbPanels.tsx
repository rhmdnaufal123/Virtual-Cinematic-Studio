import { useMemo, useState, type ReactNode } from 'react';
import { CAMERA_DATABASE, CAMERA_CATEGORY_LABELS } from '@/camera/CameraDatabase';
import { LENS_DATABASE, LENS_CATEGORY_LABELS } from '@/camera/LensDatabase';
import { computeGate, cropFactor, fieldOfView, parseAspect } from '@/camera/Optics';
import type { CameraBody, Lens, Verification } from '@/camera/types';
import { useScene } from '@/app/store';
import { addCamera, applyBody, applyLens, targetCameraId } from '@/app/actions';
import { Badge, Button, Chips, cx, Empty, SearchField, Select } from '../components/ui';
import { Icon } from '../components/Icon';

const dash = (v: unknown) => (v === null || v === undefined || v === '' ? '—' : String(v));

function Spec({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[110px_1fr] gap-2 border-b border-ink-800 py-1 text-[11px] last:border-0">
      <span className="text-ink-400">{label}</span>
      <span className="text-ink-100">{children}</span>
    </div>
  );
}

export function VerificationBadge({ v }: { v: Verification }) {
  return v.status === 'verified' ? (
    <Badge tone="ok" title={`Checked against the official page on ${v.verifiedOn}`}>
      Verified {v.verifiedOn}
    </Badge>
  ) : (
    <Badge tone="warn" title="Compiled from the manufacturer's published specifications but not yet re-checked against the linked page. Confirm before relying on a value.">
      Pending verification
    </Badge>
  );
}

function SourceLink({ v }: { v: Verification }) {
  return (
    <a href={v.sourceUrl} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[11px] text-cyan hover:underline">
      <Icon name="link" size={12} /> Official page
    </a>
  );
}

function CameraDetail({ c, onClose }: { c: CameraBody; onClose: () => void }) {
  const target = targetCameraId();
  const [aspect, setAspect] = useState(c.supportedAspectRatios[0] ?? '16:9');
  const gate = computeGate(c.sensorWidthMm, c.sensorHeightMm, parseAspect(aspect));
  const fov50 = fieldOfView(gate, 50);
  return (
    <div className="space-y-2 p-2">
      <button type="button" onClick={onClose} className="flex items-center gap-1 text-[11px] text-ink-300 hover:text-ink-100">
        <Icon name="chevron" size={12} className="rotate-180" /> All cameras
      </button>
      <div>
        <div className="text-[11px] text-ink-400">{c.manufacturer}</div>
        <div className="text-[15px] font-semibold">{c.model}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <Badge>{CAMERA_CATEGORY_LABELS[c.category]}</Badge>
          <VerificationBadge v={c.verification} />
          <SourceLink v={c.verification} />
        </div>
        {c.verification.notes && <p className="mt-1 text-[10px] text-ink-400">{c.verification.notes}</p>}
      </div>
      <div className="flex gap-1">
        <Button size="sm" variant="primary" disabled={!target} onClick={() => target && applyBody(target, c.id)}>
          Apply to camera
        </Button>
        <Button size="sm" onClick={() => addCamera({ fromView: true, bodyId: c.id })}>
          New camera from view
        </Button>
      </div>
      <div className="rounded-md border border-ink-700 bg-ink-900 px-2 py-1">
        <Spec label="Sensor">{`${dash(c.sensorManufacturer)} ${dash(c.sensorType)}`}</Spec>
        <Spec label="Format">{c.sensorFormat}</Spec>
        <Spec label="Sensor size">{`${c.sensorWidthMm} × ${c.sensorHeightMm} mm`}</Spec>
        <Spec label="Crop (diag.)">{`${cropFactor(c.sensorWidthMm, c.sensorHeightMm).toFixed(2)}× vs full frame`}</Spec>
        <Spec label="Max resolution">{`${c.maxResolution[0]} × ${c.maxResolution[1]}`}</Spec>
        <Spec label="Base ISO">{c.baseIso ? c.baseIso.join(' / ') : '—'}</Spec>
        <Spec label="ISO range">{c.isoRange ? `${c.isoRange[0]}–${c.isoRange[1]}` : '—'}</Spec>
        <Spec label="Dynamic range">{c.dynamicRangeStops ? `${c.dynamicRangeStops} stops (manufacturer)` : '—'}</Spec>
        <Spec label="Max frame rate">{c.maxFrameRate ? `${c.maxFrameRate} fps` : '—'}</Spec>
        <Spec label="Recording">{c.recordingFormats.length ? c.recordingFormats.join(', ') : '—'}</Spec>
        <Spec label="Lens mount">{c.lensMount}</Spec>
        <Spec label="Shutter">{`${dash(c.shutterType)}${c.shutterAngleSupport ? ' · angle control' : ''}`}</Spec>
        <Spec label="Internal ND">{dash(c.internalNd)}</Spec>
        <Spec label="Weight">{c.weightKg ? `${c.weightKg} kg (body only)` : '—'}</Spec>
        <Spec label="Aspect ratios">{c.supportedAspectRatios.join(', ')}</Spec>
      </div>
      <div className="rounded-md border border-ink-700 bg-ink-900 p-2">
        <div className="mb-1 text-[11px] font-medium text-ink-200">Sensor modes</div>
        {c.sensorModes.map((m) => (
          <div key={m.id} className="flex justify-between text-[11px]">
            <span className="text-ink-300">{m.name}</span>
            <span className="text-ink-100">
              {m.widthMm} × {m.heightMm} mm · {m.resolution[0]}×{m.resolution[1]}
            </span>
          </div>
        ))}
      </div>
      <div className="rounded-md border border-ink-700 bg-ink-900 p-2">
        <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-medium text-ink-200">
          FOV calculator (50 mm)
          <Select className="w-24" value={aspect} onChange={setAspect} options={c.supportedAspectRatios.map((a) => ({ value: a, label: a }))} />
        </div>
        <div className="text-[11px] text-ink-300">
          Gate {gate.widthMm.toFixed(2)} × {gate.heightMm.toFixed(2)} mm → H {fov50.horizontal.toFixed(1)}° · V {fov50.vertical.toFixed(1)}° · D {fov50.diagonal.toFixed(1)}°
        </div>
      </div>
    </div>
  );
}

export function CamerasPanel() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [maker, setMaker] = useState('all');
  const [open, setOpen] = useState<string | null>(null);
  const scene = useScene();
  const activeBody = scene.activeCameraId ? (scene.objects[scene.activeCameraId] as { data?: { bodyId?: string } })?.data?.bodyId : null;
  const makers = useMemo(() => Array.from(new Set(CAMERA_DATABASE.map((c) => c.manufacturer))), []);
  const list = CAMERA_DATABASE.filter(
    (c) =>
      (cat === 'all' || c.category === cat) &&
      (maker === 'all' || c.manufacturer === maker) &&
      (!q || `${c.manufacturer} ${c.model} ${c.sensorFormat} ${c.lensMount}`.toLowerCase().includes(q.toLowerCase()))
  );
  const detail = open ? CAMERA_DATABASE.find((c) => c.id === open) : null;
  if (detail) return <CameraDetail c={detail} onClose={() => setOpen(null)} />;
  return (
    <div className="space-y-2 p-2">
      <SearchField value={q} onChange={setQ} placeholder="Search cameras, mounts, formats…" />
      <div className="flex gap-1">
        <Select className="flex-1" value={maker} onChange={setMaker} options={[{ value: 'all', label: 'All manufacturers' }, ...makers.map((m) => ({ value: m, label: m }))]} />
      </div>
      <Chips value={cat} onChange={setCat} items={[{ value: 'all', label: 'All' }, ...Array.from(new Set(CAMERA_DATABASE.map((c) => c.category))).map((c) => ({ value: c, label: CAMERA_CATEGORY_LABELS[c] }))]} />
      <div className="space-y-1">
        {list.map((c) => (
          <button key={c.id} type="button" onClick={() => setOpen(c.id)} className={cx('flex w-full items-center gap-2 rounded-md border px-2 py-1.5 text-left', activeBody === c.id ? 'border-accent/70 bg-accent/10' : 'border-ink-700 bg-ink-800 hover:bg-ink-750')}>
            <Icon name="camera" size={16} className="shrink-0 text-ink-300" />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[12px] font-medium">
                {c.manufacturer} {c.model}
              </div>
              <div className="truncate text-[10px] text-ink-400">
                {c.sensorFormat} · {c.sensorWidthMm}×{c.sensorHeightMm} mm · {c.lensMount}
              </div>
            </div>
            {c.verification.status === 'verified' ? <span title="Verified" className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> : <span title="Pending verification" className="h-1.5 w-1.5 rounded-full bg-amber-400" />}
          </button>
        ))}
        {!list.length && <Empty>No cameras match.</Empty>}
      </div>
      <p className="text-[10px] leading-4 text-ink-400">Specs are from manufacturers' published data. Entries marked “pending verification” have not been re-checked against the linked page; unknown values are shown as “—”, never estimated.</p>
    </div>
  );
}

function LensDetail({ l, onClose }: { l: Lens; onClose: () => void }) {
  const target = targetCameraId();
  return (
    <div className="space-y-2 p-2">
      <button type="button" onClick={onClose} className="flex items-center gap-1 text-[11px] text-ink-300 hover:text-ink-100">
        <Icon name="chevron" size={12} className="rotate-180" /> All lenses
      </button>
      <div>
        <div className="text-[11px] text-ink-400">
          {l.manufacturer} · {l.series}
        </div>
        <div className="text-[15px] font-semibold">{l.productName}</div>
        <div className="mt-1 flex flex-wrap items-center gap-1.5">
          <Badge>{LENS_CATEGORY_LABELS[l.category]}</Badge>
          {l.anamorphicSqueeze > 1 && <Badge tone="info">{l.anamorphicSqueeze}× anamorphic</Badge>}
          <VerificationBadge v={l.verification} />
          <SourceLink v={l.verification} />
        </div>
      </div>
      <div className="flex gap-1">
        <Button size="sm" variant="primary" disabled={!target} onClick={() => target && applyLens(target, l.id)}>
          Mount on camera
        </Button>
        <Button size="sm" onClick={() => addCamera({ fromView: true, lensId: l.id })}>
          New camera with lens
        </Button>
      </div>
      <div className="rounded-md border border-ink-700 bg-ink-900 px-2 py-1">
        <Spec label="Focal length">{l.focalMinMm === l.focalMaxMm ? `${l.focalMinMm} mm` : `${l.focalMinMm}–${l.focalMaxMm} mm`}</Spec>
        <Spec label="T-stop">{l.tStopMax ? `T${l.tStopMax}${l.tStopMin ? `–T${l.tStopMin}` : ''}` : '—'}</Spec>
        <Spec label="f-stop">{l.fStopMax ? `f/${l.fStopMax}${l.fStopMin ? `–f/${l.fStopMin}` : ''}` : '—'}</Spec>
        <Spec label="Close focus">{l.minFocusM ? `${l.minFocusM} m` : '—'}</Spec>
        <Spec label="Front diameter">{l.frontDiameterMm ? `${l.frontDiameterMm} mm` : '—'}</Spec>
        <Spec label="Mounts">{l.mounts.join(', ') || '—'}</Spec>
        <Spec label="Image circle">{l.imageCircleMm ? `${l.imageCircleMm} mm` : '—'}</Spec>
        <Spec label="Coverage">{dash(l.coverage)}</Spec>
        <Spec label="Squeeze">{l.anamorphicSqueeze > 1 ? `${l.anamorphicSqueeze}×` : 'Spherical'}</Spec>
        <Spec label="Focus rotation">{l.focusRotationDeg ? `${l.focusRotationDeg}°` : '—'}</Spec>
        <Spec label="Iris blades">{dash(l.irisBlades)}</Spec>
        <Spec label="Weight">{l.weightKg ? `${l.weightKg} kg` : '—'}</Spec>
        <Spec label="Distortion">{dash(l.distortion)}</Spec>
        <Spec label="Vignetting">{dash(l.vignetting)}</Spec>
      </div>
    </div>
  );
}

export function LensesPanel() {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [open, setOpen] = useState<string | null>(null);
  const scene = useScene();
  const activeLens = scene.activeCameraId ? (scene.objects[scene.activeCameraId] as { data?: { lensId?: string } })?.data?.lensId : null;
  const list = LENS_DATABASE.filter((l) => (cat === 'all' || l.category === cat) && (!q || `${l.manufacturer} ${l.series} ${l.productName} ${l.focalMinMm}`.toLowerCase().includes(q.toLowerCase())));
  const groups = new Map<string, Lens[]>();
  for (const l of list) {
    const k = `${l.manufacturer} ${l.series}`;
    groups.set(k, [...(groups.get(k) ?? []), l]);
  }
  const detail = open ? LENS_DATABASE.find((l) => l.id === open) : null;
  if (detail) return <LensDetail l={detail} onClose={() => setOpen(null)} />;
  return (
    <div className="space-y-2 p-2">
      <SearchField value={q} onChange={setQ} placeholder="Search lenses, series, focal…" />
      <Chips value={cat} onChange={setCat} items={[{ value: 'all', label: 'All' }, ...Object.entries(LENS_CATEGORY_LABELS).map(([value, label]) => ({ value, label }))]} />
      {Array.from(groups.entries()).map(([series, lenses]) => (
        <div key={series}>
          <div className="mb-1 flex items-center justify-between text-[11px] font-medium text-ink-300">
            <span>{series}</span>
            {lenses[0].verification.status === 'verified' ? <Badge tone="ok">Verified</Badge> : <Badge tone="warn">Pending</Badge>}
          </div>
          <div className="flex flex-wrap gap-1">
            {lenses.map((l) => (
              <button key={l.id} type="button" onClick={() => setOpen(l.id)} title={l.productName} className={cx('rounded border px-2 py-1 text-[11px]', activeLens === l.id ? 'border-accent/70 bg-accent/15 text-accent' : 'border-ink-700 bg-ink-800 hover:bg-ink-750')}>
                {l.focalMinMm === l.focalMaxMm ? `${l.focalMinMm}` : `${l.focalMinMm}-${l.focalMaxMm}`}
                <span className="text-ink-400"> T{l.tStopMax ?? l.fStopMax}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      {!list.length && <Empty>No lenses match.</Empty>}
    </div>
  );
}
