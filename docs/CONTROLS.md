# Controls and layouts

Source: `src/engine/NavigationController.ts`, `src/engine/Engine.ts` (pointer / touch handling),
`src/app/shortcuts.ts`, `src/app/App.tsx`, `src/ui/mobile/Joysticks.tsx`. **Help → Keyboard
shortcuts** (or **?**) shows the same table in the app.

## Layouts

Three presentations of one app, chosen from the viewport size, orientation and pointer (not
the user agent) — details, workspace persistence and tests in [ADAPTIVE_UI.md](ADAPTIVE_UI.md).

| Mode | Layout |
| --- | --- |
| Desktop (mouse / trackpad, ≥ 900 px; touch screens with a long side > 1400 px) | Menu bar, Camera Controls bar, left icon rail + library panel (300 px), viewport with floating toolbars, inspector on the right (330 px), resizable bottom dock (timeline and / or storyboard). Narrower than 1000 px the library and inspector slide over the viewport. |
| Tablet landscape (iPad 11" 1194 × 834, 13" 1376 × 1032) | Compact top bar; panel rail on the left; one panel in a resizable left column; inspector docked right, floating or as a sheet; floating Camera Controls strip; contextual bottom toolbar; timeline dock with a drag handle. Split presets: Viewport only / + Inspector / + Scene / + Timeline / Custom. |
| Tablet portrait (iPad 834 × 1194) | Viewport full width under a compact top bar; every panel — inspector and timeline included — opens as a peek / half / full bottom sheet. |
| Phone portrait (short side < 540 px) | Top bar (project, save status, undo / redo, menu); tool strip and floating camera strip over a full viewport; bottom navigation Scene · Assets · Camera · Lighting · Animation · More opening bottom sheets. |
| Phone landscape | Tools in a left column, navigation in a right rail, sheets open beside the viewport; no top bar (menu and save status in the tool column). |

Settings → Layout can force a presentation. Rotating or resizing never changes the scene, the
selection or the camera, and the viewport is not re-created.

## Viewport navigation (fly mode is the default; **O** toggles orbit)

