import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useEditor } from '@/app/store';
import { useTopInset } from '@/app/overlayInsets';
import { addCamera, deleteSelection, duplicateSelection, focusSelection, keySelection, snapSelection } from '@/app/actions';
import { Icon } from '../components/Icon';
import { Menu } from '../components/Menu';
import { IconButton, cx } from '../components/ui';
import { Timeline } from '../timeline/Timeline';
import { CameraControlsBar } from '../camera/CameraControls';
import { WS_PANELS, WsPanelContent, panelMeta } from './panels';
import { Sheet, SectionJump } from './Sheet';
import { applySplit, splitFor, useWorkspace, type SplitPreset, type WsPanel } from './workspace';
import { openInspector, openPanel, openTimeline } from './routing';
import { COMPACT_STICK, stickPx, useCompactViewport } from '../viewport/viewportSize';

/**
 * Tablet studio. Landscape: the viewport dominates; a panel rail on the left opens one library
 * panel in a resizable column, the inspector sits at the side (or floats, or opens as a sheet),
 * and the timeline docks under the viewport with a drag handle. Portrait: the viewport keeps the
 * full width and every panel — inspector and timeline included — opens as a bottom sheet.
 * Split presets: Viewport only · + Inspector · + Scene · + Timeline · Custom.
 */

const RAIL: WsPanel[] = ['scene', 'inspector', 'assets', 'online', 'characters', 'environment', 'lighting', 'camera', 'animation', 'materials', 'shots', 'settings'];
export const SPLIT_LABELS: Record<SplitPreset, string> = { viewport: 'Viewport only', inspector: 'Viewport + Inspector', scene: 'Viewport + Scene', timeline: 'Viewport + Timeline', custom: 'Custom' };

/** Vertical drag handle resizing a dock (px); `dir` = +1 when dragging right grows it. */
export function DragHandle({ value, set, min, max, dir, label, horizontal }: { value: number; set: (v: number) => void; min: number; max: number; dir: 1 | -1; label: string; horizontal?: boolean }) {
  return (
    <div
      role="separator"
      aria-orientation={horizontal ? 'horizontal' : 'vertical'}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      title={`${label} — drag to resize`}
      data-testid={`handle-${label.toLowerCase().replace(/\s+/g, '-')}`}
      className={cx('group relative z-30 shrink-0 touch-none bg-ink-800 hover:bg-accent/40', horizontal ? 'h-2 cursor-row-resize' : 'w-2 cursor-col-resize')}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        const p0 = horizontal ? e.clientY : e.clientX;
        const v0 = value;
        const move = (ev: PointerEvent) => set(Math.max(min, Math.min(max, v0 + dir * ((horizontal ? ev.clientY : ev.clientX) - p0))));
        const up = () => {
          window.removeEventListener('pointermove', move);
          window.removeEventListener('pointerup', up);
        };
        window.addEventListener('pointermove', move);
        window.addEventListener('pointerup', up);
      }}
    >
      <span className={cx('pointer-events-none absolute rounded-full bg-ink-500 group-hover:bg-accent', horizontal ? 'left-1/2 top-1/2 h-1 w-10 -translate-x-1/2 -translate-y-1/2' : 'left-1/2 top-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2')} />
    </div>
  );
}

