import { useShallow } from 'zustand/react/shallow';
import { placePrefab } from './prefabs';
import { useEffect, useRef, useState } from 'react';
import { installHint, requestPersistentStorage } from './pwa';
import { Viewport } from '@/ui/viewport/Viewport';
import { ViewportToolbar } from '@/ui/viewport/ViewportToolbar';
import { ViewportContextMenu } from '@/ui/viewport/ContextMenu';
import { MainMenu, TopBar } from '@/ui/layout/TopBar';
import { LeftSidebar, SideResize } from '@/ui/layout/LeftSidebar';
import { Toasts } from '@/ui/layout/Toasts';
import { SaveCard } from '@/ui/layout/SaveCard';
import { ImportQueue } from '@/ui/layout/ImportQueue';
import { Inspector } from '@/ui/inspector/Inspector';
import { Timeline } from '@/ui/timeline/Timeline';
import { useLayoutInfo } from '@/ui/adaptive/layoutMode';
import { useWorkspace } from '@/ui/adaptive/workspace';
import { applyUiCustom, bindDensity, useUiCustom } from '@/ui/adaptive/uiCustom';
import { openInspector } from '@/ui/adaptive/routing';
import { PhoneAnimDock, PhoneNav, PhoneSheet, PhoneToolStrip, PhoneViewportOverlay } from '@/ui/adaptive/PhoneShell';
import { FloatingInspector, TabletLeftDock, TabletRail, TabletRightDock, TabletSheet, TabletTimelineDock, TabletViewportOverlay } from '@/ui/adaptive/TabletShell';
import { Storyboard } from '@/ui/storyboard/Storyboard';
import { Dialogs } from '@/ui/dialogs/Dialogs';
import { ModelPreviewDialog } from '@/ui/dialogs/ModelPreview';
import { Joysticks } from '@/ui/mobile/Joysticks';
import { CameraControlsBar } from '@/ui/camera/CameraControls';
import { Icon } from '@/ui/components/Icon';
import { IconButton, cx } from '@/ui/components/ui';
import { loadUiPrefs, touchUi, useEditor } from './store';
import { useShortcuts } from './shortcuts';
import { addCamera, addCharacter, addLight, addProp, focusSelection, toggleFocusView } from './actions';
import { restoreLastProject, startAutosave } from '@/project/ProjectIO';
import { PROJECT_TEMPLATES } from '@/project/Templates';
import { AudioManager } from '@/audio/AudioManager';
import type { Vec3T } from '@/project/types';

// this device's interface look (theme, accent, panel scale) before the first paint; UI presets
// carry the control size, which lives in the editor store
applyUiCustom(useUiCustom.getState().custom);
bindDensity({ get: () => useEditor.getState().ui.density, set: (d) => useEditor.getState().setUi({ density: d }) });

/** Save status (phone landscape tool column): amber = unsaved changes, green = saved. */
function SaveDot() {
  const dirty = useEditor((s) => s.dirty);
  return <span className={cx('h-2 w-2 rounded-full', dirty ? 'bg-amber-400' : 'bg-emerald-400')} title={dirty ? 'Unsaved changes (autosaves)' : 'Saved'} aria-label={dirty ? 'Unsaved changes' : 'Saved'} data-testid="save-status" />;
}

/** Drag handle that resizes the bottom dock (timeline / storyboard). */
function ResizeHandle() {
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      title="Drag to resize"
      className="h-1.5 shrink-0 cursor-row-resize touch-none bg-ink-800 hover:bg-accent/50"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const y0 = e.clientY;
        const h0 = useEditor.getState().ui.timelineHeight;
        const move = (ev: PointerEvent) => useEditor.getState().setUi({ timelineHeight: Math.max(120, Math.min(window.innerHeight * 0.7, h0 + (y0 - ev.clientY))) });
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    />
  );
}

/**
 * One application core, three presentations: the desktop workstation (library column, viewport,
 * inspector, timeline dock), the tablet studio (TabletShell) and the phone studio (PhoneShell),
 * chosen by the adaptive layout engine from the screen size, orientation and pointer. The tree
 * keeps <main> (and so the viewport and its PlayCanvas canvas) in the same place in every mode:
 * rotating or resizing re-arranges panels around it without remounting the engine, and no scene
 * data changes with the layout.
 */
