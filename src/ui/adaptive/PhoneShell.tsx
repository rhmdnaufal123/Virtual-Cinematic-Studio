import { useRef, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEditor, type ViewMode } from '@/app/store';
import { useTopInset } from '@/app/overlayInsets';
import { addCamera, captureShot, deleteSelection, duplicateSelection, focusSelection, toggleFocusView } from '@/app/actions';
import { Icon } from '../components/Icon';
import { Menu, type MenuItem } from '../components/Menu';
import { Button, cx } from '../components/ui';
import { HierarchyPanel } from '../panels/HierarchyPanel';
import { CharactersPanel, EnvironmentsPanel, LightingPanel, MaterialsPanel, PropsPanel, AnimationPanel } from '../panels/LibraryPanels';
import { CamerasPanel } from '../panels/CameraDbPanels';
import { AssetsPanel, OnlinePanel } from '../panels/AssetPanels';
import { Inspector } from '../inspector/Inspector';
import { Timeline } from '../timeline/Timeline';
import { CameraControlsBar } from '../camera/CameraControls';
import { SnapPopover } from '../viewport/ViewportToolbar';
import { overlayMenuItems } from '../layout/TopBar';
import { openSketchfabBrowser } from '../dialogs/SketchfabBrowser';
import { CameraWorkspacePanel, LightingWorkspacePanel, WS_PANELS, WsPanelContent, panelMeta } from './panels';
import { Sheet, SideSheet, SectionJump } from './Sheet';
import { DragHandle } from './TabletShell';
import { useWorkspace, type PhoneTab, type WsPanel } from './workspace';

/**
 * Phone studio: full-screen viewport, a compact tool strip, a floating camera strip, bottom
 * navigation (Scene · Assets · Camera · Lighting · Animation · More) and bottom sheets with
 * peek / half / full positions. In landscape the tools move to a side rail, the navigation to
 * the other side and sheets open beside the viewport. Rotating keeps the tab, the sheet, the
 * selection and the camera: all of it lives in stores, not in the components that move.
 */

export const PHONE_TABS: Array<{ id: PhoneTab; label: string; icon: string }> = [
  { id: 'scene', label: 'Scene', icon: 'hierarchy' },
  { id: 'assets', label: 'Assets', icon: 'folder' },
  { id: 'camera', label: 'Camera', icon: 'camera' },
  { id: 'lighting', label: 'Lighting', icon: 'light' },
  { id: 'animation', label: 'Animation', icon: 'timeline' },
  { id: 'more', label: 'More', icon: 'more' }
];

export const ASSET_CATS: Array<{ id: string; label: string }> = [
  { id: 'characters', label: 'Characters' },
  { id: 'props', label: 'Props' },
  { id: 'environments', label: 'Environments' },
  { id: 'locations', label: 'Locations' },
  { id: 'hdri', label: 'HDRI' },
  { id: 'textures', label: 'Textures' },
  { id: 'materials', label: 'Materials' },
  { id: 'lighting', label: 'Lighting' },
  { id: 'cameras', label: 'Cameras' },
  { id: 'online', label: 'Online' },
  { id: 'imported', label: 'My files' }
];

const VIEW_LABELS: Record<ViewMode, string> = { perspective: 'Perspective', camera: 'Camera', top: 'Top', front: 'Front', side: 'Side' };

function ToolBtn({ icon, label, active, disabled, onClick, testid, danger }: { icon: string; label: string; active?: boolean; disabled?: boolean; onClick: () => void; testid?: string; danger?: boolean }) {
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={active} disabled={disabled} onClick={onClick} data-testid={testid} className={cx('ib grid h-10 w-10 shrink-0 place-items-center rounded-lg disabled:opacity-35', active ? 'bg-accent text-ink-950' : danger ? 'text-red-300 active:bg-red-500/20' : 'text-ink-100 active:bg-ink-700')}>
      <Icon name={icon} size={18} />
    </button>
  );
}

