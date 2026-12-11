import { placePrefab } from './prefabs';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { installHint, requestPersistentStorage } from './pwa';
import { Viewport } from '@/ui/viewport/Viewport';
import { ViewportToolbar } from '@/ui/viewport/ViewportToolbar';
import { ViewportContextMenu } from '@/ui/viewport/ContextMenu';
import { TopBar } from '@/ui/layout/TopBar';
import { LeftSidebar, PANELS, PanelContent } from '@/ui/layout/LeftSidebar';
import { Toasts } from '@/ui/layout/Toasts';
import { SaveCard } from '@/ui/layout/SaveCard';
import { ImportQueue } from '@/ui/layout/ImportQueue';
import { Inspector } from '@/ui/inspector/Inspector';
import { Timeline } from '@/ui/timeline/Timeline';
import { Storyboard } from '@/ui/storyboard/Storyboard';
import { Dialogs } from '@/ui/dialogs/Dialogs';
import { ModelPreviewDialog } from '@/ui/dialogs/ModelPreview';
import { Joysticks } from '@/ui/mobile/Joysticks';
import { CameraControlsBar } from '@/ui/camera/CameraControls';
import { Icon } from '@/ui/components/Icon';
import { IconButton, Select, cx } from '@/ui/components/ui';
import { loadUiPrefs, touchUi, useEditor, type LeftPanel } from './store';
import { useShortcuts } from './shortcuts';
import { addCamera, addCharacter, addLight, addProp, deleteSelection, duplicateSelection, focusSelection, toggleFocusView } from './actions';
import { restoreLastProject, startAutosave } from '@/project/ProjectIO';
import { PROJECT_TEMPLATES } from '@/project/Templates';
import { AudioManager } from '@/audio/AudioManager';
import type { Vec3T } from '@/project/types';

type Layout = 'desktop' | 'tablet' | 'phone';

/**
 * Layout from the window size (and touch): phone < 720 px; tablet below 1180 px, or a touch
 * screen below 1366 px (iPad 11" / 13" landscape: finger-sized, compact bars); desktop above.
 * `dock`: the library and inspector sit beside the viewport (≥ 1000 px wide, e.g. iPad
 * landscape) instead of sliding over it (iPad portrait). Follows rotation and Split View.
 */
function useLayout(touch: boolean): { layout: Layout; dock: boolean; width: number } {
  const [w, setW] = useState(() => window.innerWidth);
  useEffect(() => {
    const on = () => setW(window.innerWidth);
    window.addEventListener('resize', on);
    window.addEventListener('orientationchange', on);
    return () => {
      window.removeEventListener('resize', on);
      window.removeEventListener('orientationchange', on);
    };
  }, []);
  const layout: Layout = w < 720 ? 'phone' : w < 1180 || (touch && w < 1366) ? 'tablet' : 'desktop';
  return { layout, dock: layout === 'desktop' || w >= 1000, width: w };
}

