# Adaptive UI (desktop, tablet, phone)

One application core with three presentations. Panels, inspector, timeline and library are the
same components everywhere; only their containers and the interaction change.

Source: `src/ui/adaptive/` (`layoutMode.ts`, `workspace.ts`, `routing.ts`, `panels.tsx`,
`Sheet.tsx`, `TabletShell.tsx`, `PhoneShell.tsx`, `SettingsPanel.tsx`), `src/app/App.tsx`,
`src/engine/Gestures.ts`, `src/ui/timeline/Timeline.tsx`, `src/ui/mobile/Joysticks.tsx`.

## Layout engine (`layoutMode.ts`)

`classifyLayout(metrics, override)` from the window width, the visible height
(`visualViewport`, ignoring the on-screen keyboard while typing), the primary pointer (coarse /
fine, hover), touch points and pixel density:

| Rule | Mode |
| --- | --- |
| short side < 540 px, or width < 600 px | phone-portrait / phone-landscape |
| touch-first (coarse pointer, or touch without hover) and long side ≤ 1400 px | tablet-portrait / tablet-landscape |
| width < 900 px (mouse) | tablet |
| otherwise | desktop |

One rAF-coalesced listener set (resize, orientationchange, visualViewport, pointer media
queries) feeds `useLayoutInfo()` / `useLayoutMode()`; components re-render only when the mode or
size changes, never per frame. `<html>` gets `data-platform`, `data-layout-mode` and `--app-vh`.
Settings → Layout → *Presentation*, the top-bar interface button and Ctrl/Cmd+Shift+L override the
detection (`vcs.layoutOverride`; see below).

`App.tsx` keeps `<main>` (viewport, PlayCanvas canvas) at the same position in the React tree in
every mode, so rotating or resizing re-arranges the panels around it without remounting the
engine (checked in the E2E test: the canvas element survives rotation).

## Switching the interface by hand and customising it

**Switch button.** The top bar has an interface button on every layout (`LayoutSwitcher.tsx`).
It shows the device icon and *Auto · Desktop / Tablet / Phone*; the icon turns accent-coloured
when a presentation is forced. Its menu has *Auto (follow this device)*, *Desktop*, *Tablet*,
*Phone*, the saved UI presets and *Customize UI…*. Phone landscape has no top bar, so the same
entries are in the ☰ main menu. **Ctrl/Cmd+Shift+L** cycles Auto → Desktop → Tablet → Phone. On a
tablet or phone, Settings → Layout also has *Customize UI…*. Switching only changes the
presentation: the scene, the selection, the camera and the canvas are kept (checked in the E2E
test).

**Customize UI dialog** (`CustomizeUiDialog.tsx`, store `uiCustom.ts`):