/** Left panel rail: one tap opens the panel (column in landscape, sheet in portrait); the workspace menu sits at the bottom. */
export function TabletRail({ portrait }: { portrait: boolean }) {
  const t = useWorkspace((s) => s.tablet);
  const setTablet = useWorkspace((s) => s.setTablet);
  const isOpen = (p: WsPanel) => (portrait || (p === 'inspector' && t.inspectorAs === 'sheet') ? t.sheet === p : p === 'inspector' ? t.right : t.left === p);
  const toggle = (p: WsPanel) => {
    if (!isOpen(p)) return openPanel(p);
    if (portrait) return setTablet({ sheet: null });
    if (p === 'inspector') setTablet({ right: false, split: splitFor(t.left, false, t.bottom) });
    else setTablet({ left: null, split: splitFor(null, t.right, t.bottom) });
  };
  const tlOpen = portrait ? t.sheet === 'timeline' : t.bottom;
  return (
    <nav className="rail ui-scale flex w-14 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-r border-ink-700 bg-ink-900 py-1.5 pl-[env(safe-area-inset-left)]" aria-label="Panels" data-testid="tablet-rail">
      {RAIL.map((id) => {
        const m = panelMeta(id);
        const on = isOpen(id);
        return (
          <button key={id} type="button" title={m.label} aria-label={m.label} aria-pressed={on} data-testid={`rail-${id}`} onClick={() => toggle(id)} className={cx('ib flex h-11 w-12 shrink-0 flex-col items-center justify-center rounded-lg text-[8.5px] leading-none', on ? 'bg-accent/15 text-accent' : 'text-ink-300 active:bg-ink-700')}>
            <Icon name={m.icon} size={18} />
            <span className="mt-0.5 max-w-full truncate px-0.5">{m.label.split(' ')[0]}</span>
          </button>
        );
      })}
      <button type="button" title="Timeline" aria-label="Timeline" aria-pressed={tlOpen} data-testid="rail-timeline" onClick={() => (tlOpen ? (portrait ? setTablet({ sheet: null }) : setTablet({ bottom: false, split: splitFor(t.left, t.right, false) })) : openTimeline())} className={cx('ib flex h-11 w-12 shrink-0 flex-col items-center justify-center rounded-lg text-[8.5px] leading-none', tlOpen ? 'bg-accent/15 text-accent' : 'text-ink-300 active:bg-ink-700')}>
        <Icon name="timeline" size={18} />
        <span className="mt-0.5">Timeline</span>
      </button>
      <div className="mt-auto pt-1">
        <Menu
          title="Workspace layout"
          testid="split-menu"
          placement="side"
          trigger={<Icon name="layout" size={18} />}
          items={[
            { heading: 'Workspace' },
            ...(Object.keys(SPLIT_LABELS) as SplitPreset[]).map((sp) => ({ label: SPLIT_LABELS[sp], checked: t.split === sp, onClick: () => setTablet(applySplit(t, sp)) })),
            { divider: true },
            { label: 'Save current as Custom', onClick: () => setTablet({ custom: { left: t.left, right: t.right, bottom: t.bottom }, split: 'custom' }) },
            { divider: true },
            { heading: 'Inspector (landscape)' },
            { label: 'Side panel', checked: t.inspectorAs === 'side', onClick: () => setTablet({ inspectorAs: 'side' }) },
            { label: 'Floating window', checked: t.inspectorAs === 'floating', onClick: () => setTablet({ inspectorAs: 'floating' }) },
            { label: 'Bottom sheet', checked: t.inspectorAs === 'sheet', onClick: () => setTablet({ inspectorAs: 'sheet' }) }
          ]}
        />
      </div>
    </nav>
  );
}

function DockHeader({ title, onClose }: { title: string; onClose: () => void }) {
  return (
    <div className="flex h-10 shrink-0 items-center justify-between border-b border-ink-700 px-3">
      <span className="text-[13px] font-semibold">{title}</span>
      <IconButton icon="x" title={`Close ${title}`} onClick={onClose} />
    </div>
  );
}