export function App() {
  const ui = useEditor((s) => s.ui);
  const info = useLayoutInfo();
  const platform = info.platform;
  const landscape = info.orientation === 'landscape';
  const desktop = platform === 'desktop';
  const tablet = platform === 'tablet';
  const phone = platform === 'phone';
  const touch = touchUi(ui.density) || info.touch;
  // desktop: the library / inspector dock beside the viewport when there is room, else overlay
  const dock = !desktop || info.width >= 1000;
  const setUi = useEditor((s) => s.setUi);
  const uc = useUiCustom((s) => s.custom);
  const setUc = useUiCustom((s) => s.set);
  const tws = useWorkspace(useShallow((s) => ({ left: s.tablet.left, right: s.tablet.right, inspectorAs: s.tablet.inspectorAs })));
  const [ready, setReady] = useState(false);
  useShortcuts();

  // touch presentations get the finger-sized gizmo (UI state only; nothing in the scene changes)
  useEffect(() => {
    useEditor.setState({ gizmoTouch: !desktop || info.touch });
    useWorkspace.getState().markPlatform(platform);
  }, [desktop, info.touch, platform]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      const restored = await restoreLastProject();
      if (!alive) return;
      const s = useEditor.getState();
      if (!restored) {
        s.loadProject(PROJECT_TEMPLATES.find((t) => t.id === 'interview')!.build());
        s.setUi({ dialog: 'welcome' });
      } else s.setUi({ dialog: null });
      // this device's panel layout from last time; panels that would cover the viewport start closed
      const w = window.innerWidth;
      useEditor.setState((st) => {
        Object.assign(st.ui, loadUiPrefs(), { focusView: false });
        if (w < 1000) Object.assign(st.ui, { leftOpen: false, rightOpen: false });
      });
      setReady(true);
      startAutosave();
      AudioManager.init();
      void requestPersistentStorage();
      const hint = installHint();
      if (hint) s.toast(hint, 'info', 12000);
    })();
    return () => {
      alive = false;
    };
  }, []);

  // desktop overlay panels (narrow windows): one at a time, the one opened last wins
  const prevOpen = useRef({ left: ui.leftOpen, right: ui.rightOpen, dock });
  useEffect(() => {
    const p = prevOpen.current;
    prevOpen.current = { left: ui.leftOpen, right: ui.rightOpen, dock };
    if (!desktop || dock || !ui.leftOpen || !ui.rightOpen) return;
    if (p.dock || (ui.leftOpen && !p.left)) setUi({ rightOpen: false });
    else setUi({ leftOpen: false });
  }, [desktop, dock, ui.leftOpen, ui.rightOpen, setUi]);

  // drops from library cards onto the viewport
  useEffect(() => {
    const onDrop = (e: Event) => {
      const { payload, point } = (e as CustomEvent<{ payload: { type: string; id: string }; point: Vec3T | null }>).detail;
      if (payload.type === 'character') addCharacter(payload.id, point);
      else if (payload.type === 'prop') addProp(payload.id, point);
      else if (payload.type === 'light') addLight(payload.id, point);
      else if (payload.type === 'camera') addCamera({ bodyId: payload.id });
      else if (payload.type === 'prefab') placePrefab(payload.id, point);
    };
    // double tap / double click on an object: frame it and open its inspector (where this layout shows it)
    const onDouble = (e: Event) => {
      if (!(e as CustomEvent<{ id: string | null }>).detail.id) return;
      focusSelection();
      openInspector();
    };
    window.addEventListener('vcs:drop-item', onDrop);
    window.addEventListener('vcs:double-tap', onDouble);
    return () => {
      window.removeEventListener('vcs:drop-item', onDrop);
      window.removeEventListener('vcs:double-tap', onDouble);
    };
  }, []);

  if (!ready)
    return (
      <div className="grid h-full place-items-center text-ink-400">
        <div className="flex items-center gap-2">
          <Icon name="film" size={18} className="animate-pulse text-accent" /> Loading studio…
        </div>
      </div>
    );

  const compactUi = ui.density === 'compact';
  const focus = ui.focusView;
  const bottomOpen = desktop && !focus && (ui.timelineOpen || ui.storyboardOpen);
  // docked panel widths: narrower in compact mode so the viewport keeps its room
  const leftW = uc.leftW ?? (compactUi ? 248 : 300);
  const rightW = uc.rightW ?? (compactUi ? 280 : 330);
  // Customize UI: mirrored desktop (library right, inspector left)
  const mirror = desktop && uc.mirror;
  const inspectorAside = desktop && !focus && ui.rightOpen && (
    <aside style={{ width: rightW }} className={cx('ui-scale flex shrink-0 flex-col border-ink-700 bg-ink-850', mirror ? 'border-r' : 'border-l', dock ? 'relative' : cx('absolute bottom-0 top-0 z-30 shadow-2xl', mirror ? 'left-0' : 'right-0'))} aria-label="Inspector" data-testid="inspector-panel" data-side={mirror ? 'left' : 'right'}>
      {dock && <SideResize edge={mirror ? 'right' : 'left'} width={rightW} onWidth={(w) => setUc({ rightW: w })} min={240} max={600} />}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-ink-700 px-3">
        <span className="text-[12px] font-semibold">Inspector</span>
        <IconButton icon="x" size={14} title="Close inspector (N)" onClick={() => setUi({ rightOpen: false })} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <Inspector />
      </div>
    </aside>
  );
  const library = desktop && !focus && <LeftSidebar overlay={!dock} width={leftW} side={mirror ? 'right' : 'left'} onWidth={(w) => setUc({ leftW: w })} />;
  // tablet docks never squeeze the viewport below ~55 % of the width
  // (both docks open: each gets at most a quarter of what is left, so the viewport keeps ~half the width)
  const bothDocks = tablet && landscape && !!tws.left && tws.right && tws.inspectorAs === 'side';
  const dockMax = bothDocks ? Math.max(240, Math.round((info.width * 0.5 - 56) / 2)) : Math.max(260, Math.round(info.width * 0.36));

  return (
    <div className={cx('flex h-full flex-col overflow-hidden', !(phone && landscape) && 'pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]', desktop && 'pb-[env(safe-area-inset-bottom)]', touch && 'touch-ui', compactUi && 'compact-ui')} data-layout={platform} data-mode={info.mode} data-dock={dock ? 'docked' : 'overlay'}>
      {!focus && !(phone && landscape) && <TopBar compact={!desktop || compactUi} phone={phone} />}
      {desktop && uc.cameraBar && <CameraControlsBar layout="desktop" />}
      <div className="relative flex min-h-0 flex-1">
        {mirror ? inspectorAside : library}
        {tablet && !focus && <TabletRail portrait={!landscape} />}
        {tablet && !focus && landscape && <TabletLeftDock maxW={dockMax} />}
        {phone && landscape && !focus && (
          <div className="flex w-[calc(92px+env(safe-area-inset-left))] shrink-0 flex-col items-center gap-1 overflow-y-auto border-r border-ink-700 bg-ink-900 py-1 pl-[env(safe-area-inset-left)]" data-testid="phone-side-tools">
            <div className="flex items-center gap-1">
              <MainMenu placement="side" />
              <SaveDot />
            </div>
            <PhoneToolStrip vertical />
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
        <main className="relative min-h-0 min-w-0 flex-1">
          <Viewport onReady={(e) => e.autoExposeCameras()} />
          {!phone && uc.viewportToolbar && <ViewportToolbar compact={!desktop || compactUi} />}
          {ui.joysticks && <Joysticks />}
          {tablet && !focus && <TabletViewportOverlay />}
          {phone && !focus && <PhoneViewportOverlay landscape={landscape} />}
          {tablet && !focus && landscape && <FloatingInspector />}
          {focus && (
            <button type="button" onClick={() => toggleFocusView(false)} className="absolute bottom-3 left-1/2 z-30 -translate-x-1/2 rounded-full border border-ink-600 bg-ink-900/90 px-3 py-1.5 text-[12px] text-ink-100 shadow-lg backdrop-blur hover:border-accent">
              {touch ? 'Exit fullscreen viewport' : 'Exit fullscreen viewport (Shift+F / Esc)'}
            </button>
          )}
        </main>
        {phone && !focus && <PhoneAnimDock autoH={Math.round(info.height * (landscape ? 0.46 : 0.4))} maxH={Math.round(info.height * (landscape ? 0.72 : 0.68))} />}
        </div>
        {mirror ? library : inspectorAside}
        {desktop && !focus && !ui.rightOpen && (
          <button type="button" title="Open inspector (N)" onClick={() => setUi({ rightOpen: true })} data-testid="open-inspector" className={cx('ib absolute top-14 z-20 grid h-8 w-8 place-items-center rounded-md border border-ink-700 bg-ink-900/90 text-ink-200 hover:text-accent', mirror ? 'left-2' : 'right-2')}>
            <Icon name="settings" size={16} />
          </button>
        )}
        {tablet && !focus && landscape && <TabletRightDock maxW={dockMax} />}
        {phone && landscape && !focus && <PhoneNav vertical />}
        {tablet && !focus && (
          <div className="pointer-events-none absolute inset-y-0 left-14 right-0 z-40">
            <TabletSheet portrait={!landscape} />
          </div>
        )}
        {phone && !focus && (
          <div className={cx('pointer-events-none absolute inset-y-0 z-40', landscape ? 'left-[calc(92px+env(safe-area-inset-left))] right-[calc(64px+env(safe-area-inset-right))]' : 'inset-x-0')} data-testid="phone-sheet-area">
            <PhoneSheet landscape={landscape} />
          </div>
        )}
      </div>
      {bottomOpen && (
        <>
          <ResizeHandle />
          <div className="flex shrink-0 flex-col" style={{ height: ui.timelineHeight }}>
            {ui.storyboardOpen && <div className={cx('min-h-0 overflow-hidden', ui.timelineOpen ? 'h-1/2 border-b border-ink-700' : 'flex-1')}><div className="ui-scale h-[calc(100%/var(--ui-scale,1))]">{<Storyboard />}</div></div>}
            {ui.timelineOpen && (
              <div className="ui-scale min-h-0 flex-1">
                <Timeline compact={compactUi} />
              </div>
            )}
          </div>
        </>
      )}
      {desktop && !focus && !ui.timelineOpen && (
        <button type="button" onClick={() => setUi({ timelineOpen: true })} className="flex h-6 shrink-0 items-center justify-center gap-1 border-t border-ink-700 bg-ink-900 text-[11px] text-ink-400 hover:text-ink-100">
          <Icon name="timeline" size={12} /> Timeline (T)
        </button>
      )}
      {tablet && !focus && landscape && <TabletTimelineDock maxH={Math.round(info.height * 0.5)} />}
      {phone && !focus && !landscape && <PhoneNav vertical={false} />}
      <ViewportContextMenu />
      <Dialogs />
      <ModelPreviewDialog />
      <Toasts />
      <SaveCard />
      <ImportQueue />
    </div>
  );
}
