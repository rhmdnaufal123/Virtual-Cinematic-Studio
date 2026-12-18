import { useRef, useState } from 'react';
import { pickerAccept } from '@/platform/Android';
import { useEditor } from '@/app/store';
import { downloadBlob } from '@/project/FileSave';
import { Button, Modal, Row, Select, Slider, Toggle, cx } from '../components/ui';
import { Icon } from '../components/Icon';
import { layoutOverride, setLayoutOverride, useLayoutInfo, type LayoutOverride } from '../adaptive/layoutMode';
import { ACCENTS, CAMERA_BAR_GROUPS, DEFAULT_UI_CUSTOM, PRESENTATIONS, SCALE_MAX, SCALE_MIN, THEMES, useUiCustom, type ThemeId } from '../adaptive/uiCustom';

const PRES_ICON: Record<LayoutOverride, string> = { auto: 'sparkles', desktop: 'monitor', tablet: 'tablet', phone: 'phone' };
const MODE_LABEL = { desktop: 'Desktop', 'tablet-landscape': 'Tablet · landscape', 'tablet-portrait': 'Tablet · portrait', 'phone-landscape': 'Phone · landscape', 'phone-portrait': 'Phone · portrait' } as const;

function Group({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return (
    <section className="space-y-2 border-b border-ink-700 px-4 py-3 last:border-b-0">
      <div>
        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-ink-300">{title}</h3>
        {hint && <p className="text-[11px] leading-4 text-ink-400">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

/**
 * Customize UI: switch the interface by hand and arrange it the way you like. Everything here is
 * interface only, kept on this device: the scene, the selection, the camera and the project are
 * never changed, and nothing records an undo step.
 */
export function CustomizeUiDialog() {
  const close = () => useEditor.getState().setUi({ dialog: null });
  const info = useLayoutInfo();
  const density = useEditor((s) => s.ui.density);
  const setUi = useEditor((s) => s.setUi);
  const { custom: c, presets, set, toggleGroup, reset, savePreset, applyPreset, deletePreset, exportJson, importJson } = useUiCustom();
  const [name, setName] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const pres = layoutOverride();
  const custom = !ACCENTS.some((a) => a.hex === c.accent);
  return (
    <Modal title="Customize UI" onClose={close} wide>
      <div className="grid max-h-[calc(var(--app-vh,100vh)-8rem)] overflow-y-auto md:grid-cols-2" data-testid="customize-ui">
        <div className="md:border-r md:border-ink-700">
          <Group title="Interface layout" hint={`In use: ${MODE_LABEL[info.mode]} · ${info.width}×${info.height}. Switching never changes the scene, the selection or the camera.`}>
            <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Interface layout">
              {PRESENTATIONS.map((p) => (
                <button
                  key={p.value}
                  type="button"
                  role="radio"
                  aria-checked={pres === p.value}
                  onClick={() => setLayoutOverride(p.value)}
                  className={cx('flex items-start gap-2 rounded-lg border p-2 text-left', pres === p.value ? 'border-accent bg-accent/10' : 'border-ink-600 bg-ink-800 hover:border-ink-500')}
                  data-testid={`ui-pres-${p.value}`}
                >
                  <Icon name={PRES_ICON[p.value]} size={18} className={pres === p.value ? 'text-accent' : 'text-ink-300'} />
                  <span>
                    <span className="block text-[12px] font-semibold">{p.label}</span>
                    <span className="block text-[10px] leading-3.5 text-ink-400">{p.hint}</span>
                  </span>
                </button>
              ))}
            </div>
            {pres === 'desktop' && info.width < 900 && <p className="text-[11px] text-amber-300">This window is {info.width} px wide: the desktop layout overlays its panels below ~1000 px.</p>}
            <Row label="Control size">
              <Select
                value={density}
                onChange={(v) => setUi({ density: v })}
                options={[
                  { value: 'auto', label: 'Auto (finger-sized on touch)' },
                  { value: 'touch', label: 'Touch (44 px)' },
                  { value: 'compact', label: 'Compact (more viewport)' }
                ]}
              />
            </Row>
          </Group>
          <Group title="Theme">
            <div className="grid grid-cols-3 gap-1.5">
              {(Object.keys(THEMES) as ThemeId[]).map((t) => {
                const ink = THEMES[t].ink ?? { '950': '#07080a', '850': '#101318', '700': '#212731', '200': '#b9c2cf' };
                return (
                  <button key={t} type="button" aria-pressed={c.theme === t} onClick={() => set({ theme: t })} className={cx('rounded-lg border p-1.5 text-left', c.theme === t ? 'border-accent' : 'border-ink-600 hover:border-ink-500')} data-testid={`ui-theme-${t}`}>
                    <span className="mb-1 flex h-8 overflow-hidden rounded" aria-hidden>
                      <span className="flex-1" style={{ background: ink['950'] }} />
                      <span className="flex-1" style={{ background: ink['850'] }} />
                      <span className="flex-1" style={{ background: ink['700'] }} />
                      <span className="w-2" style={{ background: c.accent }} />
                    </span>
                    <span className="block text-[11px] leading-3.5">{THEMES[t].label}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex flex-wrap items-center gap-1.5" role="radiogroup" aria-label="Accent colour">
              {ACCENTS.map((a) => (
                <button key={a.hex} type="button" role="radio" aria-checked={c.accent === a.hex} title={a.label} onClick={() => set({ accent: a.hex })} className={cx('h-7 w-7 rounded-full border-2', c.accent === a.hex ? 'border-ink-100' : 'border-transparent')} style={{ background: a.hex }} data-testid={`ui-accent-${a.label.toLowerCase()}`} />
              ))}
              <label className={cx('flex h-7 items-center gap-1 rounded-full border-2 px-2 text-[11px]', custom ? 'border-ink-100' : 'border-ink-600')} title="Custom accent colour">
                <input type="color" value={c.accent} onChange={(e) => set({ accent: e.target.value })} className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0" data-testid="ui-accent-custom" />
                Custom
              </label>
            </div>
          </Group>
          <Group title="Size" hint="Scales the top bar, Camera Controls, the library, the inspector and the timeline (the viewport keeps its own resolution).">
            <Row label="Panel scale">
              <Slider value={c.scale} min={SCALE_MIN} max={SCALE_MAX} step={0.05} onChange={(v) => set({ scale: v })} precision={2} unit="×" />
            </Row>
          </Group>
        </div>
        <div>
          <Group title="Desktop arrangement" hint={info.platform === 'desktop' ? undefined : 'Applies when the desktop layout is in use.'}>
            <Toggle label="Mirror: library on the right, inspector on the left" checked={c.mirror} onChange={(v) => set({ mirror: v })} />
            <Row label="Library width">
              <div className="flex items-center gap-1">
                <Slider value={c.leftW ?? (density === 'compact' ? 248 : 300)} min={220} max={560} step={10} precision={0} unit=" px" onChange={(v) => set({ leftW: v })} />
                <Button size="sm" variant="ghost" onClick={() => set({ leftW: null })} disabled={c.leftW === null} title="Default width">
                  ↺
                </Button>
              </div>
            </Row>
            <Row label="Inspector width">
              <div className="flex items-center gap-1">
                <Slider value={c.rightW ?? (density === 'compact' ? 280 : 330)} min={240} max={600} step={10} precision={0} unit=" px" onChange={(v) => set({ rightW: v })} />
                <Button size="sm" variant="ghost" onClick={() => set({ rightW: null })} disabled={c.rightW === null} title="Default width">
                  ↺
                </Button>
              </div>
            </Row>
            <p className="text-[10px] text-ink-400">You can also drag the inner edge of the library or the inspector.</p>
          </Group>
          <Group title="Show / hide">
            <Toggle label="Camera Controls bar (desktop)" checked={c.cameraBar} onChange={(v) => set({ cameraBar: v })} />
            <Toggle label="Viewport toolbar (transform tools, view modes)" checked={c.viewportToolbar} onChange={(v) => set({ viewportToolbar: v })} />
            <div className="rounded border border-ink-700 p-2" data-testid="ui-cc-groups">
              <div className="mb-1 text-[11px] text-ink-300">Camera Controls buttons</div>
              {CAMERA_BAR_GROUPS.map((g) => (
                <Toggle key={g.id} label={g.label} checked={!c.hiddenGroups.includes(g.id)} onChange={(v) => toggleGroup(g.id, v)} />
              ))}
            </div>
          </Group>
          <Group title="My UI presets" hint="A preset keeps all of the above plus the layout and control size.">
            <form
              className="flex gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const p = savePreset(name);
                if (p) {
                  setMsg(`Saved “${p.name}”`);
                  setName('');
                }
              }}
            >
              <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Preset name, e.g. Editing" maxLength={40} className="min-w-0 flex-1 rounded border border-ink-600 bg-ink-900 px-2 py-1 text-[12px]" data-testid="ui-preset-name" />
              <Button size="sm" variant="primary" type="submit" disabled={!name.trim()} data-testid="ui-preset-save">
                Save
              </Button>
            </form>
            {presets.length === 0 ? (
              <p className="text-[11px] text-ink-400">No presets yet.</p>
            ) : (
              <ul className="space-y-1" data-testid="ui-preset-list">
                {presets.map((p) => (
                  <li key={p.id} className="flex items-center gap-1 rounded border border-ink-700 px-2 py-1 text-[12px]">
                    <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: p.custom.accent }} />
                    <span className="min-w-0 flex-1 truncate">
                      {p.name} <span className="text-[10px] text-ink-400">· {p.presentation} · {THEMES[p.custom.theme].label.split(' ')[0]}</span>
                    </span>
                    <Button size="sm" onClick={() => (applyPreset(p.id), setMsg(`Applied “${p.name}”`))}>
                      Apply
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => confirm(`Delete the UI preset “${p.name}”?`) && deletePreset(p.id)} title="Delete preset">
                      <Icon name="trash" size={13} />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-1">
              <Button size="sm" onClick={() => downloadBlob(new Blob([exportJson()], { type: 'application/json' }), 'vcs-ui.json')} data-testid="ui-export">
                <Icon name="download" size={13} /> Export UI file
              </Button>
              <Button size="sm" onClick={() => fileRef.current?.click()} data-testid="ui-import">
                <Icon name="upload" size={13} /> Import UI file
              </Button>
              <input
                ref={fileRef}
                type="file"
                accept={pickerAccept('application/json,.json')}
                hidden
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f) return;
                  try {
                    const r = importJson(await f.text());
                    setMsg(`Imported the UI${r.presets ? ` and ${r.presets} preset(s)` : ''}`);
                  } catch (err) {
                    setMsg((err as Error).message);
                  }
                }}
              />
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  if (!confirm('Reset the interface to the default look and layout? Presets and the scene are kept.')) return;
                  reset();
                  setLayoutOverride('auto');
                  setUi({ density: 'auto' });
                  setMsg('Interface reset to default');
                }}
                data-testid="ui-reset"
                disabled={JSON.stringify(c) === JSON.stringify(DEFAULT_UI_CUSTOM) && pres === 'auto' && density === 'auto'}
              >
                Reset to default
              </Button>
            </div>
            {msg && (
              <p className="text-[11px] text-ink-200" role="status" data-testid="ui-msg">
                {msg}
              </p>
            )}
          </Group>
        </div>
      </div>
    </Modal>
  );
}
