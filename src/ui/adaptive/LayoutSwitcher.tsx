import { useEditor } from '@/app/store';
import { Menu, type MenuItem } from '../components/Menu';
import { Icon } from '../components/Icon';
import { layoutOverride, setLayoutOverride, useLayoutInfo } from './layoutMode';
import { PRESENTATIONS, useUiCustom } from './uiCustom';

const ICON = { desktop: 'monitor', tablet: 'tablet', phone: 'phone' } as const;

/** Menu entries to switch the interface by hand (also used by the compact / phone main menu). */
export function layoutMenuItems(): MenuItem[] {
  const cur = layoutOverride();
  const presets = useUiCustom.getState().presets;
  return [
    { heading: 'Interface layout (Ctrl+Shift+L cycles)' },
    ...PRESENTATIONS.map((p) => ({ label: p.value === 'auto' ? 'Auto (follow this device)' : p.label, checked: cur === p.value, onClick: () => setLayoutOverride(p.value) })),
    ...(presets.length ? [{ heading: 'My UI presets' } as MenuItem, ...presets.map((p) => ({ label: p.name, icon: 'palette', onClick: () => useUiCustom.getState().applyPreset(p.id) }))] : []),
    { label: 'Customize UI…', icon: 'palette', onClick: () => useEditor.getState().setUi({ dialog: 'customizeUi' }) }
  ];
}

/**
 * Top-bar button that shows which interface is in use and switches it by hand: Auto (follow the
 * device), Desktop, Tablet or Phone; plus the saved UI presets and the Customize UI dialog. The
 * scene, selection, camera and panels' content are not touched; only the presentation changes.
 */
export function LayoutSwitcher({ compact = false }: { compact?: boolean }) {
  const info = useLayoutInfo();
  useUiCustom((s) => s.presets);
  const forced = layoutOverride() !== 'auto';
  const label = `${forced ? '' : 'Auto · '}${info.platform[0].toUpperCase()}${info.platform.slice(1)}`;
  return (
    <Menu
      align="right"
      testid="layout-switcher"
      title={`Interface: ${label} — switch the layout by hand or customise it`}
      trigger={
        <span className="flex items-center gap-1" data-platform={info.platform} data-forced={forced || undefined}>
          <Icon name={ICON[info.platform]} size={15} className={forced ? 'text-accent' : undefined} />
          {!compact && <span className="text-[11px]">{label}</span>}
          <Icon name="chevdown" size={11} />
        </span>
      }
      items={layoutMenuItems()}
    />
  );
}
