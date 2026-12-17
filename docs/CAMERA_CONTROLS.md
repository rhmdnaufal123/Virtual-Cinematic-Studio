# Camera Controls: modes, keyframes, resets and autofocus

The **Camera Controls** bar sits directly under the top bar, full width, on every layout. It
never covers the viewport (the viewport starts below it). From left to right:

| Control | What it does |
| --- | --- |
| Camera select | Chooses the active camera (and looks through it). The dot shows the camera is live in the viewport. |
| Manual | Manual mode (see below). |
| Preview | Animation Preview: plays / pauses the animation through the active camera. |
| Keyframe Edit | Keyframe Editing mode. |
| AF | Turns autofocus on (AF) and opens the focus panel: MF / AF / AF-C / AF-S, area, tracking, parameters. The coloured dot is the AF state. |
| MF *distance* | Turns autofocus off and opens manual focus (log-scale slider + numeric distance). |
| ◀ / ◆+ / ◆ / ▶ / ⋯ | Previous key, Add Keyframe, Update Keyframe, Next key, more (Delete, Duplicate, Go to keyframe, interpolation of this key and of new keys, Auto key). |
| Reset | Reset Speed / Reset Camera Position / Full Camera Reset, duration and instant option, *Save current as home*. |
| Settings | Movement speed (preset, slider and number: one value), sensitivity, smoothing, default interpolation, reset duration. |

The right end shows the status: mode, *Playing*, the AF state, an **Unkeyed** chip when the
camera has changes not written to its keys (click it to Update / Add the keyframe), and the key
count. Every button has a tooltip on desktop.

* **iPad**: every control is at least 44 × 44 px; the bar scrolls horizontally when it doesn't fit.
* **Phone**: icon-only bar with a **⋯ More** button that holds the keyframe tools and manual focus.

Panels open as floating cards (above the joysticks and viewport strips) and close on Esc or a
tap outside.

## Modes (`camControl.mode`)

| Mode | Joystick / keys / gizmo | Animation |
| --- | --- | --- |
| **Manual** | Always move the camera; the move is the camera's pose. | Paused: the camera's keyed tracks do not override it, so adding a keyframe never locks the camera. Keys are only changed by *Add / Update Keyframe*. |
| **Animation Preview** | Moving the camera while paused switches to Keyframe Edit at that frame. | Playback follows the animation exactly; the joystick cannot permanently change it. |
| **Keyframe Edit** | Moves the camera from the pose the animation shows at the playhead. | The move is *held* over the animation (marked **Unkeyed**) until *Update Keyframe* (key at the playhead) or *Add Keyframe* writes it; changing frame, playing or switching mode discards an unwritten hold. Other keys never change. |

*Auto key* (off by default) writes the key at the playhead as soon as a manual move settles.
Pressing Play selects Preview; clicking a camera key in the timeline selects Keyframe Edit at
that key.

Input priority: playback/capture > a running reset (cancelled the moment the user moves) > the
user's live input > the animation. Gizmo moves of an animated object are held the same way
(they are no longer auto-keyed unless Auto key is on).

### Keyframe buttons

* **Add Keyframe**: writes position + rotation, focal length, focus distance and aperture at the
  playhead (one undo step), with the *new keys* interpolation.
* **Update Keyframe**: overwrites the key at the playhead with the camera's current values
  (disabled when there is no key at the playhead).
* **Delete / Duplicate**: delete the camera's keys at the playhead / copy them one second later
  (next free frame).
* **Previous / Next / Go to**: move the playhead to a key and switch to Keyframe Edit.

### Interpolation

Linear, Ease In, Ease Out, Ease In Out, Smooth (Catmull-Rom through neighbouring keys), Bezier
(editable handles in the curve view) and Step (hold). Ease In / Out / In Out are cubic-Bézier
presets (`0.42,0,1,1` / `0,0,0.58,1` / `0.42,0,0.58,1`). The choice applies to all camera
tracks: position, rotation, focal length (FOV), focus distance and aperture.

## Up / down (▲ ▼, E / Q) on a piloted camera

▲ ▼ change the head height within the support's range above the ground below the camera
(tripod column 0.35–2.1 m, dolly 0.6–1.9 m, handheld 0.2–2.1 m, gimbal 0.25–2.2 m, steadicam
0.4–2.0 m, shoulder 1.0–1.85 m, drone 0.3–500 m); on a jib / crane they boom the arm; a slider
and a vehicle have no height control and the buttons are disabled there. Walking supports raise
and lower at 0.15 × the movement speed (0.6 – 3 m/s), so the lift keeps up with a fast walk.
At a limit the button shows **MAX** / **MIN** with the reason in its tooltip, and the first press
against it shows a message naming the limit and the camera's current height — e.g. a camera
placed at 2.6 m and then switched to Handheld can only come down until it is back under 2.1 m.
Nothing is moved or clamped by itself.