/** Select · Move · Rotate · Scale · Snap · Undo · Redo · Delete · More (labels via title / aria-label). */
export function PhoneToolStrip({ vertical }: { vertical: boolean }) {
  const [mode, space, sel, canUndo, canRedo, viewMode, pip, precision, joysticks, focusView] = useEditor(useShallow((s) => [s.gizmoMode, s.gizmoSpace, s.selection.length, s.history.past.length > 0, s.history.future.length > 0, s.viewMode, s.pip, s.gizmoPrecision, s.ui.joysticks, s.ui.focusView, s.overlays] as const));
  const s = useEditor.getState();
  const cams = (() => {
    const sc = s.scene();
    return sc.order.map((id) => sc.objects[id]).filter((o) => o?.kind === 'camera');
  })();
  const more: MenuItem[] = [
    { heading: 'Transform' },
    { label: `Space: ${space === 'world' ? 'World' : 'Local'} (tap to switch)`, onClick: () => useEditor.setState((st) => void (st.gizmoSpace = st.gizmoSpace === 'world' ? 'local' : 'world')) },
    { label: 'Precision mode (1 cm · 1° steps)', checked: precision, onClick: () => useEditor.setState((st) => void (st.gizmoPrecision = !st.gizmoPrecision)) },
    { label: 'Frame selection', icon: 'focus', disabled: !sel, onClick: focusSelection },
    { label: 'Duplicate', icon: 'copy', disabled: !sel, onClick: duplicateSelection },
    { divider: true },
    { heading: 'View' },
    ...(Object.keys(VIEW_LABELS) as ViewMode[]).map((v) => ({ label: VIEW_LABELS[v], checked: viewMode === v, onClick: () => s.setViewMode(v) })),
    ...cams.map((c) => ({ label: `Look through ${c.name}`, icon: 'camera', onClick: () => (s.setActiveCamera(c.id), s.setViewMode('camera')) })),
    { label: 'New camera from view', icon: 'plus', onClick: () => addCamera({ fromView: true }) },
    { label: 'Camera preview (PiP)', checked: pip, onClick: () => useEditor.setState((st) => void (st.pip = !st.pip)) },
    { label: 'Capture storyboard shot', icon: 'storyboard', onClick: () => void captureShot() },
    { label: 'On-screen joysticks', checked: joysticks, onClick: () => s.setUi({ joysticks: !joysticks }) },
    { label: 'Arrange joysticks…', icon: 'move', onClick: () => (s.setUi({ joysticks: true }), useWorkspace.getState().setArranging(true)) },
    { label: 'Fullscreen viewport', checked: focusView, onClick: () => toggleFocusView() },
    { divider: true },
    { heading: 'Overlays & guides' },
    ...overlayMenuItems()
  ];
  return (
    <div role="toolbar" aria-label="Tools" aria-orientation={vertical ? 'vertical' : 'horizontal'} data-testid="phone-tools" data-joy-zone="tools" className={cx('phone-tools pointer-events-auto flex items-center gap-0.5 rounded-xl border border-ink-700 bg-ink-900/90 p-0.5 shadow-lg backdrop-blur', vertical ? 'grid grid-cols-2' : 'flex-row')}>
      <ToolBtn icon="cursor" label="Select" active={mode === 'select'} onClick={() => s.setGizmoMode('select')} testid="tool-select" />
      <ToolBtn icon="move" label="Move" active={mode === 'translate'} onClick={() => s.setGizmoMode('translate')} testid="tool-move" />
      <ToolBtn icon="rotate" label="Rotate" active={mode === 'rotate'} onClick={() => s.setGizmoMode('rotate')} testid="tool-rotate" />
      <ToolBtn icon="scale" label="Scale" active={mode === 'scale'} onClick={() => s.setGizmoMode('scale')} testid="tool-scale" />
      <SnapPopover placement={vertical ? 'side' : 'below'} />
      <ToolBtn icon="undo" label="Undo" disabled={!canUndo} onClick={s.undo} testid="tool-undo" />
      <ToolBtn icon="redo" label="Redo" disabled={!canRedo} onClick={s.redo} testid="tool-redo" />
      <ToolBtn icon="trash" label="Delete" danger disabled={!sel} onClick={() => (sel > 3 ? confirm(`Delete ${sel} objects?`) && deleteSelection() : deleteSelection())} testid="tool-delete" />
      <Menu title="More tools" testid="tool-more" align="right" placement={vertical ? 'side' : 'below'} trigger={<Icon name="more" size={18} />} items={more} />
    </div>
  );
}