/** Landscape left column (library / scene panel), resizable. */
export function TabletLeftDock({ maxW }: { maxW: number }) {
  const t = useWorkspace((s) => s.tablet);
  const setTablet = useWorkspace((s) => s.setTablet);
  if (!t.left) return null;
  const w = Math.min(t.leftW, maxW);
  return (
    <>
      <aside style={{ width: w }} className="flex shrink-0 flex-col bg-ink-850" aria-label={panelMeta(t.left).label} data-testid="tablet-left-dock">
        <div className="ui-scale flex h-[calc(100%/var(--ui-scale,1))] min-h-0 flex-col">
        <DockHeader title={panelMeta(t.left).label} onClose={() => setTablet({ left: null, split: splitFor(null, t.right, t.bottom) })} />
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
          <WsPanelContent panel={t.left} />
        </div>
        </div>
      </aside>
      <DragHandle label="Left panel width" value={w} set={(v) => setTablet({ leftW: v })} min={Math.min(240, maxW)} max={maxW} dir={1} />
    </>
  );
}

function InspectorBody() {
  const ref = useRef<HTMLDivElement>(null);
  const sel = useEditor((s) => s.selection);
  return (
    <div ref={ref}>
      <SectionJump key={sel.join(',')} root={() => ref.current} />
      <WsPanelContent panel="inspector" />
    </div>
  );
}

/** Landscape inspector docked on the right, resizable. */
export function TabletRightDock({ maxW }: { maxW: number }) {
  const t = useWorkspace((s) => s.tablet);
  const setTablet = useWorkspace((s) => s.setTablet);
  const title = useEditor((s) => (s.selection.length === 1 ? s.scene().objects[s.selection[0]]?.name ?? 'Inspector' : s.selection.length ? `${s.selection.length} objects` : 'Scene settings'));
  if (!t.right || t.inspectorAs !== 'side') return null;
  const w = Math.min(t.rightW, maxW);
  return (
    <>
      <DragHandle label="Inspector width" value={w} set={(v) => setTablet({ rightW: v })} min={Math.min(260, maxW)} max={maxW} dir={-1} />
      <aside style={{ width: w }} className="flex shrink-0 flex-col bg-ink-850" aria-label="Inspector" data-testid="tablet-inspector">
        <div className="ui-scale flex h-[calc(100%/var(--ui-scale,1))] min-h-0 flex-col">
        <DockHeader title={title} onClose={() => setTablet({ right: false, split: splitFor(t.left, false, t.bottom) })} />
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
          <InspectorBody />
        </div>
        </div>
      </aside>
    </>
  );
}

