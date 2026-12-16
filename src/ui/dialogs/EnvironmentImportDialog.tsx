import { useEffect, useMemo, useState } from 'react';
import { useEditor } from '@/app/store';
import { engine } from '@/app/engineRef';
import { Storage } from '@/project/Storage';
import { parseGlb } from '@/assets/GlbWriter';
import { ENV_PRESETS, analyseEnvironment, partsForPreset, type EnvAnalysis, type EnvPreset, type PartRole } from '@/assets/EnvironmentAnalysis';
import { buildEnvironmentObjects, defaultSetup, environmentBakedReport, type EnvSetup } from '@/assets/EnvironmentImport';
import { BAKED_CLASS_LABELS, RELIGHT_MODE_LABELS, type BakedClass, type BakedReport, type RelightMode } from '@/lighting/EnvironmentRelight';
import { glbTextureSizes, reduceGlbTextures, textureGpuBytes, type TextureSizes } from '@/assets/GlbOptimizer';
import { storeReduced } from '@/assets/FullResolution';
import { formatBytes } from '@/assets/SketchfabCatalog';
import { deviceClass } from '@/engine/Engine';
import { Button, Modal, NumberField, Select, Toggle, cx } from '../components/ui';
import { LicenseInfo } from '../inspector/Inspector';

const ROLE_LABELS: Record<PartRole, string> = { floor: 'Floors', wall: 'Walls', ceiling: 'Ceilings', door: 'Doors', window: 'Windows', stairs: 'Stairs', architecture: 'Structure', furniture: 'Furniture', prop: 'Props' };

/** Texture cap suggested per device (iPad / phone GPU memory is shared with the system); 0 = none. */
export function suggestedTextureCap(): number {
  const c = deviceClass();
  return c === 'phone' ? 1024 : c === 'tablet' ? 2048 : 0;
}

/** Texture size choices: full resolution (the file as downloaded) first, the default. */
export const TEXTURE_SIZE_OPTIONS = [
  { value: '0', label: 'Full resolution (keep original)' },
  { value: '4096', label: '≤ 4096 px' },
  { value: '2048', label: '≤ 2048 px' },
  { value: '1024', label: '≤ 1024 px' },
  { value: '512', label: '≤ 512 px' }
];

/**
 * Import a stored model as an environment: preset (full / editable / static / architecture /
 * props), unit scale, ground level, centre, collision, locking, texture size. Shows what was
 * detected (parts by role, size, triangles) before anything is added.
 */