/** Bottom navigation (portrait) / side rail (landscape). Tapping the open tab closes its sheet. */
export function PhoneNav({ vertical }: { vertical: boolean }) {
  const tab = useWorkspace((s) => s.phone.tab);
  const setPhone = useWorkspace((s) => s.setPhone);
  const selName = useEditor((s) => (s.selection.length === 1 ? s.scene().objects[s.selection[0]]?.name ?? null : null));
  return (
    <nav aria-label="Panels" data-testid="phone-nav" data-orientation={vertical ? 'vertical' : 'horizontal'} className={cx('relative z-50 flex shrink-0 border-ink-700 bg-ink-900', vertical ? 'w-[calc(64px+env(safe-area-inset-right))] flex-col justify-center gap-0.5 overflow-y-auto border-l py-1 pr-[env(safe-area-inset-right)]' : 'h-[calc(3.5rem+env(safe-area-inset-bottom))] items-stretch border-t pb-[env(safe-area-inset-bottom)]')}>
      {PHONE_TABS.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={tab === t.id}
          data-testid={`phone-tab-${t.id}`}
          onClick={() => setPhone(tab === t.id ? { tab: null } : { tab: t.id, snap: useWorkspace.getState().phone.snap === 'peek' ? 'half' : useWorkspace.getState().phone.snap })}
          className={cx('flex flex-col items-center justify-center gap-0.5 text-[10px] active:bg-ink-800', vertical ? 'min-h-[48px] w-full' : 'min-w-0 flex-1', tab === t.id ? 'text-accent' : 'text-ink-300')}
        >
          <Icon name={t.icon} size={19} />
          <span className="max-w-full truncate px-0.5">{t.id === 'scene' && selName ? 'Edit' : t.label}</span>
        </button>
      ))}
    </nav>
  );
}

function Seg<T extends string>({ value, onChange, items, testid }: { value: T; onChange: (v: T) => void; items: Array<{ value: T; label: string }>; testid?: string }) {
  return (
    <div className="mx-2 my-1.5 flex rounded-lg bg-ink-800 p-0.5" role="tablist" data-testid={testid}>
      {items.map((i) => (
        <button key={i.value} type="button" role="tab" aria-selected={value === i.value} onClick={() => onChange(i.value)} className={cx('min-h-[36px] flex-1 truncate rounded-md px-2 text-[12px]', value === i.value ? 'bg-ink-600 text-ink-50' : 'text-ink-300')}>
          {i.label}
        </button>
      ))}
    </div>
  );
}

function ChipRow({ value, onChange, items }: { value: string; onChange: (v: string) => void; items: Array<{ id: string; label: string }> }) {
  return (
    <div className="flex gap-1.5 overflow-x-auto px-2 py-1.5 [scrollbar-width:none]" data-testid="asset-chips">
      {items.map((c) => (
        <button key={c.id} type="button" aria-pressed={value === c.id} data-testid={`asset-cat-${c.id}`} onClick={() => onChange(c.id)} className={cx('chip min-h-[34px] shrink-0 rounded-full border px-3 text-[12px]', value === c.id ? 'border-accent bg-accent text-ink-950' : 'border-ink-600 bg-ink-800 text-ink-200')}>
          {c.label}
        </button>
      ))}
    </div>
  );
}

function AssetCategory({ cat }: { cat: string }): ReactNode {
  switch (cat) {
    case 'characters':
      return <CharactersPanel />;
    case 'props':
      return <PropsPanel />;
    case 'environments':
      return <EnvironmentsPanel />;
    case 'locations':
      return (
        <div className="space-y-2 p-3 text-[12px] text-ink-300">
          <p>Real locations and sets (rooms, streets, studios) from Sketchfab, with preview, licence and import options.</p>
          <Button variant="primary" onClick={() => openSketchfabBrowser('studio-room')}>
            Browse locations
          </Button>
        </div>
      );
    case 'hdri':
      return <OnlinePanel key="hdri" initialProvider="polyhaven" initialKind="hdri" />;
    case 'textures':
      return <OnlinePanel key="tex" initialProvider="polyhaven" initialKind="texture" />;
    case 'materials':
      return <MaterialsPanel />;
    case 'lighting':
      return <LightingPanel />;
    case 'cameras':
      return <CamerasPanel />;
    case 'online':
      return <OnlinePanel key="online" />;
    default:
      return <AssetsPanel />;
  }
}