| Group | Settings |
| --- | --- |
| Interface layout | Auto / Desktop / Tablet / Phone; control size (auto, touch 44 px, compact) |
| Theme | Studio (default), Midnight (true black), Slate (softer grey); 7 accent colours or any colour |
| Size | Panel scale 0.85–1.3× (top bar, Camera Controls, library, inspector, timeline, storyboard, tablet rail and docks). The viewport keeps its own resolution. |
| Desktop arrangement | Mirror (library on the right, inspector on the left); library and inspector width (also by dragging the panel's inner edge) |
| Show / hide | Camera Controls bar; viewport toolbar; each Camera Controls group (camera select, modes, focus, keyframe buttons, reset, settings, status) |
| My UI presets | Save under a name (same name replaces it), apply (also from the switch menu), delete; export / import as `vcs-ui.json`; reset to default (keeps the presets) |

How it works: the theme and accent overwrite the Tailwind 4 colour variables
(`--color-ink-*`, `--color-accent`, `--color-accent-600`) on `<html>`, so every existing utility
(`bg-ink-850`, `text-accent`, `bg-accent/10`, …) follows; the Studio theme removes the overrides.
Panel scale is CSS `zoom` through `--ui-scale` on the panels only; a drag on a panel edge divides
the pointer movement by the scale so the edge stays under the pointer. Everything is kept per
device in `localStorage` (`vcs.uiCustom`, `vcs.uiPresets`; the presentation in
`vcs.layoutOverride`, the control size in `vcs.ui`). Nothing is written to the project or the
scene.

Limits: there is no light theme (some panels and the viewport overlays use fixed dark colours);
the order of panels and toolbar buttons cannot be rearranged (only mirrored and hidden); the
`zoom` scaling was checked in Chromium only (Safari has supported `zoom` for a long time, but it
was not tested on a real iPad).

## Workspace store (`workspace.ts`)

Per platform, saved on the device (`vcs.ws.tablet`, `vcs.ws.phone`, `vcs.ws.last`), restored on
the next visit, merged over defaults so new fields get their defaults:

- tablet: split preset, left panel, inspector open + presentation (side / floating / sheet),
  dock widths, timeline height, floating window rect, portrait sheet + snap, camera strip,
  custom split, sticks;
- phone: open tab, sheet snap, Scene view (objects / inspector), asset category, More panel,
  camera strip, sticks.

It is UI state only: nothing in it touches the scene or the project, and changes record no undo
step. The desktop keeps its existing panel prefs (`vcs.ui`). Settings → *Reset workspace*.

`routing.ts` (`openPanel`, `openInspector`, `openTimeline`, `closePanel`) sends "open the
inspector / library / timeline" to where the current layout shows it — used by the context
menu, the double tap and the toolbars.

## Tablet

Landscape: panel rail (Scene, Inspector, Assets, Online, Characters, Environment, Lighting,
Camera, Animation, Materials, Storyboard, Settings, Timeline) → one panel in a resizable left
column; inspector docked right (resizable), floating (drag by title, resize from the corner) or
as a bottom sheet; timeline docked under the viewport with a drag handle. With both side docks
open each is capped so the viewport keeps about half the width. Split presets in the rail's
workspace menu: Viewport only, Viewport + Inspector, Viewport + Scene, Viewport + Timeline,
Custom (*Save current as Custom*). Portrait: every panel opens as a bottom sheet, the timeline
as its own sheet. Floating Camera Controls strip (collapsible) and a contextual bottom toolbar.

### Small viewport (compact overlays)

The floating controls follow the size of the **viewport**, not of the screen
(`src/ui/viewport/viewportSize.ts`, measured with a ResizeObserver on the viewport host). Below
760 px wide or 500 px tall — e.g. an iPad 11 in landscape with the library column and the
inspector docked (≈ 580 × 535 px left for the picture) — they switch to compact forms:

- Camera Controls strip: the short icon strip (camera, mode, play, keyframe edit, AF, add key,
  readout chip, reset); manual focus and keyframe previous / next / update stay under **More**,
  so keyframe editing is still there. The strip is placed under the viewport toolbar using the
  toolbar's measured height (`--vp-tb`), so the two never overlap.
- Contextual action bar: icon-only 40 px buttons (the label is the tooltip / accessible name),
  the object name shortened.
- With joysticks on (any viewport size) the action bar goes **down between the move and the look
  group**, its icons wrapped into rows (the object name moves to the tooltip). The gap is measured
  from the stick groups themselves, so it follows dragged groups, the stick scale and resizes;
  when the groups are stacked (one-handed) or leave less than 128 px, it sits just above the
  sticks instead. In camera view the timecode · HFOV · DOF line then joins the top HUD so the
  bottom edge stays free.
- Joysticks: sticks at 0.8 × the user's stick scale (96 px at scale 1), up / down / roll / zoom
  buttons 38 px. Phone layouts are not affected.
- The plain "PERSPECTIVE" tag is dropped; Top / Front / Side and Multi-view still show.

Docked panels and sheets never scroll sideways: their scroll areas clip horizontally, and the
`Slider` row (range + number field) shrinks with a narrow inspector instead of pushing the
number field out (it used to keep the range input's ~130 px default width, which made the
inspector pan left / right on an iPad with both docks open).

The PiP label is placed from the rectangle the engine actually drew the PiP in
(`engine.pipStatus.box`), just outside the picture, so it can no longer drift away from the
image. On WebGPU the compose pass's uv runs from the top (PlayCanvas flips `getImageEffectUV`
there), so `PipCompositeEffect` flips the rect's y on WebGPU — without it the PiP was drawn in
the opposite half of the view from its label. Verified on WebGL 2 here; the WebGPU path follows
the PlayCanvas shader source and the reported iPad screenshot, not a run on a real iPad.
Nothing in the scene changes with any of this: it is layout only.

## Phone

Portrait: top bar (project · save status · undo / redo · menu), tool strip (Select, Move,
Rotate, Scale, Snap, Undo, Redo, Delete, More), floating camera strip (camera, Manual /
Preview / Keyframe, AF, Add Key, focus distance · aperture · ISO · shutter read-out, reset,
settings), bottom navigation and sheets:

- **Scene**: objects list, or the selection's inspector with section chips (Transform, Lens,
  Focus, Shadow… — whatever the selected object's inspector has).
- **Assets**: category chips Characters, Props, Environments, Locations (Sketchfab browser),
  HDRI and Textures (Poly Haven), Materials, Lighting, Cameras, Online, My files; 2-column
  cards with rendered / downloaded thumbnails; Import in the sheet header.
