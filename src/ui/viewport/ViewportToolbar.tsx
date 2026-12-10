import { useEditor, SPEED_VALUES, type SpeedPreset, type ViewMode } from '@/app/store';
import { addCamera, captureShot, focusSelection, snapSelection, toggleFocusView, type SnapAction } from '@/app/actions';
import { Menu } from '../components/Menu';
import { Icon } from '../components/Icon';
import { Button, IconButton, NumberField, Slider, Toggle, cx } from '../components/ui';
import { overlayMenuItems } from '../layout/TopBar';

const VIEW_LABELS: Record<ViewMode, string> = { perspective: 'Perspective', camera: 'Camera', top: 'Top', front: 'Front', side: 'Side' };

/** Floating tool strip over the viewport: transform tools, snapping, view mode, overlays, navigation. */
export function ViewportToolbar({ compact }: { compact: boolean }) {
  const s = useEditor();
  const mode = s.gizmoMode;
  const scene = s.scene();
  const cams = scene.order.map((id) => scene.objects[id]).filter((o) => o?.kind === 'camera');
  return (
    <div className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-wrap items-start justify-between gap-2">
      <div className="pointer-events-auto flex flex-wrap items-center gap-0.5 rounded-lg border border-ink-700 bg-ink-900/90 p-0.5 shadow-lg backdrop-blur">
        <IconButton icon="cursor" title="Select (Q)" active={mode === 'select'} onClick={() => s.setGizmoMode('select')} />
        <IconButton icon="move" title="Move (W)" active={mode === 'translate'} onClick={() => s.setGizmoMode('translate')} />
        <IconButton icon="rotate" title="Rotate (E)" active={mode === 'rotate'} onClick={() => s.setGizmoMode('rotate')} />
        <IconButton icon="scale" title="Scale (R)" active={mode === 'scale'} onClick={() => s.setGizmoMode('scale')} />
        <button type="button" title="Gizmo space (world / local)" onClick={() => useEditor.setState((st) => void (st.gizmoSpace = st.gizmoSpace === 'world' ? 'local' : 'world'))} className="ib h-8 rounded-md px-1.5 text-[10px] font-semibold uppercase text-ink-300 hover:bg-ink-700">
          {s.gizmoSpace}
        </button>
        <div className="mx-0.5 h-5 w-px bg-ink-700" />
        <SnapPopover />
        {!compact && <IconButton icon="focus" title="Frame selection (F)" onClick={focusSelection} />}
      </div>

      <div className="pointer-events-auto flex flex-wrap items-center gap-0.5 rounded-lg border border-ink-700 bg-ink-900/90 p-0.5 shadow-lg backdrop-blur">
        <Menu
          title="View mode"
          trigger={
            <>
              <Icon name={s.viewMode === 'camera' ? 'camera' : 'layout'} size={15} />
              <span className={cx('text-[12px]', compact && 'sr-only')}>{VIEW_LABELS[s.viewMode]}</span>
              <Icon name="chevdown" size={12} />
            </>
          }
          items={[
            ...(Object.keys(VIEW_LABELS) as ViewMode[]).map((v) => ({ label: VIEW_LABELS[v], checked: s.viewMode === v, onClick: () => s.setViewMode(v) })),
            { divider: true as const },
            { heading: 'Look through camera' },
            ...cams.map((c) => ({ label: c.name, checked: scene.activeCameraId === c.id && s.viewMode === 'camera', onClick: () => (s.setActiveCamera(c.id), s.setViewMode('camera')) })),
            { label: 'New camera from view', icon: 'plus', onClick: () => addCamera({ fromView: true }) },
            { divider: true as const },
            { heading: 'Shading (viewport only)' },
            ...(
              [
                ['lit', 'Lit'],
                ['clay', 'Clay (lighting check)'],
                ['wireframe', 'Wireframe']
              ] as const
            ).map(([v, label]) => ({ label, checked: s.shading === v, onClick: () => useEditor.setState({ shading: v }) }))
          ]}
        />
        <Menu title="Overlays & guides" trigger={<Icon name="grid" size={16} />} items={overlayMenuItems()} align="right" />
        <IconButton icon="pip" title="Camera preview (PIP)" active={s.pip} onClick={() => useEditor.setState((st) => void (st.pip = !st.pip))} />
        {!compact && <IconButton icon="layout" title="Multi-view" active={s.multiView} onClick={() => useEditor.setState((st) => void (st.multiView = !st.multiView))} />}
        <NavPopover />
        <IconButton icon="storyboard" title="Capture storyboard shot (Ctrl+Shift+S)" onClick={() => void captureShot()} />
        {!compact && <IconButton icon={s.ui.focusView ? 'minimize' : 'maximize'} title={s.ui.focusView ? 'Exit fullscreen viewport (Shift+F)' : 'Fullscreen viewport (Shift+F)'} active={s.ui.focusView} onClick={() => toggleFocusView()} />}
      </div>
    </div>
  );
}

function Popover({ icon, title, children, active, align = 'left' }: { icon: string; title: string; children: React.ReactNode; active?: boolean; align?: 'left' | 'right' }) {
  return (
    <details className="group relative">
      <summary title={title} className={cx('ib grid h-8 min-w-8 cursor-pointer list-none place-items-center rounded-md hover:bg-ink-700', active ? 'text-accent' : 'text-ink-200')}>
        <Icon name={icon} size={16} />
      </summary>
      <div className={cx('absolute top-full z-50 mt-1 max-h-[70vh] w-64 space-y-2 overflow-y-auto rounded-lg border border-ink-600 bg-ink-850 p-3 text-[12px] shadow-2xl', align === 'right' ? 'right-0' : 'left-0')}>{children}</div>
    </details>
  );
}