function MoreContent() {
  const morePanel = useWorkspace((s) => s.phone.morePanel);
  const setPhone = useWorkspace((s) => s.setPhone);
  const setUi = useEditor((s) => s.setUi);
  if (morePanel) return <WsPanelContent panel={morePanel} />;
  const items: WsPanel[] = ['online', 'environment', 'materials', 'effects', 'shots', 'settings'];
  return (
    <div className="grid grid-cols-3 gap-2 p-2" data-testid="phone-more">
      {items.map((id) => {
        const m = panelMeta(id);
        return (
          <button key={id} type="button" data-testid={`more-${id}`} onClick={() => setPhone({ morePanel: id, snap: 'full' })} className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border border-ink-700 bg-ink-800 text-[11px] text-ink-200 active:bg-ink-700">
            <Icon name={m.icon} size={20} />
            {m.label}
          </button>
        );
      })}
      {(
        [
          ['render', 'Render', 'video'],
          ['graphics', 'Graphics', 'settings'],
          ['project', 'Projects', 'folder'],
          ['import', 'Import files', 'upload'],
          ['profile', 'Accounts', 'user'],
          ['shortcuts', 'Controls', 'help']
        ] as const
      ).map(([d, label, icon]) => (
        <button key={d} type="button" onClick={() => setUi({ dialog: d })} className="flex min-h-[72px] flex-col items-center justify-center gap-1 rounded-xl border border-ink-700 bg-ink-850 text-[11px] text-ink-300 active:bg-ink-700">
          <Icon name={icon} size={20} />
          {label}
        </button>
      ))}
    </div>
  );
}

/** The open tab's sheet (bottom sheet in portrait, side sheet in landscape). */
export function PhoneSheet({ landscape }: { landscape: boolean }) {
  const ws = useWorkspace((s) => s.phone);
  const setPhone = useWorkspace((s) => s.setPhone);
  const sel = useEditor((s) => s.selection);
  const selName = useEditor((s) => (s.selection.length === 1 ? s.scene().objects[s.selection[0]]?.name ?? 'Object' : s.selection.length > 1 ? `${s.selection.length} objects` : null));
  const body = useRef<HTMLDivElement>(null);
  // the Animation tab is a dock under the viewport (PhoneAnimDock), not a sheet over it
  if (!ws.tab || ws.tab === 'animation') return null;
  const close = () => setPhone({ tab: null });
  let title = PHONE_TABS.find((t) => t.id === ws.tab)!.label;
  let header: ReactNode = null;
  let actions: ReactNode = null;
  let content: ReactNode = null;
  let fill = false;
  switch (ws.tab) {
    case 'scene':
      header = <Seg testid="scene-seg" value={ws.sceneView} onChange={(v) => setPhone({ sceneView: v })} items={[{ value: 'objects', label: 'Objects' }, { value: 'inspector', label: selName ? `Inspector · ${selName}` : 'Scene settings' }]} />;
      content =
        ws.sceneView === 'objects' ? (
          <HierarchyPanel />
        ) : (
          <div ref={body}>
            <SectionJump key={sel.join(',')} root={() => body.current} />
            <Inspector />
          </div>
        );
      break;
    case 'assets':
      header = <ChipRow value={ws.assetCat} onChange={(v) => setPhone({ assetCat: v })} items={ASSET_CATS} />;
      actions = (
        <button type="button" data-testid="sheet-import" onClick={() => useEditor.getState().setUi({ dialog: 'import' })} className="ib flex h-8 items-center gap-1 rounded-md bg-accent px-2.5 text-[12px] font-semibold text-ink-950">
          <Icon name="upload" size={14} /> Import
        </button>
      );
      content = <AssetCategory cat={ws.assetCat} />;
      break;
    case 'camera':
      content = <CameraWorkspacePanel />;
      break;
    case 'lighting':
      content = <LightingWorkspacePanel />;
      break;
    case 'more':
      if (ws.morePanel) {
        title = panelMeta(ws.morePanel).label;
        actions = (
          <button type="button" className="ib flex h-8 items-center gap-1 rounded-md px-2 text-[12px] text-ink-200 active:bg-ink-700" onClick={() => setPhone({ morePanel: null })}>
            ‹ More
          </button>
        );
      }
      content = <MoreContent />;
      break;
  }
  const inner = fill ? <div className="h-full">{content}</div> : content;
  if (landscape)
    return (
      <SideSheet testid="phone-sheet" title={title} width="min(56%, 420px)" onClose={close} actions={actions} header={header}>
        {inner}
      </SideSheet>
    );
  return (
    <Sheet testid="phone-sheet" title={title} snap={ws.snap} onSnap={(snap) => setPhone({ snap })} onClose={close} actions={actions} header={header}>
      {inner}
    </Sheet>
  );
}

