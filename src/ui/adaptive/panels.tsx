import { useMemo, type ReactNode } from 'react';
import { useEditor, useScene } from '@/app/store';
import { applyLightingTemplate } from '@/app/actions';
import { LIGHTING_TEMPLATES } from '@/lighting/LightingTemplates';
import { cameraKeyFrames } from '@/app/cameraActions';
import { HierarchyPanel } from '../panels/HierarchyPanel';
import { AnimationPanel, CharactersPanel, EffectsPanel, EnvironmentsPanel, LightingPanel, MaterialsPanel, PropsPanel } from '../panels/LibraryPanels';
import { CamerasPanel, LensesPanel } from '../panels/CameraDbPanels';
import { AssetsPanel, OnlinePanel } from '../panels/AssetPanels';
import { Inspector } from '../inspector/Inspector';
import { Storyboard } from '../storyboard/Storyboard';
import { CameraSettingsPanel } from '../camera/CameraControls';
import { Section } from '../components/ui';
import { SettingsPanel } from './SettingsPanel';
import type { WsPanel } from './workspace';

/**
 * One registry of the panels every presentation can show. The content is the same component on
 * desktop, tablet and phone (one application core); only the container — docked column, floating
 * window, side sheet or bottom sheet — differs.
 */
export const WS_PANELS: Array<{ id: WsPanel; label: string; icon: string }> = [
  { id: 'scene', label: 'Scene', icon: 'hierarchy' },
  { id: 'inspector', label: 'Inspector', icon: 'settings' },
  { id: 'assets', label: 'Assets', icon: 'folder' },
  { id: 'online', label: 'Online Library', icon: 'cloud' },
  { id: 'characters', label: 'Characters', icon: 'user' },
  { id: 'props', label: 'Props', icon: 'box' },
  { id: 'environment', label: 'Environment', icon: 'globe' },
  { id: 'lighting', label: 'Lighting', icon: 'light' },
  { id: 'camera', label: 'Camera', icon: 'camera' },
  { id: 'animation', label: 'Animation', icon: 'film' },
  { id: 'materials', label: 'Materials', icon: 'material' },
  { id: 'effects', label: 'Looks / FX', icon: 'sparkles' },
  { id: 'shots', label: 'Storyboard', icon: 'storyboard' },
  { id: 'settings', label: 'Settings', icon: 'menu' }
];

export const panelMeta = (id: WsPanel) => WS_PANELS.find((p) => p.id === id)!;

/** The quick lighting presets named in the brief, first; each places real PlayCanvas lights via the lighting template system. */
const QUICK_IDS = ['three-point', 'studio-softbox', 'rembrandt', 'butterfly', 'split', 'rim', 'product'];

export function QuickLightingPresets() {
  const templates = QUICK_IDS.map((id) => LIGHTING_TEMPLATES.find((t) => t.id === id)).filter((t): t is (typeof LIGHTING_TEMPLATES)[number] => !!t);
  return (
    <div className="grid grid-cols-2 gap-1.5 p-2 sm:grid-cols-3" data-testid="quick-lighting">
      {templates.map((t) => (
        <button key={t.id} type="button" title={t.description} data-testid={`quick-light-${t.id}`} onClick={() => applyLightingTemplate(t)} className="min-h-[44px] rounded-lg border border-ink-700 bg-ink-800 px-2 py-1.5 text-left active:bg-accent/20 hover:border-accent/60">
          <div className="text-[12px] font-medium">{t.name}</div>
          <div className="text-[10px] text-ink-400">{t.lights.length} lights</div>
        </button>
      ))}
    </div>
  );
}

/** Camera tab: the active camera's settings (body, lens, focus, exposure, AF, movement), then the camera and lens libraries. */
export function CameraWorkspacePanel() {
  const scene = useScene();
  const frame = useEditor((s) => Math.round(s.playback.frame));
  const id = scene.activeCameraId;
  const o = id ? scene.objects[id] : null;
  const cam = o?.kind === 'camera' ? o : null;
  const keys = useMemo(() => cameraKeyFrames(scene, cam?.id ?? null), [scene, cam?.id]);
  return (
    <div>
      <div className="p-2">
        <CameraSettingsPanel cam={cam} keys={keys} frame={frame} />
      </div>
      <Section title="Camera bodies" defaultOpen={false}>
        <CamerasPanel />
      </Section>
      <Section title="Lenses" defaultOpen={false}>
        <LensesPanel />
      </Section>
    </div>
  );
}

/** Lighting tab: the selected light's controls first (if a light is selected), quick presets, then fixtures. */
export function LightingWorkspacePanel() {
  const isLight = useEditor((s) => s.selection.length === 1 && s.scene().objects[s.selection[0]]?.kind === 'light');
  return (
    <div>
      {isLight && (
        <Section title="Selected light">
          <Inspector />
        </Section>
      )}
      <Section title="Quick presets">
        <QuickLightingPresets />
      </Section>
      <LightingPanel />
    </div>
  );
}

export function WsPanelContent({ panel }: { panel: WsPanel }): ReactNode {
  switch (panel) {
    case 'scene':
      return <HierarchyPanel />;
    case 'inspector':
      return <Inspector />;
    case 'assets':
      return <AssetsPanel />;
    case 'online':
      return <OnlinePanel />;
    case 'characters':
      return <CharactersPanel />;
    case 'props':
      return <PropsPanel />;
    case 'environment':
      return <EnvironmentsPanel />;
    case 'lighting':
      return <LightingWorkspacePanel />;
    case 'camera':
      return <CameraWorkspacePanel />;
    case 'animation':
      return <AnimationPanel />;
    case 'materials':
      return <MaterialsPanel />;
    case 'effects':
      return <EffectsPanel />;
    case 'shots':
      return <Storyboard />;
    case 'settings':
      return <SettingsPanel />;
  }
}