/** One-shot snaps of the selection (also in the inspector; J = floor, Shift+J = surface). */
export function SnapButtons() {
  const has = useEditor((s) => s.selection.length > 0);
  const items: Array<[SnapAction, string, string]> = [
    ['floor', 'Floor', 'Rest the bottom of the object (feet, stand base, legs) on the floor or terrain — J'],
    ['surface', 'Surface', 'Rest it on whatever is directly below: a table, a stage or the floor — Shift+J'],
    ['object', 'Object', 'Rest it on top of the object below (not the floor)'],
    ['wall', 'Wall', 'Push it against the nearest wall and turn it to face away from the wall'],
    ['ceiling', 'Ceiling', 'Raise it until its top touches the ceiling'],
    ['grid', 'Grid', 'Round the X / Z position to the move step']
  ];
  return (
    <div>
      <div className="mb-1 text-ink-300">Snap selection to</div>
      <div className="grid grid-cols-3 gap-1" data-testid="snap-buttons">
        {items.map(([m, label, title]) => (
          <Button key={m} size="sm" disabled={!has} title={title} onClick={() => snapSelection(m)}>
            {label}
          </Button>
        ))}
      </div>
    </div>
  );
}

function SnapPopover() {
  const snap = useEditor((s) => s.snap);
  const setSnap = useEditor((s) => s.setSnap);
  return (
    <Popover icon="magnet" title="Snapping" active={snap.grid || snap.surface}>
      <div className="font-semibold text-ink-200">Snapping</div>
      <Toggle label="Grid / increment snap (hold Ctrl while dragging)" checked={snap.grid} onChange={(v) => setSnap({ grid: v })} />
      <label className="grid grid-cols-[90px_1fr] items-center gap-2">
        <span className="text-ink-300">Move step</span>
        <NumberField value={snap.gridSize} min={0.01} step={0.05} unit="m" onChange={(v) => setSnap({ gridSize: Math.max(0.01, v) })} />
      </label>
      <label className="grid grid-cols-[90px_1fr] items-center gap-2">
        <span className="text-ink-300">Rotate step</span>
        <NumberField value={snap.angle} min={1} step={1} unit="°" onChange={(v) => setSnap({ angle: Math.max(1, v) })} />
      </label>
      <label className="grid grid-cols-[90px_1fr] items-center gap-2">
        <span className="text-ink-300">Scale step</span>
        <NumberField value={snap.scale} min={0.01} step={0.05} onChange={(v) => setSnap({ scale: Math.max(0.01, v) })} />
      </label>
      <Toggle label="Auto-snap to surface after moving (rests the object's real shape on what is below)" checked={snap.surface} onChange={(v) => setSnap({ surface: v })} />
      <SnapButtons />
    </Popover>
  );
}

function NavPopover() {
  const nav = useEditor((s) => s.nav);
  const setNav = useEditor((s) => s.setNav);
  const viewMode = useEditor((s) => s.viewMode);
  return (
    <Popover icon="joystick" title="Navigation settings" active={nav.pilotCamera} align="right">
      <div className="font-semibold text-ink-200">Navigation</div>
      <div className="grid grid-cols-2 gap-1">
        {(['fly', 'orbit'] as const).map((m) => (
          <button key={m} type="button" onClick={() => setNav({ mode: m })} className={cx('chip rounded px-2 py-1 capitalize', nav.mode === m ? 'bg-accent text-ink-950' : 'bg-ink-800 hover:bg-ink-700')}>
            {m}
          </button>
        ))}
      </div>
      <div className="text-ink-300">Speed</div>
      <div className="grid grid-cols-3 gap-1">
        {(['very-slow', 'slow', 'normal', 'fast', 'very-fast', 'custom'] as SpeedPreset[]).map((p) => (
          <button key={p} type="button" onClick={() => setNav({ speed: p })} className={cx('chip rounded px-1 py-1 text-[11px] capitalize', nav.speed === p ? 'bg-accent text-ink-950' : 'bg-ink-800 hover:bg-ink-700')} title={p !== 'custom' ? `${SPEED_VALUES[p]} m/s` : 'Custom speed'}>
            {p.replace('-', ' ')}
          </button>
        ))}
      </div>
      {nav.speed === 'custom' && <NumberField value={nav.customSpeed} min={0.05} step={0.5} unit="m/s" onChange={(v) => setNav({ customSpeed: Math.max(0.05, v) })} />}
      <label className="block text-ink-300">
        Look sensitivity H
        <Slider value={nav.sensitivityH} min={0.1} max={3} onChange={(v) => setNav({ sensitivityH: v })} />
      </label>
      <label className="block text-ink-300">
        Look sensitivity V
        <Slider value={nav.sensitivityV} min={0.1} max={3} onChange={(v) => setNav({ sensitivityV: v })} />
      </label>
      <label className="block text-ink-300">
        Smoothing
        <Slider value={nav.smoothing} min={0} max={0.95} onChange={(v) => setNav({ smoothing: v })} />
      </label>
      <Toggle label="Invert Y" checked={nav.invertY} onChange={(v) => setNav({ invertY: v })} />
      <Toggle label="Collision with set & props" checked={nav.collision} onChange={(v) => setNav({ collision: v })} />
      <Toggle label={`Pilot the active camera${viewMode === 'camera' ? '' : ' (in camera view)'}`} checked={nav.pilotCamera} onChange={(v) => setNav({ pilotCamera: v })} />
      <p className="text-[10px] leading-4 text-ink-400">RMB + WASD/QE fly · MMB pan · Alt+LMB orbit · wheel dolly · Shift fast · Ctrl slow. Touch: drag look, pinch dolly, two-finger pan.</p>
    </Popover>
  );
}