/**
 * Animation tab (portrait and landscape): a dock under the viewport instead of a sheet over it. The viewport
 * (and the camera view in it) shrinks to the room above, so nothing of the picture is hidden
 * while keys are set; the height is dragged on the handle and remembered.
 */
export function PhoneAnimDock({ autoH, maxH }: { autoH: number; maxH: number }) {
  const tab = useWorkspace((s) => s.phone.tab);
  const animH = useWorkspace((s) => s.phone.animH);
  const view = useWorkspace((s) => s.phone.animView);
  const setPhone = useWorkspace((s) => s.setPhone);
  if (tab !== 'animation') return null;
  const minH = 140;
  const h = Math.max(minH, Math.min(maxH, animH || autoH));
  const tabBtn = (v: 'timeline' | 'moves', label: string) => (
    <button type="button" role="tab" aria-selected={view === v} onClick={() => setPhone({ animView: v })} className={cx('h-7 truncate rounded-md px-2.5 text-[12px]', view === v ? 'bg-ink-600 text-ink-50' : 'text-ink-300')}>
      {label}
    </button>
  );
  return (
    <>
      <DragHandle horizontal label="Animation height" value={h} set={(v) => setPhone({ animH: Math.round(v) })} min={minH} max={maxH} dir={-1} />
      <section aria-label="Animation" data-testid="phone-anim-dock" className="flex shrink-0 flex-col bg-ink-900" style={{ height: h }}>
        <div className="flex h-9 shrink-0 items-center gap-2 border-b border-ink-700 pl-2 pr-1">
          <span className="text-[12px] font-semibold text-ink-100">Animation</span>
          <div className="flex min-w-0 rounded-lg bg-ink-800 p-0.5" role="tablist">
            {tabBtn('timeline', 'Timeline & keys')}
            {tabBtn('moves', 'Camera moves')}
          </div>
          <button type="button" aria-label="Close animation" title="Close" onClick={() => setPhone({ tab: null })} className="ib ml-auto grid h-8 w-8 place-items-center rounded-md text-ink-300 active:bg-ink-700" data-testid="anim-dock-close">
            <Icon name="x" size={16} />
          </button>
        </div>
        <div className={cx('min-h-0 flex-1', view === 'timeline' ? 'overflow-hidden' : 'overflow-y-auto')}>{view === 'timeline' ? <Timeline compact strip /> : <AnimationPanel />}</div>
      </section>
    </>
  );
}

/** Viewport overlays of the phone: tool strip (portrait) and the floating camera strip. */
export function PhoneViewportOverlay({ landscape }: { landscape: boolean }) {
  const camBar = useWorkspace((s) => s.phone.camBar);
  const setPhone = useWorkspace((s) => s.setPhone);
  const ref = useRef<HTMLDivElement>(null);
  useTopInset(ref);
  return (
    <div ref={ref} className="pointer-events-none absolute inset-x-1.5 top-1.5 z-20 flex flex-col items-start gap-1.5" data-testid="phone-overlay">
      {!landscape && <PhoneToolStrip vertical={false} />}
      <div className="flex max-w-full items-start gap-1" data-joy-zone="camera-bar">
        <button type="button" aria-expanded={camBar} title={camBar ? 'Hide camera controls' : 'Show camera controls'} onClick={() => setPhone({ camBar: !camBar })} className="pointer-events-auto grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-ink-700 bg-ink-900/90 text-ink-200 shadow-lg backdrop-blur" data-testid="cam-bar-toggle">
          <Icon name={camBar ? 'chevdown' : 'camera'} size={16} />
        </button>
        {camBar && (
          <div className="min-w-0 flex-1">
            <CameraControlsBar layout="phone" floating />
          </div>
        )}
      </div>
    </div>
  );
}

export { WS_PANELS };
