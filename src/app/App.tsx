import { placePrefab } from './prefabs';
import { useEffect, useState, type ReactNode } from 'react';
import { installHint, requestPersistentStorage } from './pwa';
import { Viewport } from '@/ui/viewport/Viewport';
import { ViewportToolbar } from '@/ui/viewport/ViewportToolbar';
import { TopBar } from '@/ui/layout/TopBar';
import { LeftSidebar, PANELS, PanelContent } from '@/ui/layout/LeftSidebar';
import { Toasts } from '@/ui/layout/Toasts';
import { SaveCard } from '@/ui/layout/SaveCard';
import { Inspector } from '@/ui/inspector/Inspector';
import { Timeline } from '@/ui/timeline/Timeline';
import { Storyboard } from '@/ui/storyboard/Storyboard';
import { Dialogs } from '@/ui/dialogs/Dialogs';
import { ModelPreviewDialog } from '@/ui/dialogs/ModelPreview';
import { Joysticks } from '@/ui/mobile/Joysticks';
import { Icon } from '@/ui/components/Icon';
import { IconButton, Select, cx } from '@/ui/components/ui';
import { useEditor, type LeftPanel } from './store';
import { useShortcuts } from './shortcuts';
import { addCamera, addCharacter, addLight, addProp } from './actions';
import { restoreLastProject, startAutosave } from '@/project/ProjectIO';
import { PROJECT_TEMPLATES } from '@/project/Templates';
import { AudioManager } from '@/audio/AudioManager';
import type { Vec3T } from '@/project/types';

type Layout = 'desktop' | 'tablet' | 'phone';

function useLayout(): Layout {
  const get = (): Layout => (window.innerWidth < 720 ? 'phone' : window.innerWidth < 1180 ? 'tablet' : 'desktop');
  const [l, setL] = useState<Layout>(get);
  useEffect(() => {
    const on = () => setL(get());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return l;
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
  const layout = useLayout();
  const ui = useEditor((s) => s.ui);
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
      if (window.innerWidth < 1180) s.setUi({ leftOpen: false, rightOpen: window.innerWidth >= 1180, timelineOpen: window.innerWidth >= 720 });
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
  const tablet = layout === 'tablet';
  const bottomOpen = !phone && (ui.timelineOpen || ui.storyboardOpen);

  return (
    <div className={cx('flex h-full flex-col overflow-hidden pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)]', !phone && 'pb-[env(safe-area-inset-bottom)]')}>
      <TopBar compact={layout !== 'desktop'} />
      <div className="relative flex min-h-0 flex-1">
        {!phone && <LeftSidebar overlay={tablet} />}
        <main className="relative min-w-0 flex-1">
          <Viewport onReady={(e) => e.autoExposeCameras()} />
          <ViewportToolbar compact={layout !== 'desktop'} />
          {ui.joysticks && <Joysticks />}
        </main>
        {!phone && ui.rightOpen && (
          <aside className={cx('flex w-[330px] shrink-0 flex-col border-l border-ink-700 bg-ink-850', tablet && 'absolute bottom-0 right-0 top-0 z-30 shadow-2xl')} aria-label="Inspector">
            <div className="flex h-9 shrink-0 items-center justify-between border-b border-ink-700 px-3">
              <span className="text-[12px] font-semibold">Inspector</span>
              <IconButton icon="x" size={14} title="Close inspector (N)" onClick={() => setUi({ rightOpen: false })} />
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <Inspector />
            </div>
          </aside>
        )}
        {!phone && !ui.rightOpen && (
          <button type="button" title="Open inspector (N)" onClick={() => setUi({ rightOpen: true })} className="absolute right-2 top-14 z-20 grid h-8 w-8 place-items-center rounded-md border border-ink-700 bg-ink-900/90 text-ink-200 hover:text-accent">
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
                <Timeline compact={tablet} />
              </div>
            )}
          </div>
        </>
      )}
      {!phone && !ui.timelineOpen && (
        <button type="button" onClick={() => setUi({ timelineOpen: true })} className="flex h-6 shrink-0 items-center justify-center gap-1 border-t border-ink-700 bg-ink-900 text-[11px] text-ink-400 hover:text-ink-100">
          <Icon name="timeline" size={12} /> Timeline (T)
        </button>
      )}
      {phone && <PhoneShell />}
      <Dialogs />
      <ModelPreviewDialog />
      <Toasts />
      <SaveCard />
    </div>
  );
}
