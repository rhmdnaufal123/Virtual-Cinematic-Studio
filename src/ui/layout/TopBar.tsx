import { useShallow } from 'zustand/react/shallow';
import { LayoutSwitcher, layoutMenuItems } from '../adaptive/LayoutSwitcher';
import { useEditor, type Overlays } from '@/app/store';
import { addCamera, addGroup, deleteSelection, duplicateSelection, focusSelection, captureShot, toggleFocusView } from '@/app/actions';
import { saveSelectionAsPrefab } from '@/app/prefabs';
import { saveProject, exportProjectJson, exportProjectZip } from '@/project/ProjectIO';
import { quickScreenshot } from '@/export/Exporters';
import { Menu, type MenuItem } from '../components/Menu';
import { Icon } from '../components/Icon';
import { openSketchfabBrowser } from '../dialogs/SketchfabBrowser';
import { IconButton, cx } from '../components/ui';

const OVERLAY_LABELS: Array<[keyof Overlays, string]> = [
  ['grid', 'Grid'],
  ['axes', 'Axes gizmo'],
  ['thirds', 'Rule of thirds'],
  ['goldenRatio', 'Golden ratio'],
  ['goldenSpiral', 'Golden spiral'],
  ['symmetry', 'Symmetry'],
  ['crosshair', 'Center cross'],
  ['horizon', 'Horizon line'],
  ['safeFrame', 'Safe frame'],
  ['actionSafe', 'Action safe (93%)'],
  ['titleSafe', 'Title safe (90%)'],
  ['letterbox', 'Opaque letterbox'],
  ['frustums', 'Camera frustums'],
  ['lightHelpers', 'Light helpers'],
  ['cameraPath', 'Motion paths'],
  ['focusPlane', 'Focus plane / DOF'],
  ['focusPeaking', 'Focus peaking (camera view)'],
  ['zebras', 'Zebras 95% (camera view)'],
  ['exposureMeter', 'Exposure meter (camera view)'],
  ['meterMini', 'Viewfinder meter scale (camera view)'],
  ['histogram', 'Histogram (camera view)'],
  ['falseColor', 'False color (camera view)'],
  ['clipWarning', 'Highlight clip warning (camera view)'],
  ['stats', 'Performance stats']
];

/**
 * Overlay toggles. The click reads the live state: a menu built from an older snapshot (its host
 * not re-rendered since) used to write the same value on every tap, so an overlay could not be
 * switched back. Hosts must also subscribe to `overlays` so the check marks follow.
 */
export function overlayMenuItems(): MenuItem[] {
  const s = useEditor.getState();
  return OVERLAY_LABELS.map(([k, label]) => ({
    label,
    checked: s.overlays[k],
    keepOpen: true,
    onClick: () => {
      const st = useEditor.getState();
      st.setOverlay(k, !st.overlays[k]);
    }
  }));
}