export function EnvironmentImportDialog() {
  const req = useEditor((s) => s.envImport);
  const meta = useEditor((s) => (req ? s.project.assets.find((a) => a.id === req.assetId) ?? null : null));
  const close = () => useEditor.getState().setEnvImport(null);
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [a, setA] = useState<EnvAnalysis | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [baked, setBaked] = useState<BakedReport | null>(null);
  const [setup, setSetup] = useState<EnvSetup | null>(null);
  // full resolution unless the user picks a cap (the device suggestion is shown, not applied)
  const [texCap, setTexCap] = useState(0);
  const [busy, setBusy] = useState<string | null>(null);
  const texInfo = useMemo<TextureSizes | null>(() => (bytes ? glbTextureSizes(bytes) : null), [bytes]);

  useEffect(() => {
    if (!req) return;
    let live = true;
    setBytes(null);
    setA(null);
    setErr(null);
    void (async () => {
      try {
        const blob = await Storage.getBlob(req.assetId);
        if (!blob) throw new Error('The asset file is not stored on this device.');
        const b = new Uint8Array(await blob.arrayBuffer());
        const json = parseGlb(b).json;
        const an = analyseEnvironment(json as never);
        if (!live) return;
        setBytes(b);
        setA(an);
        setBaked(environmentBakedReport(json, an));
        setSetup(defaultSetup(an, an.parts.length > 1 ? 'full' : 'static'));
      } catch (e) {
        if (live) setErr(`Can't read this model as an environment: ${(e as Error).message}`);
      }
    })();
    return () => void (live = false);
  }, [req]);

  const kept = useMemo(() => (a && setup ? partsForPreset(a, setup.preset) : []), [a, setup]);
  if (!req) return null;
  const size = a?.bounds && setup ? a.bounds.max.map((v, i) => (v - a.bounds!.min[i]) * setup.scale) : null;

  const run = async () => {
    if (!meta || !a || !setup || !bytes) return;
    try {
      if (texCap > 0) {
        setBusy('Reducing textures…');
        const rep = await reduceGlbTextures(bytes, texCap, (_p, label) => setBusy(label));
        if (rep.resized) {
          // the stored asset gets the smaller textures (every placement of it benefits); the
          // full-resolution original is kept (Assets panel → Restore full resolution)
          const { kept } = await storeReduced(meta.id, rep.bytes, texCap, rep.sizeAfter);
          engine()?.forgetAsset(meta.id);
          useEditor.getState().toast(`${rep.resized} texture(s) reduced to ≤ ${texCap}px: ${formatBytes(rep.sizeBefore)} → ${formatBytes(rep.sizeAfter)}, ${Math.round((1 - rep.pixelsAfter / Math.max(1, rep.pixelsBefore)) * 100)}% fewer texels${kept ? ' (full-resolution original kept)' : ''}`, 'info');
        }
      }
      setBusy('Adding parts…');
      const objs = buildEnvironmentObjects(meta, a, setup, [0, 0, 0], baked ?? undefined);
      const s = useEditor.getState();
      s.addObjects(objs);
      s.select([objs[0].id]);
      s.toast(`${meta.name}: ${objs.filter((o) => o.kind === 'model').length} part(s) added (${ENV_PRESETS.find((p) => p.id === setup.preset)!.label})`, 'success');
      close();
    } catch (e) {
      useEditor.getState().toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const set = (p: Partial<EnvSetup>) => setSetup((s) => (s ? { ...s, ...p } : s));
  return (
    <Modal
      title={`Import environment — ${meta?.name ?? ''}`}
      onClose={close}
      footer={
        <div className="flex justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!a || !!busy} onClick={() => void run()}>
            {busy ?? 'Import'}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-[12px]" data-testid="env-import-dialog">
        {meta && <LicenseInfo license={meta.license} />}
        {err && <div className="rounded bg-red-500/10 p-2 text-red-200">{err}</div>}
        {!a && !err && <div className="text-ink-400">Reading the model…</div>}
        {a && setup && (
          <>
            <div className="rounded-md bg-ink-900 p-2 text-[11px] text-ink-300">
              <div>
                {a.meshNodes} mesh node(s) · {a.triangles.toLocaleString()} triangles · {a.groups.length} group(s)
                {size && ` · ${size[0].toFixed(1)} × ${size[1].toFixed(1)} × ${size[2].toFixed(1)} m`}
              </div>
              <div className="mt-1 flex flex-wrap gap-1">
                {(Object.keys(ROLE_LABELS) as PartRole[])
                  .filter((r) => a.counts[r])
                  .map((r) => (
                    <span key={r} className="rounded bg-ink-800 px-1.5 py-0.5">
                      {ROLE_LABELS[r]} {a.counts[r]}
                    </span>
                  ))}
              </div>
              {a.skinned && <div className="mt-1 text-amber-300">Contains skinned (rigged) meshes: those parts show the whole model.</div>}
            </div>
            <div>
              <div className="mb-1 text-ink-300">Import as</div>
              <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
                {ENV_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    title={p.help}
                    data-testid={`env-preset-${p.id}`}
                    onClick={() => set({ preset: p.id as EnvPreset, lockArchitecture: p.id === 'full' })}
                    className={cx('rounded-md border px-2 py-1.5 text-left', setup.preset === p.id ? 'border-accent bg-accent/15' : 'border-ink-700 bg-ink-800 hover:bg-ink-700')}
                  >
                    <div className="font-medium">{p.label}</div>
                    <div className="text-[10px] text-ink-400">{p.id === 'static' ? '1 object' : `${partsForPreset(a, p.id as EnvPreset).length} parts`}</div>
                  </button>
                ))}
              </div>
              <div className="mt-1 text-[10px] text-ink-400">{ENV_PRESETS.find((p) => p.id === setup.preset)!.help}</div>
            </div>
            <div className="grid grid-cols-[130px_1fr] items-center gap-2">
              <span className="text-ink-300" title="Metres per model unit. Detected from the model's size">
                Scale (m / unit)
              </span>
              <div className="flex items-center gap-2">
                <NumberField value={setup.scale} min={0.0001} step={0.01} onChange={(v) => set({ scale: Math.max(0.0001, v) })} />
                <span className="text-[10px] text-ink-400">detected: {a.unitLabel}</span>
              </div>
              <span className="text-ink-300" title="Full resolution keeps the textures as downloaded. A cap downsizes embedded textures above it (saves GPU memory on iPad / phones); materials stay as they are and the original is kept">
                Texture size
              </span>
              <div data-testid="env-texture-size">
                <Select value={String(texCap)} onChange={(v) => setTexCap(Number(v))} options={TEXTURE_SIZE_OPTIONS} />
              </div>
            </div>
            <TextureSizeNote cap={texCap} maxSize={texInfo?.max ?? null} count={texInfo?.count ?? 0} sizes={texInfo?.sizes} />
            <BakedLightingChoice report={baked} mode={setup.lighting} onChange={(lighting) => set({ lighting })} />
            <div className="grid gap-1 sm:grid-cols-2">
              <Toggle label="Set ground level (floor at 0 m)" checked={setup.groundLevel} onChange={(v) => set({ groundLevel: v })} />
              <Toggle label="Centre at the scene origin" checked={setup.center} onChange={(v) => set({ center: v })} />
              <Toggle label="Generate collision (walls / furniture stop walk & fly)" checked={setup.collision} onChange={(v) => set({ collision: v })} />
              <Toggle label="Lock floors, walls and ceilings" checked={setup.lockArchitecture} onChange={(v) => set({ lockArchitecture: v })} />
            </div>
            <div className="text-[10px] leading-4 text-ink-400">
              {kept.length || setup.preset === 'static' ? '' : 'This preset keeps no parts of this model. '}
              Each part stays its own object sharing one copy of the meshes and textures. Floors, walls and ceilings become snap surfaces; detected roles appear as tags (env:floor, env:wall…).
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

/**
 * What the texture choice means for this file: the largest texture, estimated GPU memory at full
 * resolution and at the chosen cap, and this device's suggestion (shown, never applied for you).
 */
export function TextureSizeNote({ cap, maxSize, count, sizes }: { cap: number; maxSize: number | null; count: number; sizes?: Array<{ w: number; h: number }> }) {
  const suggest = suggestedTextureCap();
  const full = sizes ? textureGpuBytes(sizes, 0) : 0;
  const capped = sizes ? textureGpuBytes(sizes, cap) : 0;
  const heavy = suggest > 0 && (maxSize ?? 0) > suggest;
  return (
    <div className="text-[10px] leading-4 text-ink-400" data-testid="env-texture-note" data-max={maxSize ?? undefined}>
      {count ? (
        <>
          {count} embedded texture(s), largest {maxSize} px
          {full ? ` · ≈ ${formatBytes(full)} GPU memory at full resolution${cap > 0 && capped < full ? `, ≈ ${formatBytes(capped)} at ≤ ${cap} px` : ''}` : ''}.{' '}
        </>
      ) : (
        'No embedded textures whose size could be read. '
      )}
      {cap === 0 ? 'Textures are imported exactly as downloaded (full resolution). ' : 'The reduced copy replaces the stored file; the full-resolution original is kept (Assets → Restore full resolution). '}
      {heavy && cap === 0 && <span className="text-amber-300">On this device ≤ {suggest} px is suggested: very large textures use a lot of shared memory and can make the browser reload the page. </span>}
    </div>
  );
}

const MODE_HELP: Record<RelightMode, string> = {
  scene: "Lit by this scene's sun, sky, GI and lights; baked light is switched off (textures kept), the file's own lights off. Characters and props cast shadows on it.",
  preserve: 'The look as authored: baked light kept, the scene does not light it again (no double light or shadows). The file’s own lights stay on.',
  hybrid: 'Baked light at a chosen strength plus scene lighting for the rest (adjust in the Inspector → Relighting).'
};

/** Detected baked lighting and the relighting mode (import dialog). */
export function BakedLightingChoice({ report, mode, onChange }: { report: BakedReport | null; mode: RelightMode; onChange: (m: RelightMode) => void }) {
  return (
    <div className="space-y-1" data-testid="env-lighting-choice">
      <div className="text-ink-300">Lighting</div>
      {report && (
        <div className={cx('rounded p-1.5 text-[11px]', report.verdict === 'baked' ? 'bg-amber-500/10 text-amber-200' : 'bg-ink-900 text-ink-300')} data-testid="env-baked-report" data-verdict={report.verdict}>
          {report.verdict === 'baked' ? 'Baked lighting detected.' : report.verdict === 'possible' ? 'Possible baked lighting.' : 'No baked lighting found — standard PBR materials.'}
          <div className="mt-0.5 flex flex-wrap gap-1">
            {(Object.keys(report.counts) as BakedClass[])
              .filter((c) => report.counts[c] && c !== 'lit')
              .map((c) => (
                <span key={c} className="rounded bg-ink-800 px-1.5 py-0.5 text-ink-200">
                  {BAKED_CLASS_LABELS[c]} {report.counts[c]}
                </span>
              ))}
            {report.punctualLights > 0 && <span className="rounded bg-ink-800 px-1.5 py-0.5 text-ink-200">Lights in file {report.punctualLights}</span>}
          </div>
        </div>
      )}
      <div className="grid grid-cols-3 gap-1">
        {(Object.keys(RELIGHT_MODE_LABELS) as RelightMode[]).map((m) => (
          <button key={m} type="button" data-testid={`env-lighting-${m}`} aria-pressed={mode === m} onClick={() => onChange(m)} className={cx('rounded-md border px-2 py-1.5 text-left', mode === m ? 'border-accent bg-accent/15' : 'border-ink-700 bg-ink-800 hover:bg-ink-700')}>
            <div className="font-medium">{RELIGHT_MODE_LABELS[m]}</div>
          </button>
        ))}
      </div>
      <div className="text-[10px] leading-4 text-ink-400">{MODE_HELP[mode]} Nothing is deleted: switch at any time in the Inspector.</div>
    </div>
  );
}