| Input | Action |
| --- | --- |
| RMB drag | Look around |
| W / A / S / D | Forward / left / back / right (always active, so gizmo tools are on 1–4) |
| Q / E | Down / up |
| Arrow keys | ↑↓ move, ←→ turn |
| Shift / Ctrl held | 3× faster / 4× slower |
| MMB drag | Pan |
| Alt + LMB drag | Orbit around the pivot |
| Wheel | Dolly (wheel up = in); in camera view the wheel zooms a zoom lens within its range (primes don't zoom) |
| Z / X | Roll left / right |
| F | Frame selection |
| Gamepad | Left stick move, right stick look, triggers down / up, bumpers roll, A = faster |

Toolbar → navigation popover: speed presets (very slow 0.5, slow 1.5, normal 4, fast 9, very
fast 20 m/s, or custom), look sensitivity (horizontal / vertical), smoothing, invert Y,
**collision** with environment walls, and **pilot camera** (drive the active cine camera,
see below).

### Piloting a camera on its rig

The Camera Controls bar under the top bar (modes, keyframes, resets, autofocus) is described in
[CAMERA_CONTROLS.md](CAMERA_CONTROLS.md). Tap / click the frame in camera view for touch focus.

Inspector → Camera → Rig & body → *Pilot this camera* (or the navigation popover toggle in
camera view) drives the active camera with the same keys, mouse, sticks and gamepad, limited to
what its support can do. The camera's transform stays its head position; the rig's base is
derived from it, so moving the camera with the gizmo moves the whole rig.

| Support | Move / left stick | Up / down (Q / E, ▲ / ▼) | Look / right stick | Roll |
| --- | --- | --- | --- | --- |
| Tripod | locked (legs stay put) | centre column, 0.35–2.1 m | pan / tilt | locked by default |
| Slider | carriage along the rail only, clamped to the rail length | — | pan / tilt | locked by default |
| Dolly | along the track (clamped) + truck sideways ±1.5 m | pedestal 0.6–1.9 m | pan / tilt | locked by default |
| Jib / crane | swings and booms the arm about its pivot (−35°…65°, head kept above the floor) | boom | remote head pan / tilt | locked by default |
| Gimbal / steadicam | walks at operator height, stabilised | height | pan / tilt (limited) | held level by default |
| Handheld / shoulder | walks at operator height, with the shake setting | height | pan / tilt | allowed (small) |
| Drone | flies in 3D | climb / descend (kept 0.3 m above the floor) | yaw / gimbal pitch | allowed |
| Vehicle | drives / steers on the ground at the mount height | — | pan / tilt | locked by default |

Rig & body also sets the rail / track length, the arm length, the roll lock, *Re-lay* (lay the
track again under the camera along its current heading) and *Reset head & rig* (level the head,
roll 0, centre the carriage, level the arm). Moves are saved (one undo step per move, with the
rig state: carriage travel, arm angles) once the camera settles. Track rails, slider legs and the
crane column stay where the rig stands while the carriage or arm moves; legs, columns and stands
reach the floor under the camera wherever it is moved.

The layout follows rotation and Split View live. Panel state (which library panel, which panels
are open, timeline height, joysticks, interface density) is remembered per device
(`localStorage` `vcs.ui`); panels that would cover the viewport start closed on narrow screens.

**Interface density** (View → Interface): *Auto* uses finger-sized controls on touch screens,
*Touch* always, *Compact* never and narrows the docked panels (248 / 280 px) for more
viewport. With touch sizing every button, menu item, field, chip, switch and slider is at least
44 × 44 px (Apple HIG), the top bar grows to 54 px and the icon rail to 54 px.

**Fullscreen viewport** (Shift+F, the ⛶ button in the viewport toolbar, View menu, or the quick
bar): hides the top bar, panels and timeline; where the browser allows it the page also goes
fullscreen. Esc (with nothing selected) or Shift+F leaves it.

## Touch (iPad / phone)

| Gesture | Action |
| --- | --- |
| 1-finger drag | On a gizmo handle: move / rotate / scale; elsewhere look (fly) or orbit (orbit mode) |
| 2-finger drag | Pan |
| Pinch | Dolly (spread = in) |
| 2-finger twist | Orbit / roll around the pivot |
| Tap | Select; on empty space: deselect |
| Double tap (on an object) | Frame it and open its inspector (side panel, floating window or sheet, per layout) |
| 2-finger tap (quick, fingers still) | Undo |

A two-finger gesture locks to **one** of pinch, twist or pan — whichever moves clearly first
(14 px) — until the fingers lift, so zooming does not also pan or twist. Priority: gizmo handle
→ long press → two-finger gesture → one-finger drag → tap. On touch layouts the gizmo is drawn
larger with wider grab zones; *Precision mode* (tool strip → More) moves in 1 cm / 1° / 1 % steps.

| Gesture | Action |
| --- | --- |
| Long press (550 ms, finger still) | Context menu for the object under the finger, which gets selected: Frame, Properties, Look through (cameras), Aim at… (lights), Snap to floor / onto surface, Keyframe transform, Duplicate, Hide / Show, Lock / Unlock, Delete. On empty space: Add camera from this view, Open library, Undo, Redo. Right-click without dragging opens the same menu with a mouse. |
| Tool strip (phone) / contextual toolbar (tablet) | Phone: Select, Move, Rotate, Scale, Snap, Undo, Redo, Delete, More (World / Local, precision, view, overlays, PiP, joysticks). Tablet: with a selection Frame, Properties, Look (camera), Key, Floor, Duplicate, Delete; without one Camera, Assets, Lighting, Timeline. |
| Joysticks | Left = move, right = look (dead zone + quadratic response), ▲ / ▼ = up / down, ⟲ / ⟳ roll, − / + dolly (or zoom when piloting), the **Gimbal Speed** control (the same value as the Camera Controls speed) — *compact*: a pill with the speed and − / + (×0.8 / ×1.25 per press); *expanded* (⤢): slider + number, presets XS / S / N / F / XF and *Reset ▾* (Reset Speed / Reset Camera Position / Full Camera Reset, see [CAMERA_CONTROLS.md](CAMERA_CONTROLS.md)). When piloting, the bar shows the rig and disabled buttons show what it can't do. Drag the speed control by its ⋮⋮ grip anywhere in the viewport (double-click / double-tap the grip to put it back); on release it moves off the sticks and their buttons, it stays inside the viewport when it is resized or rotated, and its place and mode are remembered on the device (`vcs.gimbalSpeed`). The sticks are drawn above it, so on a tiny landscape phone where the expanded panel cannot fit beside them they still take the touch. Toggle from Settings → Camera sticks, the tool strip's More menu or View → On-screen joysticks. Sticks can be **moved** (Settings → *Arrange*, then drag; positions are kept per device as fractions of the viewport, so they survive rotation), put in **one-handed** mode (both on the left or right) and **resized** (75–125 %). On a narrow phone in portrait the roll / zoom buttons stack above the look stick. |

A pen (Apple Pencil, Wacom) acts as a precise pointer: tap to select, drag gizmo handles,
scrub the timeline and drag keys.

## Editing

| Key | Action |
| --- | --- |
| 1 / 2 / 3 / 4 | Select / move / rotate / scale tool |
| L | World / local gizmo space |
| Ctrl while dragging a gizmo | Snap (grid size, angle and scale steps in the magnet popover) |
| J / Shift+J | Snap selection to the floor / to the surface below |
| Click / Shift+click / Ctrl+click | Select / add / toggle |
| Del | Delete |
| Ctrl+D | Duplicate |
| Ctrl+G / Ctrl+Shift+G | Group / ungroup |
| Ctrl+A | Select all |
| Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z) | Undo / redo |
| Ctrl+S | Save |
| Ctrl+I | Import files |
| G | Grid |