function buildMenus() {
  const s = useEditor.getState();
  const ui = s.ui;
  const dialog = (d: NonNullable<typeof ui.dialog>) => s.setUi({ dialog: d });
  const file: MenuItem[] = [
    { label: 'New project…', icon: 'plus', onClick: () => dialog('templates') },
    { label: 'Open / manage projects…', icon: 'folder', onClick: () => dialog('project') },
    { divider: true },
    { label: 'Save', icon: 'save', shortcut: 'Ctrl+S', onClick: () => void saveProject() },
    { label: 'Save as version…', onClick: () => void saveProject(prompt('Version label', `Version ${new Date().toLocaleString()}`) ?? undefined) },
    { divider: true },
    { label: 'Import files…', icon: 'upload', shortcut: 'Ctrl+I', onClick: () => dialog('import') },
    { label: 'Export project (.json)', icon: 'download', onClick: exportProjectJson },
    { label: 'Export project + assets (.zip)', icon: 'download', onClick: () => void exportProjectZip() },
    { divider: true },
    { label: 'Render preview (final quality frame)', icon: 'image', onClick: () => dialog('renderPreview') },
    { label: 'Render image / video…', icon: 'video', shortcut: 'Ctrl+R', onClick: () => dialog('render') },
    { label: 'Quick screenshot (PNG)', icon: 'image', shortcut: 'F12', onClick: () => void quickScreenshot() }
  ];
  const edit: MenuItem[] = [
    { label: 'Undo', icon: 'undo', shortcut: 'Ctrl+Z', disabled: !s.history.past.length, onClick: s.undo },
    { label: 'Redo', icon: 'redo', shortcut: 'Ctrl+Y', disabled: !s.history.future.length, onClick: s.redo },
    { divider: true },
    { label: 'Duplicate', icon: 'copy', shortcut: 'Ctrl+D', disabled: !s.selection.length, onClick: duplicateSelection },
    { label: 'Delete', icon: 'trash', shortcut: 'Del', disabled: !s.selection.length, onClick: deleteSelection },
    { label: 'Group', icon: 'group', shortcut: 'Ctrl+G', onClick: addGroup },
    { label: 'Save selection as prefab…', icon: 'box', disabled: !s.selection.length, onClick: () => { const n = prompt('Prefab name', ''); if (n !== null) saveSelectionAsPrefab(n); } },
    { label: 'Select all', shortcut: 'Ctrl+A', onClick: () => s.select(s.scene().order) },
    { label: 'Deselect', shortcut: 'Esc', onClick: () => s.select([]) },
    { label: 'Frame selection', icon: 'focus', shortcut: 'F', onClick: focusSelection }
  ];
  const interfaceItems: MenuItem[] = [
    { divider: true },
    { heading: 'Interface' },
    { label: 'Auto (touch-sized on touch screens)', checked: ui.density === 'auto', onClick: () => s.setUi({ density: 'auto' }) },
    { label: 'Touch (44 px controls)', checked: ui.density === 'touch', onClick: () => s.setUi({ density: 'touch' }) },
    { label: 'Compact (more viewport)', checked: ui.density === 'compact', onClick: () => s.setUi({ density: 'compact' }) },
    { divider: true },
    ...layoutMenuItems()
  ];
  const view: MenuItem[] = [
    { heading: 'Viewport' },
    ...(['perspective', 'camera', 'top', 'front', 'side'] as const).map((v, i) => ({ label: v === 'camera' ? 'Active camera' : v[0].toUpperCase() + v.slice(1), shortcut: `Num${[5, 0, 7, 1, 3][i]}`, checked: s.viewMode === v, onClick: () => s.setViewMode(v) })),
    { label: 'Multi-view (4 tiles)', checked: s.multiView, onClick: () => useEditor.setState((st) => void (st.multiView = !st.multiView)) },
    { label: 'Camera preview (PIP)', checked: s.pip, onClick: () => useEditor.setState((st) => void (st.pip = !st.pip)) },
    { divider: true },
    { heading: 'Overlays & guides' },
    ...overlayMenuItems(),
    { divider: true },
    { heading: 'Panels' },
    { label: 'Left panel', checked: ui.leftOpen, onClick: () => s.setUi({ leftOpen: !ui.leftOpen }) },
    { label: 'Inspector', checked: ui.rightOpen, onClick: () => s.setUi({ rightOpen: !ui.rightOpen }) },
    { label: 'Timeline', checked: ui.timelineOpen, onClick: () => s.setUi({ timelineOpen: !ui.timelineOpen }) },
    { label: 'Storyboard', checked: ui.storyboardOpen, onClick: () => s.setUi({ storyboardOpen: !ui.storyboardOpen }) },
    { label: 'On-screen joysticks', checked: ui.joysticks, onClick: () => s.setUi({ joysticks: !ui.joysticks }) },
    { label: 'Performance Monitor', checked: !!ui.perfMonitor, onClick: () => s.setUi({ perfMonitor: !ui.perfMonitor }) },
    { label: 'Fullscreen viewport', shortcut: 'Shift+F', checked: ui.focusView, onClick: () => toggleFocusView() },
    ...interfaceItems
  ];
  const add: MenuItem[] = [
    { label: 'Camera from current view', icon: 'camera', shortcut: 'Ctrl+Shift+C', onClick: () => addCamera({ fromView: true }) },
    { label: 'Character…', icon: 'user', onClick: () => s.setUi({ leftPanel: 'characters', leftOpen: true }) },
    { label: 'Prop…', icon: 'box', onClick: () => s.setUi({ leftPanel: 'props', leftOpen: true }) },
    { label: 'Light…', icon: 'light', onClick: () => s.setUi({ leftPanel: 'lighting', leftOpen: true }) },
    { label: 'Environment…', icon: 'globe', onClick: () => s.setUi({ leftPanel: 'environments', leftOpen: true }) },
    { label: 'Location / set from Sketchfab…', icon: 'globe', onClick: () => openSketchfabBrowser('studio-room') },
    { label: 'Empty group', icon: 'group', onClick: addGroup },
    { divider: true },
    { label: 'Storyboard shot from active camera', icon: 'storyboard', shortcut: 'Ctrl+Shift+S', onClick: () => void captureShot() }
  ];
  const file2: MenuItem[] = [{ divider: true }, { label: 'Project settings…', icon: 'settings', onClick: () => dialog('projectSettings') }, { label: 'Profile & accounts…', icon: 'user', onClick: () => dialog('profile') }];
  const help: MenuItem[] = [
    { label: 'Welcome & templates', onClick: () => dialog('welcome') },
    { label: 'Keyboard & touch controls', shortcut: '?', onClick: () => dialog('shortcuts') },
    { label: 'Graphics settings', onClick: () => dialog('graphics') },
    { label: 'About & credits', onClick: () => dialog('about') }
  ];

  return { s, ui, dialog, file, edit, interfaceItems, view, add, file2, help };
}

