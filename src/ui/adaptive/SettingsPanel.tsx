import { useEditor } from '@/app/store';
import { Button, Row, Section, Select, Slider, Toggle } from '../components/ui';
import { layoutOverride, setLayoutOverride, useLayoutInfo, type LayoutOverride } from './layoutMode';
import { useWorkspace, type InspectorPresentation } from './workspace';

const MODE_LABEL = { desktop: 'Desktop workstation', 'tablet-landscape': 'Tablet · landscape', 'tablet-portrait': 'Tablet · portrait', 'phone-landscape': 'Phone · landscape', 'phone-portrait': 'Phone · portrait' } as const;

/**
 * Interface settings (layout, density, inspector presentation, on-screen sticks) — UI only:
 * nothing here changes the scene or the project, and each device keeps its own choice.
 */
export function SettingsPanel() {
  const info = useLayoutInfo();
  const density = useEditor((s) => s.ui.density);
  const joysticks = useEditor((s) => s.ui.joysticks);
  const setUi = useEditor((s) => s.setUi);
  const ws = useWorkspace();
  const plat = info.platform === 'phone' ? 'phone' : 'tablet';
  const sticks = ws[plat].sticks;
  const dialog = (d: 'graphics' | 'projectSettings' | 'shortcuts' | 'profile' | 'project' | 'render' | 'about') => setUi({ dialog: d });
  return (
    <div data-testid="settings-panel">
      <Section title="Layout">
        <Row label="Current">
          <span className="text-[12px] text-ink-200" data-testid="layout-mode">
            {MODE_LABEL[info.mode]} · {info.width}×{info.height}
          </span>
        </Row>
        <Row label="Presentation" hint="Auto follows the screen size, orientation and pointer. Force one to use, e.g., the tablet layout on a touch laptop.">
          <Select<LayoutOverride>
            value={layoutOverride()}
            onChange={(v) => setLayoutOverride(v)}
            options={[
              { value: 'auto', label: 'Auto (follow device)' },
              { value: 'desktop', label: 'Desktop' },
              { value: 'tablet', label: 'Tablet' },
              { value: 'phone', label: 'Phone' }
            ]}
          />
        </Row>
        <Row label="Density">
          <Select
            value={density}
            onChange={(v) => setUi({ density: v })}
            options={[
              { value: 'auto', label: 'Auto (touch-sized on touch)' },
              { value: 'touch', label: 'Touch (44 px)' },
              { value: 'compact', label: 'Compact' }
            ]}
          />
        </Row>
        {info.platform === 'tablet' && (
          <Row label="Inspector" hint="Landscape: docked at the side, a floating window you can move, or a bottom sheet. Portrait always uses sheets.">
            <Select<InspectorPresentation>
              value={ws.tablet.inspectorAs}
              onChange={(v) => ws.setTablet({ inspectorAs: v })}
              options={[
                { value: 'side', label: 'Side panel' },
                { value: 'floating', label: 'Floating window' },
                { value: 'sheet', label: 'Bottom sheet' }
              ]}
            />
          </Row>
        )}
        <Button size="sm" onClick={() => setUi({ dialog: 'customizeUi' })} data-testid="settings-customize-ui" title="Theme, accent colour, panel size, which bars and camera controls are shown, and saved UI presets">
          Customize UI…
        </Button>
        {info.platform !== 'desktop' && (
          <Button size="sm" onClick={() => confirm(`Reset the ${plat} workspace (panels, sizes, stick positions)? The scene is not changed.`) && ws.resetWorkspace(plat)} data-testid="reset-workspace">
            Reset {plat} workspace
          </Button>
        )}
      </Section>
      <Section title="Camera sticks">
        <Toggle label="On-screen joysticks" checked={joysticks} onChange={(v) => setUi({ joysticks: v })} />
        {info.platform !== 'desktop' && (
          <>
            <Toggle label="Arrange: drag the sticks to move them" checked={ws.arranging} onChange={(v) => ws.setArranging(v)} />
            <Toggle label="One-handed (both sticks on one side)" checked={sticks.oneHanded} onChange={(v) => ws.setSticks(plat, { oneHanded: v, left: null, right: null })} />
            {sticks.oneHanded && (
              <Row label="Hand">
                <Select value={sticks.hand} onChange={(v) => ws.setSticks(plat, { hand: v, left: null, right: null })} options={[{ value: 'right', label: 'Right thumb' }, { value: 'left', label: 'Left thumb' }]} />
              </Row>
            )}
            <Row label="Size">
              <Slider value={sticks.scale} min={0.75} max={1.25} step={0.05} onChange={(v) => ws.setSticks(plat, { scale: v })} />
            </Row>
            <Button size="sm" onClick={() => ws.setSticks(plat, { left: null, right: null })}>
              Sticks back to the corners
            </Button>
          </>
        )}
      </Section>
      <Section title="App">
        <div className="grid grid-cols-2 gap-1.5">
          <Button size="sm" onClick={() => dialog('graphics')}>
            Graphics
          </Button>
          <Button size="sm" onClick={() => dialog('projectSettings')}>
            Project settings
          </Button>
          <Button size="sm" onClick={() => dialog('project')}>
            Projects
          </Button>
          <Button size="sm" onClick={() => dialog('render')}>
            Render
          </Button>
          <Button size="sm" onClick={() => dialog('profile')}>
            Accounts
          </Button>
          <Button size="sm" onClick={() => dialog('shortcuts')}>
            Controls & shortcuts
          </Button>
        </div>
      </Section>
    </div>
  );
}