/** Floating inspector window: drag by its title, resize from the corner; kept inside the viewport. */
export function FloatingInspector() {
  const t = useWorkspace((s) => s.tablet);
  const setTablet = useWorkspace((s) => s.setTablet);
  const ref = useRef<HTMLDivElement>(null);
  const title = useEditor((s) => (s.selection.length === 1 ? s.scene().objects[s.selection[0]]?.name ?? 'Inspector' : 'Inspector'));
  if (!t.right || t.inspectorAs !== 'floating') return null;
  const f = t.floating;
  const drag = (e: React.PointerEvent, resize: boolean) => {
    if (!resize && (e.target as HTMLElement).closest('button')) return;
    const box = ref.current?.parentElement;
    if (!box) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const W = box.clientWidth;
    const H = box.clientHeight;
    const x0 = e.clientX;
    const y0 = e.clientY;
    const start = { ...f };
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0;
      const dy = ev.clientY - y0;
      if (resize) setTablet({ floating: { ...start, w: Math.max(280, Math.min(W - 16, start.w + dx)), h: Math.max(240, Math.min(H - 16, start.h + dy)) } });
      else setTablet({ floating: { ...start, x: Math.max(0, Math.min(1, start.x + dx / W)), y: Math.max(0, Math.min(1, start.y + dy / H)) } });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  const box = ref.current?.parentElement;
  const W = box?.clientWidth ?? 800;
  const H = box?.clientHeight ?? 600;
  const w = Math.min(f.w, W - 16);
  const h = Math.min(f.h, H - 16);
  const left = Math.max(8, Math.min(W - w - 8, f.x * W));
  const top = Math.max(8, Math.min(H - h - 8, f.y * H));
  return (
    <div ref={ref} role="dialog" aria-label="Inspector" data-testid="floating-inspector" className="pointer-events-auto absolute z-40 flex flex-col overflow-hidden rounded-xl border border-ink-600 bg-ink-850/97 shadow-2xl backdrop-blur" style={{ left, top, width: w, height: h }}>
      <div className="flex h-10 shrink-0 cursor-move touch-none items-center gap-1 border-b border-ink-700 px-3" onPointerDown={(e) => drag(e, false)}>
        <Icon name="move" size={13} className="text-ink-400" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{title}</span>
        <IconButton icon="layout" title="Dock at the side" onClick={() => setTablet({ inspectorAs: 'side' })} />
        <IconButton icon="x" title="Close inspector" onClick={() => setTablet({ right: false })} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain">
        <InspectorBody />
      </div>
      <div className="absolute bottom-0 right-0 h-6 w-6 cursor-nwse-resize touch-none" title="Resize" onPointerDown={(e) => drag(e, true)}>
        <span className="absolute bottom-1 right-1 h-2.5 w-2.5 border-b-2 border-r-2 border-ink-400" />
      </div>
    </div>
  );
}

/** Portrait (and inspector-as-sheet) bottom sheet. */
export function TabletSheet({ portrait }: { portrait: boolean }) {
  const t = useWorkspace((s) => s.tablet);
  const setTablet = useWorkspace((s) => s.setTablet);
  const inspectorSheet = !portrait && t.right && t.inspectorAs === 'sheet';
  const which = portrait ? t.sheet : inspectorSheet ? 'inspector' : null;
  if (!which) return null;
  const close = () => (portrait ? setTablet({ sheet: null }) : setTablet({ right: false }));
  const title = which === 'timeline' ? 'Timeline' : panelMeta(which).label;
  let content: ReactNode;
  if (which === 'timeline')
    content = (
      <div className="h-full min-h-[220px]">
        <Timeline compact />
      </div>
    );
  else if (which === 'inspector') content = <InspectorBody />;
  else content = <WsPanelContent panel={which} />;
  return (
    <Sheet testid="tablet-sheet" title={title} snap={t.sheetSnap} onSnap={(sheetSnap) => setTablet({ sheetSnap })} onClose={close}>
      {content}
    </Sheet>
  );
}

/** Landscape timeline dock under the viewport, resizable from its top edge. */
export function TabletTimelineDock({ maxH }: { maxH: number }) {
  const t = useWorkspace((s) => s.tablet);
  const setTablet = useWorkspace((s) => s.setTablet);
  if (!t.bottom) return null;
  const h = Math.min(t.timelineH, maxH);
  return (
    <>
      <DragHandle horizontal label="Timeline height" value={h} set={(v) => setTablet({ timelineH: v })} min={140} max={maxH} dir={-1} />
      <div className="flex shrink-0 flex-col" style={{ height: h }} data-testid="tablet-timeline">
        <div className="ui-scale flex h-[calc(100%/var(--ui-scale,1))] min-h-0 flex-col">
          <Timeline compact />
        </div>
      </div>
    </>
  );
}

/**
 * Contextual bottom toolbar: what can be done with the selection (frame, properties, key,
 * snap, duplicate, delete), or — with nothing selected — add a camera, open the library or the timeline.
 */
export function ContextBar({ compact = false, wrap = false }: { compact?: boolean; wrap?: boolean }) {
  const sel = useEditor((s) => s.selection);
  const kind = useEditor((s) => (s.selection.length === 1 ? s.scene().objects[s.selection[0]]?.kind ?? null : null));
  const name = useEditor((s) => (s.selection.length === 1 ? s.scene().objects[s.selection[0]]?.name ?? '' : s.selection.length ? `${s.selection.length} objects` : ''));
  // compact (small viewport): icon-only 40 px buttons, the label stays as the tooltip / accessible name
  const btn = (icon: string, label: string, run: () => void, testid: string, danger?: boolean) => (
    <button key={testid} type="button" onClick={run} data-testid={testid} title={label} aria-label={label} className={cx('ib flex shrink-0 flex-col items-center justify-center rounded-lg', compact ? 'h-10 w-10' : 'h-11 min-w-[52px] px-1.5 text-[10px]', danger ? 'text-red-300 active:bg-red-500/20' : 'text-ink-100 active:bg-ink-700')}>
      <Icon name={icon} size={compact ? 18 : 17} />
      {!compact && label}
    </button>
  );
  const s = useEditor.getState();
  return (
    <div className={cx('pointer-events-auto flex max-w-full items-center gap-0.5 border border-ink-700 bg-ink-900/92 shadow-xl backdrop-blur [scrollbar-width:none]', wrap ? 'flex-wrap justify-center' : 'overflow-x-auto', compact ? 'rounded-xl p-0.5' : 'rounded-2xl p-1')} role="toolbar" aria-label={sel.length ? `${name} actions` : 'Quick actions'} data-testid="context-bar" data-compact={compact || undefined} data-wrap={wrap || undefined} data-joy-zone="context-bar">
      {sel.length ? (
        <>
          {/* between the sticks the name moves to the tooltip / accessible name: the buttons need the room */}
          {!wrap && <span className={cx('shrink-0 truncate font-semibold text-accent', compact ? 'max-w-[72px] px-1.5 text-[10px]' : 'max-w-[120px] px-2 text-[11px]')} title={name}>{name}</span>}
          {btn('focus', 'Frame', focusSelection, 'ctx-frame')}
          {btn('settings', 'Properties', openInspector, 'ctx-props')}
          {kind === 'camera' && btn('camera', 'Look', () => (s.setActiveCamera(sel[0]), s.setViewMode('camera')), 'ctx-look')}
          {btn('key', 'Key', keySelection, 'ctx-key')}
          {btn('download', 'Floor', () => snapSelection('floor'), 'ctx-floor')}
          {btn('copy', 'Duplicate', duplicateSelection, 'ctx-dup')}
          {btn('trash', 'Delete', () => (sel.length > 3 ? confirm(`Delete ${sel.length} objects?`) && deleteSelection() : deleteSelection()), 'ctx-delete', true)}
        </>
      ) : (
        <>
          {btn('camera', 'Camera', () => addCamera({ fromView: true }), 'ctx-add-cam')}
          {btn('folder', 'Assets', () => openPanel('assets'), 'ctx-assets')}
          {btn('light', 'Lighting', () => openPanel('lighting'), 'ctx-lighting')}
          {btn('timeline', 'Timeline', openTimeline, 'ctx-timeline')}
        </>
      )}
    </div>
  );
}

/** Narrowest gap between the stick groups that still takes the action bar (3 icon buttons a row). */
const MIN_BETWEEN = 128;

/**
 * Where the action bar goes with the joysticks on: at the bottom, in the gap between the move and
 * the look group (wrapping its icons into rows), when the groups sit side by side with at least
 * MIN_BETWEEN px between them; otherwise null (then it sits just above the sticks). Follows the
 * groups when they are dragged, rescaled or the viewport resizes.
 */
function useBetweenSticks(enabled: boolean, host: React.RefObject<HTMLDivElement | null>): CSSProperties | null {
  const [place, setPlace] = useState<{ left: number; width: number; bottom: number; maxH: number } | null>(null);
  useEffect(() => {
    if (!enabled) {
      setPlace(null);
      return;
    }
    const measure = () => {
      const main = host.current?.parentElement;
      const l = main?.querySelector('[data-testid=stick-group-left]');
      const r = main?.querySelector('[data-testid=stick-group-right]');
      let next: typeof place = null;
      if (main && l && r) {
        const m = main.getBoundingClientRect();
        const a = l.getBoundingClientRect();
        const b = r.getBoundingClientRect();
        const [lg, rg] = a.left <= b.left ? [a, b] : [b, a];
        const sideBySide = lg.right < rg.left && Math.abs(lg.bottom - rg.bottom) < 80;
        const width = Math.floor(rg.left - lg.right - 16);
        if (sideBySide && width >= MIN_BETWEEN) {
          const bottom = Math.round(m.bottom - Math.max(lg.bottom, rg.bottom));
          const maxH = Math.round(Math.max(lg.height, rg.height));
          next = { left: Math.round(lg.right - m.left + 8), width, bottom, maxH };
        }
      }
      setPlace((p) => (p === next || (p && next && p.left === next.left && p.width === next.width && p.bottom === next.bottom && p.maxH === next.maxH) ? p : next));
    };
    measure();
    const t = setInterval(measure, 400);
    window.addEventListener('resize', measure);
    return () => {
      clearInterval(t);
      window.removeEventListener('resize', measure);
    };
  }, [enabled, host]);
  return place ? { left: place.left, width: place.width, bottom: place.bottom } : null;
}

/** Viewport overlays of the tablet: floating camera strip (collapsible) and the contextual bar. */
export function TabletViewportOverlay() {
  const camBar = useWorkspace((s) => s.tablet.camBar);
  const setTablet = useWorkspace((s) => s.setTablet);
  const joysticks = useEditor((s) => s.ui.joysticks);
  const stickScale = useWorkspace((s) => s.tablet.sticks.scale);
  const compact = useCompactViewport();
  const ref = useRef<HTMLDivElement>(null);
  useTopInset(ref);
  // the action bar sits just above the sticks (their height follows the stick scale), not at a fixed 10.5rem
  const ctxBottom = joysticks ? `calc(max(1rem, env(safe-area-inset-bottom)) + ${stickPx(stickScale * (compact ? COMPACT_STICK : 1)) + 8}px)` : 'calc(0.75rem + env(safe-area-inset-bottom))';
  // with the sticks on, the bar goes down between them when they leave room
  const between = useBetweenSticks(joysticks, ref);
  return (
    <>
      {/* below the viewport toolbar, however tall it wraps (--vp-tb is measured by the toolbar) */}
      <div ref={ref} className="pointer-events-none absolute inset-x-2 top-[calc(var(--vp-tb,3.4rem)+6px)] z-20 flex justify-center" data-joy-zone="camera-bar" data-compact={compact || undefined}>
        <div className="flex max-w-full items-start gap-1">
          <button type="button" aria-expanded={camBar} title={camBar ? 'Hide camera controls' : 'Show camera controls'} onClick={() => setTablet({ camBar: !camBar })} className={cx('pointer-events-auto grid shrink-0 place-items-center rounded-xl border border-ink-700 bg-ink-900/90 text-ink-200 shadow-lg backdrop-blur', compact ? 'h-9 w-9' : 'h-10 w-10')} data-testid="cam-bar-toggle">
            <Icon name={camBar ? 'chevdown' : 'camera'} size={16} />
          </button>
          {camBar && (
            <div className="min-w-0">
              {/* small viewport: the short (icon) strip; manual focus and key navigation stay under "More" */}
              <CameraControlsBar layout={compact ? 'phone' : 'tablet'} floating />
            </div>
          )}
        </div>
      </div>
      {between ? (
        <div className="pointer-events-none absolute z-20 flex items-end justify-center" style={between} data-testid="context-bar-slot" data-place="between-sticks">
          <ContextBar compact wrap />
        </div>
      ) : (
        <div className="pointer-events-none absolute inset-x-0 z-20 flex justify-center px-2" style={{ bottom: ctxBottom }} data-testid="context-bar-slot" data-place={joysticks ? 'above-sticks' : 'bottom'}>
          <ContextBar compact={compact} />
        </div>
      )}
    </>
  );
}

export { WS_PANELS };
