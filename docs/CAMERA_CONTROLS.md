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

**Areas**: Center, Wide, Zone (movable, sized), Spot, Selected object, Touch (tap point).
**Tracking**: *Focus target* (pick an object), *Track selected object*, *Clear target*. In AF-C
a tap on an object starts tracking it. A tracked target that is hidden, deleted or leaves the
frame is **lost**: the lens holds the last distance and the indicator turns red.

**Parameters**: focus speed (Slow 1.4 s, Normal 0.55 s, Fast 0.18 s, Custom), transition
(Smooth: critically damped, no overshoot; Ease; Linear: constant ring speed), sensitivity
(refocus threshold, in diopters), hold time, priority (nearest, centre, focus target), min / max
distance.

**How it measures** (honestly): about 15 times per second the engine casts CPU rays from the
camera head through the area's sample points (1–25 rays), against the location's triangles
(the snapping grid), the ground height field and the bounding boxes of every visible mesh part
(each tagged with its object). Objects win over set geometry; the priority picks among them.
Distances are along the optical axis (the focal plane). It is not image-based contrast or
phase-detection AF, and mesh-part boxes are coarser than the real silhouettes.

**Lens servo**: moves in diopter space (1 / distance), like a real focus ring, with the chosen
speed and transition. States: Idle, Searching (white), Focusing (amber), Locked (green),
Failed (red).

**Indicators** (camera view only, never in renders): the area (box / circle), the subject marker,
a dashed tracking box, a pulse while hunting, and a label with mode, state, distance and subject.
The camera HUD shows the live distance (`⌀ 3.93 m AF`).

**Depth of field**: the AF distance replaces the focus distance in `resolveOptics`, so the real
DOF pipeline (aperture, focal length, sensor size / circle of confusion, bokeh quality) uses it
in the viewport, previews and renders; the DOF readout (near–far) follows it.

**Precedence**: a running focus pull > a keyed focus track during playback / capture > AF >
the focus track (unless manually held) > the stored distance. AF never writes the stored MF
distance; switching AF → MF keeps the distance the lens is at.

**Touch focus**: tap the frame in camera view. With AF on, the focus point moves there (AF-C also
tracks the object tapped). In MF a tap is a one-shot "push AF": the lens pulls to what is under
the finger and stays manual.

### Focus pull

Inspector → Camera → *Focus & autofocus* → *Focus pull*: start and end focus distances (typed,
or filled from *Target A* / *Target B*: the focal-plane distance to that object at the start /
end frame, animation included), duration and focus ease. *Preview pull* runs it live (ending in
MF at the end distance); *Record to timeline* writes focus-distance keys at the playhead and at
the end, with the chosen ease on the first key, so it plays and renders from the timeline over
autofocus.
