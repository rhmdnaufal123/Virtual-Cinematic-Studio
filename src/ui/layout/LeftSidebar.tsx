import type { ReactNode } from 'react';
import { useEditor, type LeftPanel } from '@/app/store';
import { HierarchyPanel } from '../panels/HierarchyPanel';
import { AnimationPanel, CharactersPanel, EffectsPanel, EnvironmentsPanel, LightingPanel, MaterialsPanel, PropsPanel } from '../panels/LibraryPanels';
import { CamerasPanel, LensesPanel } from '../panels/CameraDbPanels';
import { AssetsPanel, OnlinePanel } from '../panels/AssetPanels';
import { Icon } from '../components/Icon';
import { IconButton, cx } from '../components/ui';

export const PANELS: Array<{ id: LeftPanel; label: string; icon: string }> = [
  { id: 'hierarchy', label: 'Scene', icon: 'hierarchy' },
  { id: 'characters', label: 'Characters', icon: 'user' },
  { id: 'props', label: 'Props', icon: 'box' },
  { id: 'environments', label: 'Environments', icon: 'globe' },
  { id: 'cameras', label: 'Cameras', icon: 'camera' },
  { id: 'lenses', label: 'Lenses', icon: 'lens' },
  { id: 'lighting', label: 'Lighting', icon: 'light' },
  { id: 'materials', label: 'Materials', icon: 'material' },
  { id: 'animation', label: 'Animation', icon: 'film' },
  { id: 'effects', label: 'Looks / FX', icon: 'sparkles' },
  { id: 'assets', label: 'Assets', icon: 'folder' },
  { id: 'online', label: 'Online', icon: 'cloud' }
];

export function PanelContent({ panel }: { panel: LeftPanel }): ReactNode {
  switch (panel) {
    case 'hierarchy':
      return <HierarchyPanel />;
    case 'characters':
      return <CharactersPanel />;
    case 'props':
      return <PropsPanel />;
    case 'environments':
      return <EnvironmentsPanel />;
    case 'cameras':
      return <CamerasPanel />;
    case 'lenses':
      return <LensesPanel />;
    case 'lighting':
      return <LightingPanel />;
    case 'materials':
      return <MaterialsPanel />;
    case 'animation':
      return <AnimationPanel />;
    case 'effects':
      return <EffectsPanel />;
    case 'assets':
      return <AssetsPanel />;
    case 'online':
      return <OnlinePanel />;
  }
}

/**
 * Drag handle on the inner edge of a docked side panel: resizes it (Customize UI keeps the width).
 * Works in screen pixels and converts through the panel scale.
 */
export function SideResize({ edge, width, onWidth, min, max }: { edge: 'left' | 'right'; width: number; onWidth: (w: number) => void; min: number; max: number }) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Drag to resize the panel"
      title="Drag to resize"
      className={cx('absolute inset-y-0 z-10 w-1.5 cursor-col-resize touch-none hover:bg-accent/50', edge === 'right' ? '-right-0.5' : '-left-0.5')}
      data-testid={`side-resize-${edge}`}
      onPointerDown={(e) => {
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        const x0 = e.clientX;
        const w0 = width;
        const z = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
        const move = (ev: PointerEvent) => onWidth(Math.round(Math.max(min, Math.min(max, w0 + ((ev.clientX - x0) / z) * (edge === 'right' ? 1 : -1)))));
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

/** Desktop library: icon rail + resizable library panel, on the left (or the right when mirrored). */
export function LeftSidebar({ overlay, width = 300, side = 'left', onWidth }: { overlay: boolean; width?: number; side?: 'left' | 'right'; onWidth?: (w: number) => void }) {
  const ui = useEditor((s) => s.ui);
  const setUi = useEditor((s) => s.setUi);
  const meta = PANELS.find((p) => p.id === ui.leftPanel)!;
  const right = side === 'right';
  const rail = (
      <nav className={cx('rail ui-scale flex w-12 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-ink-700 bg-ink-900 py-1.5', right ? 'border-l' : 'border-r')} aria-label="Library" data-side={side}>
        {PANELS.map((p) => (
          <button
            key={p.id}
            type="button"
            title={p.label}
            aria-label={p.label}
            onClick={() => setUi(ui.leftPanel === p.id && ui.leftOpen ? { leftOpen: false } : { leftPanel: p.id, leftOpen: true })}
            className={cx('ib group relative grid h-10 w-10 place-items-center rounded-lg', ui.leftOpen && ui.leftPanel === p.id ? 'bg-accent/15 text-accent' : 'text-ink-300 hover:bg-ink-800 hover:text-ink-100')}
          >
            <Icon name={p.icon} size={18} />
            <span className={cx('pointer-events-none absolute z-50 hidden whitespace-nowrap rounded bg-ink-700 px-2 py-0.5 text-[11px] text-ink-100 shadow group-hover:block', right ? 'right-11' : 'left-11')}>{p.label}</span>
          </button>
        ))}
      </nav>
  );
  const panel = ui.leftOpen && (
        <aside style={{ width }} className={cx('ui-scale flex shrink-0 flex-col border-ink-700 bg-ink-850', right ? 'border-l' : 'border-r', !overlay && 'relative', overlay && cx('absolute bottom-0 top-0 z-30 shadow-2xl', right ? 'rail-overlay-r right-12' : 'rail-overlay left-12'))} data-testid="library-panel" data-side={side}>
          {onWidth && !overlay && <SideResize edge={right ? 'left' : 'right'} width={width} onWidth={onWidth} min={220} max={560} />}
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-ink-700 px-3">
            <span className="text-[12px] font-semibold">{meta.label}</span>
            <IconButton icon="x" title="Close panel" size={14} onClick={() => setUi({ leftOpen: false })} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <PanelContent panel={ui.leftPanel} />
          </div>
        </aside>
  );
  return right ? (
    <>
      {panel}
      {rail}
    </>
  ) : (
    <>
      {rail}
      {panel}
    </>
  );
}