/** Thumb-reach strip on touch screens: undo / redo and the common selection actions, plus fullscreen. */
function TouchQuickBar() {
  const s = useEditor();
  const sel = s.selection.length > 0;
  return (
    <div className="pointer-events-auto absolute left-2 top-[4.5rem] z-20 flex flex-col gap-0.5 rounded-xl border border-ink-700 bg-ink-900/85 p-0.5 shadow-lg backdrop-blur" aria-label="Quick actions" data-testid="quick-bar">
      <IconButton icon="undo" title="Undo" disabled={!s.history.past.length} onClick={s.undo} />
      <IconButton icon="redo" title="Redo" disabled={!s.history.future.length} onClick={s.redo} />
      <IconButton icon="focus" title="Frame selection" disabled={!sel} onClick={focusSelection} />
      <IconButton icon="copy" title="Duplicate" disabled={!sel} onClick={duplicateSelection} />
      <IconButton icon="trash" title="Delete" disabled={!sel} onClick={deleteSelection} />
      <IconButton icon={s.ui.focusView ? 'minimize' : 'maximize'} title={s.ui.focusView ? 'Exit fullscreen viewport' : 'Fullscreen viewport'} active={s.ui.focusView} onClick={() => toggleFocusView()} />
    </div>
  );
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

function BottomSheet({ title, onClose, children, tall }: { title: string; onClose: () => void; children: ReactNode; tall?: boolean }) {
  return (
    <div className={cx('absolute inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 flex flex-col rounded-t-2xl border-t border-ink-600 bg-ink-850 shadow-2xl', tall ? 'h-[68%]' : 'h-[50%]')}>
      <div className="flex shrink-0 items-center justify-between px-3 pt-1.5">
        <div className="mx-auto h-1 w-10 rounded-full bg-ink-600" />
      </div>
      <div className="flex shrink-0 items-center justify-between border-b border-ink-700 px-3 pb-1.5">
        <span className="text-[13px] font-semibold">{title}</span>
        <IconButton icon="x" title="Close" onClick={onClose} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  );
}

function PhoneShell() {
  const ui = useEditor((s) => s.ui);
  const setUi = useEditor((s) => s.setUi);
  const sel = useEditor((s) => s.selection.length);
  const close = () => setUi({ sheet: null });
  const tabs: Array<{ id: NonNullable<typeof ui.sheet>; label: string; icon: string }> = [
    { id: 'library', label: 'Library', icon: 'folder' },
    { id: 'inspector', label: sel ? 'Edit' : 'Scene', icon: 'settings' },
    { id: 'timeline', label: 'Timeline', icon: 'timeline' },
    { id: 'storyboard', label: 'Shots', icon: 'storyboard' }
  ];
  return (
    <>
      {ui.sheet === 'library' && (
        <BottomSheet title="Library" onClose={close} tall>
          <div className="sticky top-0 z-10 border-b border-ink-700 bg-ink-850 p-2">
            <Select value={ui.leftPanel} onChange={(v) => setUi({ leftPanel: v as LeftPanel })} options={PANELS.map((p) => ({ value: p.id, label: p.label }))} />
          </div>
          <PanelContent panel={ui.leftPanel} />
        </BottomSheet>
      )}
      {ui.sheet === 'inspector' && (
        <BottomSheet title={sel ? 'Inspector' : 'Scene settings'} onClose={close} tall>
          <Inspector />
        </BottomSheet>
      )}
      {ui.sheet === 'timeline' && (
        <BottomSheet title="Timeline" onClose={close}>
          <Timeline compact />
        </BottomSheet>
      )}
      {ui.sheet === 'storyboard' && (
        <BottomSheet title="Storyboard" onClose={close}>
          <Storyboard />
        </BottomSheet>
      )}
      <nav className="relative z-50 flex h-[calc(3.5rem+env(safe-area-inset-bottom))] shrink-0 items-stretch border-t border-ink-700 bg-ink-900 pb-[env(safe-area-inset-bottom)]" aria-label="Panels">
        {tabs.map((t) => (
          <button key={t.id} type="button" onClick={() => setUi({ sheet: ui.sheet === t.id ? null : t.id })} className={cx('flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px]', ui.sheet === t.id ? 'text-accent' : 'text-ink-300')}>
            <Icon name={t.icon} size={18} />
            {t.label}
          </button>
        ))}
        <button type="button" onClick={() => setUi({ joysticks: !ui.joysticks })} className={cx('flex flex-1 flex-col items-center justify-center gap-0.5 text-[10px]', ui.joysticks ? 'text-accent' : 'text-ink-300')}>
          <Icon name="joystick" size={18} />
          Sticks
        </button>
      </nav>
    </>
  );
}

export function App() {
  const ui = useEditor((s) => s.ui);
  const touch = touchUi(ui.density);
  const { layout, dock } = useLayout(touch);
  const setUi = useEditor((s) => s.setUi);
  const [ready, setReady] = useState(false);
  useShortcuts();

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
        if (w < 720) st.ui.timelineOpen = false;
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

  // overlay panels (iPad portrait, narrow windows): one at a time, the one opened last wins;
  // turning into the overlay layout (rotation, Split View) keeps only the library
  const prevOpen = useRef({ left: ui.leftOpen, right: ui.rightOpen, dock });
  useEffect(() => {
    const p = prevOpen.current;
    prevOpen.current = { left: ui.leftOpen, right: ui.rightOpen, dock };
    if (dock || !ui.leftOpen || !ui.rightOpen) return;
    if (p.dock || (ui.leftOpen && !p.left)) setUi({ rightOpen: false });
    else setUi({ leftOpen: false });
  }, [dock, ui.leftOpen, ui.rightOpen, setUi]);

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
    window.addEventListener('vcs:drop-item', onDrop);
    return () => window.removeEventListener('vcs:drop-item', onDrop);
  }, []);

  if (!ready)
    return (
      <div className="grid h-full place-items-center text-ink-400">
        <div className="flex items-center gap-2">
          <Icon name="film" size={18} className="animate-pulse text-accent" /> Loading studio…
        </div>
      </div>
    );

  const phone = layout === 'phone';
  const compactUi = ui.density === 'compact';
  const focus = ui.focusView;
  const bottomOpen = !phone && !focus && (ui.timelineOpen || ui.storyboardOpen);
  // docked panel widths: narrower on tablets and in compact mode so the viewport keeps its room
  const leftW = compactUi ? 248 : layout === 'desktop' ? 300 : 264;
  const rightW = compactUi ? 280 : layout === 'desktop' ? 330 : 296;

  return (
    <div className={cx('flex h-full flex-col overflow-hidden pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]', !phone && 'pb-[env(safe-area-inset-bottom)]', touch && 'touch-ui', compactUi && 'compact-ui')} data-layout={layout} data-dock={dock ? 'docked' : 'overlay'}>
      {!focus && <TopBar compact={layout !== 'desktop' || compactUi} />}
      <CameraControlsBar layout={layout} />
      <div className="relative flex min-h-0 flex-1">
        {!phone && !focus && <LeftSidebar overlay={!dock} width={leftW} />}
        <main className="relative min-w-0 flex-1">
          <Viewport onReady={(e) => e.autoExposeCameras()} />
          <ViewportToolbar compact={layout !== 'desktop' || compactUi} />
          {ui.joysticks && <Joysticks />}
          {touch && <TouchQuickBar />}
          {focus && !touch && (
            <button type="button" onClick={() => toggleFocusView(false)} className="absolute bottom-3 left-1/2 z-20 -translate-x-1/2 rounded-full border border-ink-600 bg-ink-900/90 px-3 py-1.5 text-[12px] text-ink-100 shadow-lg backdrop-blur hover:border-accent">
              Exit fullscreen viewport (Shift+F / Esc)
            </button>
          )}
        </main>
        {!phone && !focus && ui.rightOpen && (
          <aside style={{ width: rightW }} className={cx('flex shrink-0 flex-col border-l border-ink-700 bg-ink-850', !dock && 'absolute bottom-0 right-0 top-0 z-30 shadow-2xl')} aria-label="Inspector">
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-ink-700 px-3">
              <span className="text-[12px] font-semibold">Inspector</span>
              <IconButton icon="x" size={14} title="Close inspector (N)" onClick={() => setUi({ rightOpen: false })} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <Inspector />
            </div>
          </aside>
        )}
        {!phone && !focus && !ui.rightOpen && (
          <button type="button" title="Open inspector (N)" onClick={() => setUi({ rightOpen: true })} className="ib absolute right-2 top-14 z-20 grid h-8 w-8 place-items-center rounded-md border border-ink-700 bg-ink-900/90 text-ink-200 hover:text-accent">
            <Icon name="settings" size={16} />
          </button>
        )}
      </div>
      {bottomOpen && (
        <>
          <ResizeHandle />
          <div className="flex shrink-0 flex-col" style={{ height: ui.timelineHeight }}>
            {ui.storyboardOpen && <div className={cx('min-h-0', ui.timelineOpen ? 'h-1/2 border-b border-ink-700' : 'flex-1')}>{<Storyboard />}</div>}
            {ui.timelineOpen && (
              <div className="min-h-0 flex-1">
                <Timeline compact={layout !== 'desktop' || compactUi} />
              </div>
            )}
          </div>
        </>
      )}
      {!phone && !focus && !ui.timelineOpen && (
        <button type="button" onClick={() => setUi({ timelineOpen: true })} className="flex h-6 shrink-0 items-center justify-center gap-1 border-t border-ink-700 bg-ink-900 text-[11px] text-ink-400 hover:text-ink-100">
          <Icon name="timeline" size={12} /> Timeline (T)
        </button>
      )}
      {phone && !focus && <PhoneShell />}
      <ViewportContextMenu />
      <Dialogs />
      <ModelPreviewDialog />
      <Toasts />
      <SaveCard />
      <ImportQueue />
    </div>
  );
}
