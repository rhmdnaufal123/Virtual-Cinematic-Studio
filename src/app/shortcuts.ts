import { useEffect } from 'react';
import { cyclePresentation } from '@/ui/adaptive/uiCustom';
import { useEditor } from './store';
import { addCamera, captureShot, deleteSelection, duplicateSelection, focusSelection, keySelection, snapSelection, toggleFocusView } from './actions';
import { saveProject } from '@/project/ProjectIO';
import { quickScreenshot } from '@/export/Exporters';

function typing(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
}

/**
 * Global editor shortcuts. Navigation keys (WASD/QE/arrows/Shift/Ctrl) are handled by the
 * engine; these cover editing, playback and panels. Gizmo modes use 1–4 so they never clash
 * with WASD flying.
 */
export function useShortcuts() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e)) return;
      const s = useEditor.getState();
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const handled = () => e.preventDefault();
      if (mod) {
        if (k === 'z' && !e.shiftKey) return handled(), s.undo();
        if ((k === 'z' && e.shiftKey) || k === 'y') return handled(), s.redo();
        if (k === 's' && e.shiftKey) return handled(), void captureShot();
        if (k === 's') return handled(), void saveProject();
        if (k === 'd') return handled(), duplicateSelection();
        if (k === 'g' && e.shiftKey) {
          const id = s.selection[0];
          if (id && s.scene().objects[id]?.kind === 'group') s.ungroup(id);
          return handled();
        }
        if (k === 'g') return handled(), s.groupObjects(s.selection);
        if (k === 'a') return handled(), s.select(s.scene().order);
        if (k === 'i') return handled(), s.setUi({ dialog: 'import' });
        if (k === 'r') return handled(), s.setUi({ dialog: 'render' });
        if (k === 'c' && e.shiftKey) return handled(), addCamera({ fromView: true });
        if (k === 'l' && e.shiftKey) {
          handled();
          const next = cyclePresentation();
          return s.toast(`Interface: ${next === 'auto' ? 'Auto (follow this device)' : next[0].toUpperCase() + next.slice(1)}`, 'info', 1500);
        }
        return;
      }
      if (e.altKey) return;
      switch (e.key) {
        case 'Delete':
        case 'Backspace':
          return handled(), deleteSelection();
        case 'Escape':
          // Escape that closes a dialog or an open menu must not also clear the selection
          if (s.ui.dialog || document.querySelector('[role=menu]')) return;
          if (s.ui.focusView && !s.selection.length) return toggleFocusView(false);
          return s.select([]);
        case ' ':
          return handled(), s.setPlaying(!s.playback.playing);
        case 'Home':
          return handled(), s.setFrame(0);
        case 'End':
          return handled(), s.setFrame(s.scene().timeline.durationFrames);
        case ',':
          return s.setFrame(Math.round(s.playback.frame) - 1);
        case '.':
          return s.setFrame(Math.round(s.playback.frame) + 1);
        case 'F12':
          return handled(), void quickScreenshot();
        case '?':
          return s.setUi({ dialog: 'shortcuts' });
      }
      switch (k) {
        case '1':
          return s.setGizmoMode('select');
        case '2':
          return s.setGizmoMode('translate');
        case '3':
          return s.setGizmoMode('rotate');
        case '4':
          return s.setGizmoMode('scale');
        case 'f':
          return e.shiftKey ? toggleFocusView() : focusSelection();
        case 'j':
          return snapSelection(e.shiftKey ? 'surface' : 'floor');
        case 'k':
          return keySelection();
        case 'c':
          return s.setViewMode(s.viewMode === 'camera' ? 'perspective' : 'camera');
        case 'p':
          return useEditor.setState((st) => void (st.pip = !st.pip));
        case 'g':
          return s.setOverlay('grid', !s.overlays.grid);
        case 'm': {
          const f = Math.round(s.playback.frame);
          return s.mutateScene((sc) => void sc.timeline.markers.push({ id: `mk_${Date.now()}`, frame: f, label: `Marker ${sc.timeline.markers.length + 1}`, color: '#f5a524', cameraId: null }));
        }
        case 'l':
          return useEditor.setState((st) => void (st.gizmoSpace = st.gizmoSpace === 'world' ? 'local' : 'world'));
        case 'o':
          return s.setNav({ mode: s.nav.mode === 'fly' ? 'orbit' : 'fly' });
        case 't':
          return s.setUi({ timelineOpen: !s.ui.timelineOpen });
        case 'b':
          return s.setUi({ storyboardOpen: !s.ui.storyboardOpen });
        case 'n':
          return s.setUi({ rightOpen: !s.ui.rightOpen });
      }
      // numpad views
      if (e.code === 'Numpad5') s.setViewMode('perspective');
      else if (e.code === 'Numpad0') s.setViewMode('camera');
      else if (e.code === 'Numpad7') s.setViewMode('top');
      else if (e.code === 'Numpad1') s.setViewMode('front');
      else if (e.code === 'Numpad3') s.setViewMode('side');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

