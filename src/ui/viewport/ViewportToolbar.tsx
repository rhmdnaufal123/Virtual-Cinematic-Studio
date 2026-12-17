import { useEffect, useRef } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEditor, SPEED_VALUES, type SnapModeId, type SpeedPreset, type ViewMode } from '@/app/store';
import { ALIGN_MODES, FEATURE_MODES, SNAP_MODE_LABELS, TARGET_MODES, normaliseModes } from '@/engine/SurfaceSnap';
import { addCamera, captureShot, focusSelection, snapSelection, toggleFocusView, type SnapAction } from '@/app/actions';
import { Menu } from '../components/Menu';
import { Icon } from '../components/Icon';
import { Button, IconButton, NumberField, Slider, Toggle, cx } from '../components/ui';
import { overlayMenuItems } from '../layout/TopBar';

const VIEW_LABELS: Record<ViewMode, string> = { perspective: 'Perspective', camera: 'Camera', top: 'Top', front: 'Front', side: 'Side' };

/** Floating tool strip over the viewport: transform tools, snapping, view mode, overlays, navigation. */
export function ViewportToolbar({ compact }: { compact: boolean }) {
  // only what the strip shows (not the playhead), so playback does not re-render it every frame
  useEditor(useShallow((st) => [st.gizmoMode, st.gizmoSpace, st.viewMode, st.shading, st.pip, st.multiView, st.ui.focusView, st.overlays, st.scene().activeCameraId, st.scene().order, st.scene().objects]));
  const s = useEditor.getState();
  const mode = s.gizmoMode;
  const scene = s.scene();
  const cams = scene.order.map((id) => scene.objects[id]).filter((o) => o?.kind === 'camera');
  // its bottom edge (px from the viewport top) as --vp-tb: the camera strip below starts there
  // instead of at a fixed offset that the toolbar overlapped when it wrapped or was scaled up
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const host = el?.parentElement;
    if (!el || !host) return;
    const root = document.documentElement;
    const measure = () => root.style.setProperty('--vp-tb', `${Math.round(el.getBoundingClientRect().bottom - host.getBoundingClientRect().top)}px`);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    ro.observe(host);
    measure();
    return () => {
      ro.disconnect();
      root.style.removeProperty('--vp-tb');
    };
  }, []);
  return (
    <div ref={ref} className="pointer-events-none absolute inset-x-2 top-2 z-10 flex flex-wrap items-start justify-between gap-2" data-testid="viewport-toolbar">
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

export type PopoverPlacement = 'below' | 'side';

function Popover({ icon, title, children, active, align = 'left', placement = 'below' }: { icon: string; title: string; children: React.ReactNode; active?: boolean; align?: 'left' | 'right'; placement?: PopoverPlacement }) {
  return (
    <details className="group relative">
      <summary title={title} className={cx('ib grid h-8 min-w-8 cursor-pointer list-none place-items-center rounded-md hover:bg-ink-700', active ? 'text-accent' : 'text-ink-200')}>
        <Icon name={icon} size={16} />
      </summary>
      <div className={cx('absolute z-50 max-h-[70vh] w-64 max-w-[calc(100vw-1rem)] space-y-2 overflow-y-auto rounded-lg border border-ink-600 bg-ink-850 p-3 text-[12px] shadow-2xl', placement === 'side' ? 'left-full top-0 ml-1 max-h-[calc(var(--app-vh,100vh)-4rem)]' : cx('top-full mt-1', align === 'right' ? 'right-0' : 'left-0'))}>{children}</div>
    </details>
  );
}

/** One-shot snaps of the selection (also in the inspector; J = floor, Shift+J = surface). */
export function SnapButtons() {
  const has = useEditor((s) => s.selection.length > 0);
  const items: Array<[SnapAction, string, string]> = [
    ['floor', 'Floor', 'Rest the bottom of the object (feet, stand base, legs) on the floor or terrain — J'],
    ['surface', 'Surface', 'Rest it on whatever is directly below: a table, a shelf, a stage or the floor — Shift+J'],
    ['object', 'Object', 'Rest it on top of the object below (not the floor)'],
    ['wall', 'Wall', 'Back against the nearest wall (within 8 m, or the snap distance if larger), facing out of it'],
    ['ceiling', 'Ceiling', 'Hang it from the ceiling above by its top / mounting point'],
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

const SNAP_MODE_HELP: Record<SnapModeId, string> = {
  auto: 'Auto: reads the surface (floor, wall, ceiling, table, shelf…) and turns the object to suit it: upright on floors and tables, back against walls, hung from ceilings',
  surface: 'Surface: lies flat on any face, following its normal (slopes, angled faces)',
  floor: 'Only floors and terrain (passes through tables and props)',
  wall: 'Only walls',
  ceiling: 'Only ceilings',
  object: 'Only other objects (tables, shelves, props…)',
  vertex: 'Pull the contact to the nearest corner of the face under the pointer',
  edge: 'Pull the contact to the nearest edge of the face under the pointer',
  center: 'Pull the contact to the centre of the part under the pointer',
  grid: 'Round the contact to the move step on the surface'
};

function ModeChip({ m, on, toggle }: { m: SnapModeId; on: boolean; toggle: (m: SnapModeId) => void }) {
  return (
    <button type="button" title={SNAP_MODE_HELP[m]} aria-pressed={on} data-testid={`snap-mode-${m}`} onClick={() => toggle(m)} className={cx('chip rounded px-1.5 py-1 text-[11px]', on ? 'bg-accent text-ink-950' : 'bg-ink-800 hover:bg-ink-700')}>
      {SNAP_MODE_LABELS[m]}
    </button>
  );
}

export function SnapPopover({ placement }: { placement?: PopoverPlacement } = {}) {
  const snap = useEditor((s) => s.snap);
  const setSnap = useEditor((s) => s.setSnap);
  const toggle = (m: SnapModeId) => {
    const has = snap.modes.includes(m);
    const next = ALIGN_MODES.includes(m) ? [...snap.modes.filter((x) => !ALIGN_MODES.includes(x)), m] : has ? snap.modes.filter((x) => x !== m) : [...snap.modes, m];
    setSnap({ modes: normaliseModes(next as never, m) as SnapModeId[] });
  };
  const row = 'grid grid-cols-[104px_1fr] items-center gap-2';
  return (
    <Popover icon="magnet" title="Snapping" active={snap.grid || snap.surface} placement={placement}>
      <div className="font-semibold text-ink-200">Snapping</div>
      <Toggle label="Surface snap while moving (places the object on what the pointer / finger is over)" checked={snap.surface} onChange={(v) => setSnap({ surface: v })} />
      <div className="text-ink-300">Mode</div>
      <div className="grid grid-cols-2 gap-1">
        {ALIGN_MODES.map((m) => (
          <ModeChip key={m} m={m as SnapModeId} on={snap.modes.includes(m as SnapModeId)} toggle={toggle} />
        ))}
      </div>
      <div className="text-ink-300">Only snap to <span className="text-ink-500">(none = any surface)</span></div>
      <div className="grid grid-cols-4 gap-1">
        {TARGET_MODES.map((m) => (
          <ModeChip key={m} m={m as SnapModeId} on={snap.modes.includes(m as SnapModeId)} toggle={toggle} />
        ))}
      </div>
      <div className="text-ink-300">Point</div>
      <div className="grid grid-cols-4 gap-1">
        {FEATURE_MODES.map((m) => (
          <ModeChip key={m} m={m as SnapModeId} on={snap.modes.includes(m as SnapModeId)} toggle={toggle} />
        ))}
      </div>
      <label className={row} title="Furthest the snapped spot may be from where the gizmo would put the object; further = shown red and not applied. Snap → Wall searches at least 8 m">
        <span className="text-ink-300">Snap distance</span>
        <NumberField value={snap.distance} min={0.1} step={0.5} unit="m" onChange={(v) => setSnap({ distance: Math.max(0.1, v) })} />
      </label>
      <label className={row} title="Gap kept between the contact point and the surface (negative sinks it in)">
        <span className="text-ink-300">Position offset</span>
        <NumberField value={snap.offset} step={0.005} unit="m" onChange={(v) => setSnap({ offset: v })} />
      </label>
      <label className={row} title="Low = sticky: holds a surface a little past its edge (no flicker between a table edge and the floor). High = switches surfaces at once; also widens vertex / edge pull">
        <span className="text-ink-300">Sensitivity</span>
        <Slider value={snap.sensitivity} min={0} max={1} step={0.05} onChange={(v) => setSnap({ sensitivity: v })} />
      </label>
      <Toggle label="Rotation alignment (face out of walls, hang from ceilings)" checked={snap.alignRotation} onChange={(v) => setSnap({ alignRotation: v })} />
      <Toggle label="Surface normal alignment (tilt with slopes and angled faces)" checked={snap.alignNormal} onChange={(v) => setSnap({ alignNormal: v })} />
      <div className="mt-1 border-t border-ink-800 pt-1 font-semibold text-ink-200">Increments</div>
      <Toggle label="Grid / increment snap for the gizmo (hold Ctrl while dragging)" checked={snap.grid} onChange={(v) => setSnap({ grid: v })} />
      <label className={row}>
        <span className="text-ink-300">Position step</span>
        <NumberField value={snap.gridSize} min={0.01} step={0.05} unit="m" onChange={(v) => setSnap({ gridSize: Math.max(0.01, v) })} />
      </label>
      <label className={row}>
        <span className="text-ink-300">Rotation step</span>
        <NumberField value={snap.angle} min={1} step={1} unit="°" onChange={(v) => setSnap({ angle: Math.max(1, v) })} />
      </label>
      <label className={row}>
        <span className="text-ink-300">Scale step</span>
        <NumberField value={snap.scale} min={0.01} step={0.05} onChange={(v) => setSnap({ scale: Math.max(0.01, v) })} />
      </label>
      <SnapButtons />
    </Popover>
  );
}

export function NavPopover({ placement }: { placement?: PopoverPlacement } = {}) {
  const nav = useEditor((s) => s.nav);
  const setNav = useEditor((s) => s.setNav);
  const viewMode = useEditor((s) => s.viewMode);
  return (
    <Popover icon="joystick" title="Navigation settings" active={nav.pilotCamera} align="right" placement={placement}>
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