## Resets (joystick *Reset ▾* menu and the toolbar Reset panel)

| Reset | Changes | Keeps |
| --- | --- | --- |
| **Reset Speed** | Movement speed back to Normal (4 m/s). The joystick slider, the number field, the Settings panel and the navigation controller all read the same store value. | Pose, sensitivity, everything else. |
| **Reset Camera Position** | The camera eases (cubic in-out, default 0.8 s; instant option) back to its home pose: the pose it had when the project loaded, or the one saved with *Save current as home* (stored in the project). In the editor view the view returns to its default pose. | Speed and all settings. |
| **Full Camera Reset** | Pose (as above), speed, and every control setting (sensitivity, smoothing, invert, collision, fly mode) back to their defaults. | Keys, lens and focus. |

Resets respect the rig: a tripod's legs stay where they are (only the column height and the
head pan / tilt return); a slider / dolly carriage returns to the track centre; a jib / crane
arm returns level about its pivot; gimbal / handheld / drone / vehicle supports return to the
home position within their height range. Roll returns to 0 when the head's roll is locked.
Touching the controls during the ease stops it where it is. A finished reset is saved as one
undo step.

## Autofocus (`src/camera/Autofocus.ts`, engine `stepFocus`)

**Modes**: MF (manual), AF (refocuses when a different subject persists for the *hold* time),
AF-C (continuous: follows moving subjects), AF-S (focuses once, then locks; *Refocus* or a tap
focuses again). *Lock focus* freezes any AF mode.

**Areas**: Center, Wide (sized), Zone (movable, sized), Spot, Selected object, Touch (tap
point). One definition (`focusAreaShape`) gives both the shape drawn on the frame and the region
the rays sample, so the box you see is exactly where autofocus looks. *Area size* scales Zone
(10–100 % of the frame height) and Wide (45–90 % of the gate). A zone or touch point near the edge
is kept inside the frame.

**Focus target and tracking** (what each choice does):

| Choice | AF / AF-C | AF-S | MF |
| --- | --- | --- | --- |
| No target | the focus area, by priority | the focus area, once, then lock | — |
| Target, tracking off | the target wins whenever it is inside the area (choosing a target sets priority *Focus target first*; clearing it returns to *Nearest*) | same, once | used by focus pulls / keys only |
| Target, tracking on | followed anywhere in the frame (dashed box, `TRACK` in the HUD) | focuses on it once, then locks (no live tracking; the panel says so) | — (switching tracking on selects AF-C) |

*Track focus target* tracks the chosen target; only when none is chosen does the selected object
become the target (the selection no longer overrides a chosen target). In AF-C a tap on an object
starts tracking it: a prop or model is tracked at **the point tapped** (stored in the object's own
space, so it moves and turns with it); a character is tracked at its eyes / head.

**Where a subject is focused**: procedural characters at the head; imported rigged characters at
their eye bones (midpoint), else between the head bone and the head-top end, else the top of the
neck chain; unrigged models and props at the middle of their bounds (an imported model's origin
is usually at its feet).

A tracked target is **lost** and the lens holds the last distance (indicator red) when it leaves
the frame (`TARGET OUT OF FRAME`), is hidden behind a wall or another subject
(`TARGET HIDDEN`: a ray from the lens to the tracked point hits something else first), or is
deleted / hidden (`TARGET LOST`). It is reacquired as soon as it is visible again.

**Parameters**: focus speed (Slow 1.4 s, Normal 0.55 s, Fast 0.18 s, Custom), transition
(Smooth: critically damped, no overshoot; Ease; Linear: constant ring speed), sensitivity
(refocus threshold, in diopters), hold time, priority (nearest, centre, focus target), min / max
distance.

**How it measures** (honestly): about 15 times per second the engine casts CPU rays from the
camera head through the area's sample points (1–25 rays) with the same triangle-accurate ray
caster as surface snapping (`SurfaceRaycaster`: the location's triangles, the ground height field
and every visible mesh through a per-mesh BVH). Skinned meshes (imported rigged characters) have
no triangle data on the CPU, and their bounds are far larger than the body, so a ray inside their
bounds must also pass within a limb (a bone segment, radius about 7.5 % of the skeleton height) to
hit them; a ray between arm and hip passes through. Objects win over set geometry; the priority
picks among them. Distances are along the optical axis (the focal plane). It is not image-based
contrast or phase-detection AF.