**Snapping by real shape** (magnet popover → Snap selection, or Inspector → Transform → Snap):
objects snap by the world bounds of all their parts, not by their pivot, so a light stand stands
on its feet with the lamp height unchanged, a tripod puts all three legs on the floor and a table
rests on its legs. Modes: *Floor* (location floor or terrain), *Surface* (floor or the top of
whatever is below: a desk, a stage), *Object* (top of another scene object), *Wall* (moved
against the nearest wall within 8 m and turned to face away from it; lights and cameras face into
the room), *Ceiling*, *Grid* (pivot X/Z onto the grid). Inspector → *Snap by* chooses the
reference per object: shape (default), pivot, or pivot with a custom offset. A green contact
outline and a travel line show where an object landed. *Auto-snap to surface after moving* (magnet
popover) runs the surface snap after every move with the gizmo. Objects with a position track get
a key at the current time. Light stands follow the floor below the lamp and stay upright when the
lamp is tilted.

Hierarchy: drag onto an item to parent, Alt-drop to reorder, drop on empty space to unparent,
double-click to rename, eye / lock toggles, filter field.

**Prefabs** (Edit → Save selection as prefab, or Add → Props → Prefabs → Save selection): the
selected objects and their children are stored in the project, positioned around their centre at
floor level, with references between them (a light aimed at a desk, a camera's look-at target)
kept. Click a prefab to place a copy in front of the camera, or drag it into the viewport; each
copy is a group named after the prefab, so it moves as one and can be ungrouped. Prefabs are
saved with the project (JSON / ZIP) and usable in all its scenes. Timeline keyframes are not
part of a prefab, and editing a prefab does not change copies already placed.

## Top bar

Menus (File, Edit, View, Add, Help; one ☰ menu on phones), project / scene name (opens the
project manager) with the save state dot, then: undo, redo, save · play / pause, screenshot
(1080p PNG from the active camera), **render preview** (one frame from the active camera at final
quality, shown in the app; *Save PNG* downloads it) · storyboard, graphics settings, **project
settings** (name, scenes, timeline frame rate and duration, library and storage figures),
**profile & accounts** (cloud account sign-in / sync, connected services such as Sketchfab, this
device) · Render. On phones the screenshot, preview and project settings buttons move into the
☰ → File menu.

## Camera, timeline and output

| Key | Action |
| --- | --- |
| C | Camera view ↔ perspective |
| Numpad 5 / 0 / 7 / 1 / 3 | Perspective / camera / top / front / side |
| P | Picture-in-picture camera preview |
| Ctrl+Shift+C | New camera from the current view |
| Ctrl+Shift+L | Switch interface: Auto → Desktop → Tablet → Phone (top-bar interface button) |
| Space | Play / pause |
| , / . | Previous / next frame |
| Home / End | Start / end |
| K | Key selected transforms |
| M | Add marker |
| T / B / N | Toggle timeline / storyboard / inspector |
| Ctrl+Shift+S | Capture storyboard shot |
| Ctrl+R | Render dialog |
| F12 | Quick screenshot |

Viewport overlays (View menu or toolbar): grid, axes, safe frame, action safe, title safe, rule
of thirds, golden ratio, golden spiral, symmetry, crosshair, horizon, camera frustums, light
helpers, camera path, focus plane, letterbox, and statistics (fps, frame time, draw calls,
primitives, render scale).

Views: perspective, camera, top, front, side (toolbar menu or numpad), plus multi-view
(perspective + top / front / side). Shading: **Lit**, **Clay** (every surface a neutral grey,
to judge light and shadow without textures) and **Wireframe**. Shading affects the editor
viewport (and the PIP) only; renders and exports are always lit.