/** The app menu (File · Edit · Add · View · Help) behind one button — tablet / phone top bars and the phone's landscape tool column. */
export function MainMenu({ placement = 'below', label }: { placement?: 'below' | 'side'; label?: string }) {
  useEditor(useShallow((st) => [st.ui, st.history.past.length, st.history.future.length, st.selection.length]));
  const { file, file2, edit, add, interfaceItems, help, ui } = buildMenus();
  return (
    <Menu
      trigger={<Icon name="menu" size={18} />}
      title={label ?? 'Menu'}
      testid="main-menu"
      placement={placement}
      items={[{ heading: 'File' }, ...file, ...file2, { divider: true }, { heading: 'Edit' }, ...edit.slice(0, 2), { divider: true }, { heading: 'Add' }, ...add, { divider: true }, { heading: 'View' }, { label: 'Fullscreen viewport', checked: ui.focusView, onClick: () => toggleFocusView() }, ...interfaceItems, { divider: true }, { heading: 'Help' }, ...help]}
    />
  );
}

/**
 * Top bar. `phone`: project name, save status, undo / redo and the menu only (the phone's tools
 * live in its tool strip and bottom navigation). Subscribes only to what it shows, so playback
 * (the frame counter) does not re-render it.
 */
export function TopBar({ compact, phone = false }: { compact: boolean; phone?: boolean }) {
  useEditor(useShallow((st) => [st.ui, st.history.past.length, st.history.future.length, st.selection.length, st.viewMode, st.multiView, st.pip, st.overlays, st.project.name, st.scene().name, st.dirty, st.lastSavedAt, st.playback.playing]));
  const { s, ui, dialog, file, edit, view, add, file2, help } = buildMenus();
  return (
    <header data-testid="topbar" data-variant={phone ? 'phone' : compact ? 'compact' : 'full'} className="topbar ui-scale flex h-11 shrink-0 items-center gap-1 border-b border-ink-700 bg-ink-900 px-2">
      <div className="mr-1 flex items-center gap-2 pr-1">
        <div className="grid h-7 w-7 place-items-center rounded-md bg-gradient-to-br from-accent to-orange-600 text-ink-950">
          <Icon name="film" size={16} strokeWidth={2.2} />
        </div>
        {!compact && <span className="hidden text-[13px] font-semibold tracking-tight xl:inline">Virtual Cinematic Studio</span>}
      </div>
      {compact ? (
        <MainMenu />
      ) : (
        <nav className="flex items-center">
          <Menu trigger="File" items={[...file, ...file2]} />
          <Menu trigger="Edit" items={edit} />
          <Menu trigger="View" items={view} />
          <Menu trigger="Add" items={add} />
          <Menu trigger="Help" items={help} />
        </nav>
      )}
      <div className="mx-2 flex min-w-0 flex-1 items-center justify-center gap-2">
        <button type="button" onClick={() => dialog('project')} className="ib truncate rounded px-2 py-1 text-[12px] text-ink-200 hover:bg-ink-800" title="Project manager">
          {s.project.name}
          <span className="text-ink-400"> / {s.scene().name}</span>
        </button>
        <span className={cx('h-1.5 w-1.5 shrink-0 rounded-full', s.dirty ? 'bg-amber-400' : 'bg-emerald-400')} title={s.dirty ? 'Unsaved changes (autosaves every 30 s)' : s.lastSavedAt ? `Saved ${new Date(s.lastSavedAt).toLocaleTimeString()}` : 'Saved'} />
      </div>
      <div className="flex items-center gap-0.5">
        <IconButton icon="undo" title="Undo (Ctrl+Z)" disabled={!s.history.past.length} onClick={s.undo} />
        <IconButton icon="redo" title="Redo (Ctrl+Y)" disabled={!s.history.future.length} onClick={s.redo} />
        {!compact && <IconButton icon="save" title="Save (Ctrl+S)" onClick={() => void saveProject()} />}
        {!phone && <span className="mx-1 h-5 w-px bg-ink-700" />}
        {!phone && <IconButton icon={s.playback.playing ? 'pause' : 'play'} title={s.playback.playing ? 'Pause (Space)' : 'Play (Space)'} active={s.playback.playing} onClick={() => s.setPlaying(!s.playback.playing)} />}
        {!compact && <IconButton icon="image" title="Screenshot — 1080p PNG from the active camera (F12)" onClick={() => void quickScreenshot()} />}
        {!compact && <IconButton icon="eye" title="Render preview — one frame at final quality" onClick={() => dialog('renderPreview')} />}
        {!phone && (
          <>
            <span className="mx-1 h-5 w-px bg-ink-700" />
            <IconButton icon="storyboard" title="Storyboard" active={ui.storyboardOpen} onClick={() => s.setUi({ storyboardOpen: !ui.storyboardOpen })} />
            <IconButton icon="settings" title="Graphics settings" onClick={() => dialog('graphics')} />
            {!compact && <IconButton icon="layout" title="Project settings" onClick={() => dialog('projectSettings')} />}
            <IconButton icon="user" title="Profile & accounts" onClick={() => dialog('profile')} />
          </>
        )}
        <LayoutSwitcher compact={compact} />
        <button type="button" onClick={() => dialog('render')} className="ib ml-1 flex h-8 items-center gap-1.5 rounded-md bg-accent px-2.5 text-[12px] font-semibold text-ink-950 hover:bg-accent-600" title="Render image / video (Ctrl+R)">
          <Icon name="video" size={14} />
          {!compact && 'Render'}
        </button>
      </div>
    </header>
  );
}
