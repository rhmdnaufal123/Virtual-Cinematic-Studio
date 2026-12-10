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

/** Desktop / tablet left side: icon rail + resizable library panel. */
export function LeftSidebar({ overlay, width = 300 }: { overlay: boolean; width?: number }) {
  const ui = useEditor((s) => s.ui);
  const setUi = useEditor((s) => s.setUi);
  const meta = PANELS.find((p) => p.id === ui.leftPanel)!;
  return (
    <>
      <nav className="rail flex w-12 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-ink-700 bg-ink-900 py-1.5" aria-label="Library">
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
            <span className="pointer-events-none absolute left-11 z-50 hidden whitespace-nowrap rounded bg-ink-700 px-2 py-0.5 text-[11px] text-ink-100 shadow group-hover:block">{p.label}</span>
          </button>
        ))}
      </nav>
      {ui.leftOpen && (
        <aside style={{ width }} className={cx('flex shrink-0 flex-col border-r border-ink-700 bg-ink-850', overlay && 'rail-overlay absolute bottom-0 left-12 top-0 z-30 shadow-2xl')}>
          <div className="flex h-9 shrink-0 items-center justify-between border-b border-ink-700 px-3">
            <span className="text-[12px] font-semibold">{meta.label}</span>
            <IconButton icon="x" title="Close panel" size={14} onClick={() => setUi({ leftOpen: false })} />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            <PanelContent panel={ui.leftPanel} />
          </div>
        </aside>
      )}
    </>
  );
}