**Big imported environments** (a concert hall, a whole street as one mesh of millions of
triangles): every static mesh gets a BVH, so focus lands on the nearest *real* surface (a seat
back, a railing) — never on the face of the mesh's bounding box, which made the whole asset one
"subject" before. Meshes up to 200 k triangles are prepared when first hit; larger ones (up to
6 M triangles per mesh) are prepared in a **Web Worker** (`src/engine/bvhWorker.ts`) as soon as the
model loads, so the page keeps running. Until a big mesh is ready, rays look past its bounds and
autofocus **holds** the current focus, showing **PREPARING SURFACES** (HUD) / *preparing surfaces*
(Focus panel) — unless a subject is provably nearer than the pending mesh (Nearest priority) or is
the focus target. Meshes above 6 M triangles keep the bounds approximation (memory). The label
names the part focused on for imported models: *Philharmonie Concert Hall › Seats_Row_03* (the
mesh node's name; generic names such as *Object_12* are left out). Measured in the test container
(SwiftShader, no GPU): 1.64 M triangles in one mesh → worker build done in about 10–20 s, then AF
locks at 1.00 m on the nearest seat back (before: 0.50 m, the box face).

**Lens limits**: no focus (autofocus, keys, tracking) goes closer than the lens' minimum focus
distance (MOD). The lens database lists a MOD only where it is confirmed; otherwise 0.1 m is the
floor. MF may still be set closer (the optics panel then warns).

**Lens servo**: moves in diopter space (1 / distance), like a real focus ring, with the chosen
speed and transition. States: Idle, Searching (white), Focusing (amber), Locked (green),
Failed (red).

**Indicators** (camera view only, never in renders): the area (box / circle), the subject marker,
a dashed tracking box, a pulse while hunting, and a label with mode, state, distance and subject.
The camera HUD shows the live distance (`⌀ 3.93 m AF`).

**Depth of field**: the AF distance replaces the focus distance in `resolveOptics`, so the real
DOF pipeline (aperture, focal length, sensor size / circle of confusion, bokeh quality) uses it
in the viewport, previews and renders; the DOF readout (near–far) follows it.

**Precedence**: a running focus-pull preview > the focus keys (per the *Priority* setting below,
inside the keyed range) > AF > the stored distance. A held manual focus edit at the playhead wins
over the keys until it is keyed or the playhead moves. AF never writes the stored MF distance;
switching AF → MF keeps the distance the lens is at.

**Touch focus**: tap the frame in camera view. With AF on, the focus point moves there (AF-C also
tracks the object tapped, at the point tapped). In MF a tap is a one-shot "push AF": the lens pulls to what is under
the finger and stays manual.

### Animated focus (focus keys)

The camera's *Focus* track (`focusDistance`) is evaluated by `src/camera/FocusAnimation.ts`:

* **Target keys**: a key can focus on an object instead of a fixed distance. Its distance is
  measured at every evaluated frame, from the camera head to the target's focus point where both
  are at that frame (camera and target animation included), plus the key's **offset** (− front
  focus, + back focus). A target that comes up to or passes behind the lens holds at minimum focus
  (continuous, no jump). The stored number is used only if the target is gone or hidden
  (the HUD then says *target missing*).
* **Curves**: Linear, Ease In, Ease Out, Ease In Out, Smooth (through the neighbouring keys, no
  overshoot) and Bezier (handles editable in the key panel and the Focus Pull editor). Step holds.
* **Focus-ring space**: distances blend in dioptres (1/m), so a linear 1 m → 20 m pull changes the
  blur evenly instead of spending most of the move on the far half.
* **Transition time** per key: the previous key holds until that many seconds before this key,
  then the change takes exactly that long.
* **Playhead only**: nothing is carried between frames, so play, pause, resume, scrubbing in any
  order and frame-by-frame renders give the same focus at the same frame.
* **Priority** (Focus Pull editor): *Animated* (default) — the keys drive the lens inside the keyed
  range, playing or paused, in any control mode; *Autofocus* — AF drives while the camera is in
  an AF mode (keys only in MF); *Manual while paused* — the lens as set by hand while paused, the
  keys while playing or rendering.
* **Outside the keyed range** an AF camera returns to autofocus (its previous mode), starting
  from the last keyed distance; an MF camera holds the nearest key like other animated values.
* Each key records the focus mode it was set in (shown in the key panel). *Add Key* links the
  focus key to the AF target while AF tracks one.
* The HUD shows `ANIM HOLD` / `ANIM PULLING`, the distance and the key's target; the Camera
  Controls bar shows *Focus keys* / *Focus pull (keys)*.

Key panel (timeline → select a Focus key): focus target, offset, transition, the ease curve with
draggable Bezier handles, and the camera's animated focus curve over the keyed range (sampled
with the same evaluator; tap / drag on it scrubs).

### Focus pull

Inspector → Camera → *Focus & autofocus* → *Focus pull*: **A** and **B** are a target (with an
offset) or a typed distance (A defaults to where the lens is now), then **hold** (seconds on A
before the pull), **duration**, **focus ease** and the ease curve (drag the handles for Bezier).
*Preview pull* runs the lens move live (ending in MF at the end distance; the preview uses the
targets' distances at the start and end frame). *Record to timeline* writes a key at the playhead
and one after hold + duration (with the duration as its transition time); target keys keep
following their subjects when played. The animated focus curve appears below once keys exist.
