import { useEditor, type LeftPanel } from '@/app/store';
import { layoutInfo } from './layoutMode';
import { splitFor, useWorkspace, type PhoneTab, type WsPanel } from './workspace';

/**
 * Where a panel opens depends on the presentation: the desktop library column / inspector,
 * the tablet's docks, floating window or bottom sheet, or the phone's bottom-navigation tab.
 * Every "open the inspector / library / timeline" in the app goes through here, so a context
 * menu item, a double tap or a toolbar button does the right thing on each device.
 */

const PHONE_ASSET_CAT: Partial<Record<WsPanel, string>> = { assets: 'imported', online: 'online', characters: 'characters', props: 'props', environment: 'environments', materials: 'materials' };

export function phoneTabFor(p: WsPanel): { tab: PhoneTab; extra: Partial<ReturnType<typeof useWorkspace.getState>['phone']> } {
  if (p === 'scene') return { tab: 'scene', extra: { sceneView: 'objects' } };
  if (p === 'inspector') return { tab: 'scene', extra: { sceneView: 'inspector' } };
  if (p === 'camera') return { tab: 'camera', extra: {} };
  if (p === 'lighting') return { tab: 'lighting', extra: {} };
  if (p === 'animation') return { tab: 'animation', extra: {} };
  const cat = PHONE_ASSET_CAT[p];
  if (cat) return { tab: 'assets', extra: { assetCat: cat } };
  return { tab: 'more', extra: { morePanel: p } };
}

export function openPanel(p: WsPanel) {
  const info = layoutInfo();
  const ws = useWorkspace.getState();
  if (info.platform === 'desktop') {
    const s = useEditor.getState();
    if (p === 'inspector') s.setUi({ rightOpen: true });
    else if (p === 'shots') s.setUi({ storyboardOpen: true });
    else if (p === 'settings') s.setUi({ dialog: 'graphics' });
    else {
      const lp = toLeftPanel(p);
      if (lp) s.setUi({ leftPanel: lp, leftOpen: true });
    }
    return;
  }
  if (info.platform === 'phone') {
    const { tab, extra } = phoneTabFor(p);
    const snap = ws.phone.tab === tab ? ws.phone.snap : ws.phone.snap === 'peek' ? 'half' : ws.phone.snap;
    ws.setPhone({ tab, snap, ...extra });
    return;
  }
  // tablet
  const t = ws.tablet;
  if (info.orientation === 'portrait') {
    ws.setTablet({ sheet: p, sheetSnap: t.sheet ? t.sheetSnap : 'half' });
    return;
  }
  if (p === 'inspector') {
    // landscape: `right` = inspector open; the presentation (side dock / floating / sheet) decides where it shows
    ws.setTablet({ right: true, split: splitFor(t.left, true, t.bottom) });
    return;
  }
  ws.setTablet({ left: p, split: splitFor(p, t.right, t.bottom) });
}

export function openInspector() {
  openPanel('inspector');
}

/** Close a panel wherever it is shown. */
export function closePanel(p: WsPanel) {
  const info = layoutInfo();
  const ws = useWorkspace.getState();
  if (info.platform === 'desktop') {
    const s = useEditor.getState();
    if (p === 'inspector') s.setUi({ rightOpen: false });
    else s.setUi({ leftOpen: false });
    return;
  }
  if (info.platform === 'phone') {
    ws.setPhone({ tab: null });
    return;
  }
  const t = ws.tablet;
  if (t.sheet === p) ws.setTablet({ sheet: null });
  if (p === 'inspector') ws.setTablet({ right: false, split: splitFor(t.left, false, t.bottom) });
  else if (t.left === p) ws.setTablet({ left: null, split: splitFor(null, t.right, t.bottom) });
}

export function openTimeline() {
  const info = layoutInfo();
  const ws = useWorkspace.getState();
  if (info.platform === 'desktop') useEditor.getState().setUi({ timelineOpen: true });
  else if (info.platform === 'phone') ws.setPhone({ tab: 'animation', snap: ws.phone.snap === 'peek' ? 'half' : ws.phone.snap });
  else if (info.orientation === 'portrait') ws.setTablet({ sheet: 'timeline', sheetSnap: 'half' });
  else ws.setTablet({ bottom: true, split: splitFor(ws.tablet.left, ws.tablet.right, true) });
}

/** Desktop left-panel id for a workspace panel (the desktop keeps its own library rail). */
export function toLeftPanel(p: WsPanel): LeftPanel | null {
  const map: Partial<Record<WsPanel, LeftPanel>> = { scene: 'hierarchy', assets: 'assets', online: 'online', characters: 'characters', props: 'props', environment: 'environments', lighting: 'lighting', camera: 'cameras', animation: 'animation', materials: 'materials', effects: 'effects' };
  return map[p] ?? null;
}