- **Camera**: camera settings (movement, reset, keyframes, focus, focus pull), bodies, lenses.
- **Lighting**: the selected light's controls, quick presets, fixtures.
- **Animation**: the timeline with full key editing, camera-move generator. Not a sheet: a dock
  under the viewport (portrait and landscape), so the viewport and the camera view shrink to the
  room above it instead of being covered. Drag its top handle to resize (remembered); the
  transport controls become one scrolling row, and the joysticks use their smallest size while the
  viewport is under 300 px tall.
- **More**: Online, Environment, Materials, Looks / FX, Storyboard, Settings, Render, Graphics,
  Projects, Import, Accounts, Controls.

Sheets snap to peek (96 px) / half / full: drag the grabber, flick to jump, tap it to cycle,
drag below the peek to close. Landscape: tools in a left column, navigation rail on the right,
sheets open beside the viewport. Both columns add the display's safe-area inset (camera hole /
rounded corners on an edge-to-edge Android app) to their width, so no tool is clipped.

## Timeline on touch

Swipe an empty lane to scroll sideways, pinch the lanes to zoom (the frame under the fingers
stays put), drag the ruler to move the playhead, tap a key to select it (Multi = each tap adds
/ removes), drag keys to move them, long-press a key for its menu (go to, select the frame,
duplicate to playhead, interpolation, delete). The key panel edits frame, interpolation,
duration to the next key (moving the later keys), position / rotation, and for camera keys the
focus distance, aperture and focal length keyed at that frame. Exposure (ISO / shutter / ND) is
a camera setting, not an animation track, and is shown as such.

## Lighting quick presets

Three Point, Studio Softbox, Rembrandt, Butterfly, Split, Rim, Product — each places real light
objects (rendered PlayCanvas lights) through the lighting template system, grouped, around the
selected subject relative to the active camera.

## Performance

- Layout changes are rAF-coalesced; no per-frame React work from the layout system.
- Top bar, viewport toolbar and phone tools subscribe to the fields they show; playback does not
  re-render them per frame (E2E: ≤ 8 DOM mutations in the top bar over 2 s of playback, 0 in the
  rail).
- Panel open + close: ~90 ms React render + commit for the Assets panel (median of 20, E2E).
- No heap growth after 20 open / close cycles (after GC).

## Tests

- Unit: `tests/adaptive-layout.test.ts` — layout classification (phones, iPads, desktop, touch
  monitor, override), split presets, sheet snapping, gesture classification, workspace
  persistence and reset.
- Unit: `tests/ui-custom.test.ts` — customisation sanitising (clamps, unknown values), theme
  variables written / cleared, camera-bar groups, presets (save / replace by name / apply /
  delete), export → import round trip, foreign files refused, the Ctrl+Shift+L cycle.
- E2E for the switch button and the Customize UI dialog (38 checks, desktop 1440 × 900 and
  iPhone 13 emulation): see `docs/TESTING.md`.
- E2E (Playwright, Chromium with SwiftShader, device emulation; not real devices): phone
  portrait / landscape, iPad Pro 11 landscape / portrait, desktop 1440 × 900 — overlap and
  offscreen checks of the floating controls, sheets, tabs, asset thumbnails, quick lighting
  preset → real lights, key panel, long-press key menu, two-finger-tap undo, rotation keeps
  selection / camera / scene / open tab and the canvas, docks and drag handles, split presets,
  floating inspector, contextual toolbar, workspace restored after reload, toggle timing,
  playback re-render check, heap check.

## Not supported / limits

- Apple Pencil: treated as a precise pointer (pen events); no pressure or hover features.
- No real-device testing in this environment (no iPad / iPhone hardware); everything above was
  verified in device emulation.
- The phone tool strip uses 40 px targets (9 tools must fit 375 px); everything else is ≥ 44 px.
- Exposure is not keyable (not an animation track).

### Menus with on/off settings

Overlay items (Overlays & guides, in the viewport toolbar, the top bar's View menu and the phone's
More tools) are `menuitemcheckbox` items with `keepOpen`: a tap switches the setting and the menu
stays open, so several overlays can be switched in a row; the check marks follow the store. Their
click handler reads the live store state, not the snapshot the menu was rendered from.

### Pointer positions under the panel scale

Customize UI → scale applies CSS `zoom` to the top bar, docked panels and the timeline. Inside a
zoomed box layout values are in the box's own px while `clientX` is in viewport px, so pointer
code converts with `localFrame` / `localFraction` / `cssZoom` (`src/ui/components/zoom.ts`): the
timeline (scrub, key / cut / marker / audio / end drags, pinch, swipe, key and shot menus) and the
focus curve editors. The helpers detect whether the browser reports zoomed or unzoomed rects.