export const SHORTCUTS: Array<[string, Array<[string, string]>]> = [
  [
    'Navigation (viewport)',
    [
      ['RMB drag', 'Look around (fly)'],
      ['W A S D', 'Move forward / left / back / right'],
      ['Q / E', 'Down / up'],
      ['Arrow keys', 'Move forward/back, turn'],
      ['Shift / Ctrl (held)', 'Faster / slower'],
      ['MMB drag', 'Pan'],
      ['Alt + LMB drag', 'Orbit around pivot'],
      ['Wheel', 'Dolly (in camera view: zoom focal length)'],
      ['O', 'Toggle fly / orbit mode'],
      ['F', 'Frame selection'],
      ['Shift+F', 'Fullscreen viewport (Esc leaves)'],
      ['Ctrl+Shift+L', 'Switch interface: Auto → Desktop → Tablet → Phone'],
      ['Gamepad', 'Left stick move · right stick look · triggers up/down']
    ]
  ],
  [
    'Touch & pen',
    [
      ['1-finger drag', 'Look (fly) / orbit (orbit mode)'],
      ['Pinch', 'Dolly'],
      ['2-finger drag', 'Pan'],
      ['2-finger twist', 'Orbit around pivot'],
      ['Tap', 'Select'],
      ['Long press (or right-click)', 'Context menu for the object under the finger'],
      ['Quick bar (left edge)', 'Undo, redo, frame, duplicate, delete, fullscreen'],
      ['Library card “i”', 'Preview and details'],
      ['Joysticks', 'Left = move, right = look (View → On-screen joysticks)']
    ]
  ],
  [
    'Editing',
    [
      ['1 / 2 / 3 / 4', 'Select / Move / Rotate / Scale tool'],
      ['L', 'Toggle world / local gizmo space'],
      ['Ctrl (while dragging gizmo)', 'Snap'],
      ['Click / Shift+click / Ctrl+click', 'Select / add / toggle'],
      ['Del', 'Delete'],
      ['Ctrl+D', 'Duplicate'],
      ['Ctrl+G / Ctrl+Shift+G', 'Group / ungroup'],
      ['Ctrl+A', 'Select all'],
      ['Ctrl+Z / Ctrl+Y', 'Undo / redo'],
      ['Ctrl+S', 'Save'],
      ['Ctrl+I', 'Import files'],
      ['G', 'Toggle grid']
    ]
  ],
  [
    'Camera, timeline & output',
    [
      ['C', 'Toggle camera view / perspective'],
      ['Numpad 5/0/7/1/3', 'Perspective / camera / top / front / side'],
      ['P', 'Camera preview (PIP)'],
      ['Ctrl+Shift+C', 'New camera from current view'],
      ['Space', 'Play / pause'],
      [', / .', 'Previous / next frame'],
      ['Home / End', 'Start / end'],
      ['K', 'Key selected transforms'],
      ['M', 'Add marker'],
      ['T / B / N', 'Timeline / storyboard / inspector'],
      ['Ctrl+Shift+S', 'Capture storyboard shot'],
      ['Ctrl+R', 'Render dialog'],
      ['F12', 'Quick screenshot']
    ]
  ]
];
