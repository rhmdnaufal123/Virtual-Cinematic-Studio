# Animation, timeline, characters, physics and audio

Source: `src/animation/` (Interpolation, CameraMoves), `src/ui/timeline/Timeline.tsx`,
`src/characters/`, `src/engine/Physics.ts`, `src/audio/`. Tests: `tests/animation.test.ts`.

## Timeline model

A scene's `timeline` holds `fps`, `durationFrames`, `tracks`, `markers`, `audio` clips, `loop`
and `useCameraCuts`.

* **Track** = one animated property of one object:
  `transform` (position + rotation + scale, 9 values), `focalLength`, `focusDistance`,
  `aperture`, `lightOutput`, `lightKelvin`, `opacity`, `sunTime` (time of day).
* **Keyframe** = `{ frame, value[], interp, ease? }`, with `interp` one of:
  * `linear`;
  * `ease-in`, `ease-out`, `ease-in-out`: cubic-Bézier presets (`0.42,0,1,1`, `0,0,0.58,1`,
    `0.42,0,0.58,1`) on the outgoing segment;
  * `bezier`: cubic-Bézier easing on the outgoing segment, handles `[x1, y1, x2, y2]`
    (default ease-in-out `0.42, 0, 0.58, 1`), editable in the curve view;
  * `smooth`: Catmull-Rom through neighbouring keys (non-uniform spacing aware), giving C1
    continuous camera paths;
  * `step`: hold.
* Rotations are unwrapped key to key, so 350° → 10° turns 20°, not 340°.
* Evaluation is pure (`evaluateTimeline(tl, frame)`); the engine applies the result as
  overrides, so scrubbing never changes the document. **K** (or the key buttons in the
  inspector) writes the current value at the playhead.
* Manual edits of an animated object (gizmo, inspector, camera pilot) are *held* over its
  animation until they are keyed or the frame / mode changes, instead of being overwritten the
  next frame or silently changing keys. Camera modes, the keyframe buttons and the default
  interpolation for new keys: [CAMERA_CONTROLS.md](CAMERA_CONTROLS.md).

### Timeline UI

Transport (start / prev / play / next / end, loop, speed 0.25×–2×), SMPTE timecode, key / marker /
cut / capture-shot buttons, interpolation for the selected keys, zoom, ruler scrubbing,
draggable markers (double-click to rename), audio rows with waveforms and volume, key rows with
drag, multi-select (Shift), right-click delete, per-track mute / delete / curve view. The
options menu has *Simulate physics*, *Clear keys / markers* and *Mute audio*. On tablets and
phones the timeline is compact (bottom dock or bottom sheet).

### Timeline length

The frame counter in the transport (`96 / 240 @ 24  10 s`) opens the length panel: seconds or
frames, *−5 s / +5 s / +10 s*, *Fit to animation* (ends just after the last key, cut, marker or
audio start). The accent bar at the end of the ruler can also be dragged; the new length is shown
while dragging. Shortening keeps the playhead inside the timeline. Keys, cuts and markers after the
end are **kept** (the panel lists them) but not played or rendered; lengthening brings them back.
The same length is in Inspector → Project & scene and in Project settings (`src/animation/cuts.ts`
`setDurationFrames`, 1 frame to 2 h).

### Camera cuts and shots (Cameras lane)

A marker with a `cameraId` is a **cut**: from its frame on, playback and rendering go through that
camera when cuts are on. The timeline's **Cameras** lane shows the shots between cuts as coloured
blocks (one colour per camera):

* *Cut to <camera> at playhead* (✂ menu in the transport or **+** in the lane). The first cut also
  pins frame 0 to the camera shown until then, so "A then B" stays A then B whatever camera is made
  active later. A cut at a frame that already has one replaces it. Adding a cut turns cuts on.
* Click a shot: *Look through this shot* (playhead to its start, its camera active, camera view),
  change its camera, or *Remove this cut* (the shot before continues). Before the first cut the
  lane shows a dashed *Active camera* block that can be pinned to a camera.
* Drag the white line at a cut to retime it (it stays between its neighbours).
* *cuts on / off* in the lane (or the camera toggle in the transport): off plays the active camera
  through the whole timeline; the cuts are kept.
* Deleting a camera removes its cuts (undo restores both). Every edit is one undo step.

While paused, the viewport shows the active camera (so Camera Controls edit what you see); cuts
switch the view during playback and in renders (`Engine.renderFrames` reads the same cut list).
Capturing a storyboard shot takes its range from the cut segment under the playhead.

## Camera moves (`CameraMoves.ts`)

30 generated moves, grouped as rotation (Pan Left / Right, Tilt Up / Down, Whip Pan, Dutch
Roll), translation (Dolly In / Out, Truck Left / Right, Pedestal Up / Down, Crane / Jib Up /
Down, Arc Left / Right, Orbit 360°, Tracking Shot), combined (Reveal, Slow Push-In, Pull-Out
Reveal, Drone Fly-over, Drone Rise & Tilt), lens (Zoom In / Out, Crash Zoom, Dolly Zoom,
Rack Focus) and rig feel (Handheld, Steadicam Float).

Each move starts from the camera's current pose at the playhead, takes a duration and an
*amount* (degrees, metres, millimetres or a factor, depending on the move), and writes
ordinary keyframes (transform, focal length, focus distance) or the shake amount. Arcs and
orbits keep aiming at the focus point; the dolly zoom moves the camera and changes the focal
length together so the subject keeps its size. Because moves are just keys they can be
chained, edited in the curve view or combined with hand-set keys.

## Characters (`src/characters/`)

* 22 presets in 15 categories (male / female adult, teenager, child, elderly, police officer,
  doctor, nurse, soldier, business person, construction worker, fantasy, sci-fi, historical,
  background extra), built procedurally (`Mannequin.ts`): height, build, skin tone, clothing
  colours, hair and role accessories (caps, police hat, helmets …).
* 18 clips: Idle, Stand, Walk, Run, Sprint, Sit, Kneel, Lie Down, Jump, Turn, Look Around,
  Talk, Point, Wave, Fight Stance / Punch, Dance, Phone Call, Custom Pose. Clips blend when
  switched; speed and time offset are per character; *root motion* moves walk / run cycles
  through space.
* Look-at (another object or the active camera), head yaw / pitch, expressions (neutral,
  happy, sad, angry, surprised, talking) and **manual posing** of every joint (hips, spine,
  chest, neck, head, shoulders, elbows, hands, hips / knees / feet), which can be keyed.
* Imported rigged GLB characters play their own embedded animations (select the clip in the
  inspector).

## Physics (`Physics.ts`)

Rigid-body dynamics run on **Ammo.js** — the Bullet physics engine compiled to WebAssembly, in
the build the PlayCanvas engine ships (`public/wasm/ammo`, ~1.2 MB, downloaded only the first
time you simulate). **Timeline → Options → Simulate physics** builds a Bullet world from the
scene, steps it at a fixed 240 Hz and bakes the result into transform keys (one per timeline
frame, then thinned where linear interpolation reproduces the motion within 1 mm / 0.2°) from
the playhead on. Baking keeps playback, scrubbing and video export deterministic, and the keys
stay editable. The bake stops when everything has been at rest for ¼ s, or after 8 s.

| Inspector → Physics | |
| --- | --- |
| **Static collider** | Collider of the chosen shape, fitted to the object's own (unrotated) bounds; never moves. |
| **Dynamic rigid body** | Collider of the chosen shape, oriented with the object. Tips, rolls, slides, bounces and collides with other bodies. |
| **Trigger zone** | Doesn't collide. The first frame each dynamic body's centre is inside the object's bounds, a timeline marker *Trigger: body → zone* is added (cue a sound, a cut or an effect). Re-simulating replaces the trigger markers in the baked range. |
| Shape | *Box*; *Sphere* (radius = average half-size); *Cylinder* and *Capsule* (upright, radius = the larger horizontal half-size); *Convex hull* of the mesh vertices (up to ~300 points; hollows are filled; falls back to a box when the mesh has no CPU-side vertex data). |
| Mass | kg; 0 = estimated from the shape's volume at 400 kg/m³ (a hull counts as 60 % of its box). |
| Friction / Bounciness | Coulomb friction (0–1.2) and restitution (0–0.95). |
| Launch velocity / Spin | Initial linear (m/s) and angular (rad/s) velocity in world space — throw, push, topple. |
| Joint | *Hang*: ball joint at the top centre (pendulum, hanging lamp). *Hinge*: vertical hinge on the object's left edge (door). *Link*: ball joint to another object at the point midway between the two centres (chains, trailers; collisions between the pair are off). *Weld*: rigidly fixed to another object. The other object can be dynamic or static; an object without physics acts as a fixed anchor in the world. |

Colliders in the world: the ground / terrain (a triangle mesh sampled every ~0.5 m from the
location's height function around the simulated objects, including sculpted terrain), the
location's collision boxes, static objects, and characters as boxes from their current pose.
Gravity 9.81 m/s².

Not implemented (stated plainly): concave triangle-mesh colliders for dynamic objects (convex
hulls only), joint limits and motors, and two-way interaction between a driven character and
rigid bodies (the character controller below is kinematic: it is blocked by objects but
doesn't push them). Parented objects are not simulated.

### Character controller (`src/engine/CharacterController.ts`)

Inspector → character → **Drive (character controller)**. *Drive* hands the move input —
WASD / arrows, the on-screen left joystick, or a gamepad's left stick — to the character, relative
to the view (the editor camera, or the active camera in camera view); Shift runs, Ctrl creeps.
Looking around still works and the editor camera travels with the character.

* An upright capsule (radius 0.3 m, the character's height) slides along walls, the location's
  collision boxes, props / models and other characters, steps up onto anything up to 35 cm
  (kerbs, stairs, platforms), follows the terrain (sculpted included) and falls off edges with
  gravity. It turns towards where it walks (up to 540 °/s) and accelerates smoothly.
* Speeds: walk 1.4 m/s, run 3.6 m/s (the walk / run clips' own pace), creep 0.7 m/s.
* **Record walk** plays the timeline from the playhead and writes a transform key every frame
  plus a **gait** track (speed, distance walked), both thinned where linear interpolation
  reproduces them; recording stops with *Stop recording*, when playback stops or reaches the end,
  or when a loop wraps. The gait track blends idle → walk → run by speed and phases the cycles by
  distance, so feet keep pace with the ground and stand still when the character stops; while
  it has keys it replaces the character's clip. Each recording is one undo step and replaces
  keys in its frame range only.
* Driving without recording moves the character and keeps the new position (when it has no
  transform track).

## Audio (`src/audio/`)

* Timeline audio clips (imported MP3 / WAV / OGG / M4A / AAC / FLAC / Opus) with start frame,
  volume, kind (music / ambience / dialogue / sfx) and optional **positional** playback from an object (Web Audio panner following
  the camera that is being looked through).
* Environment ambience beds generated procedurally (no sample files): room tone, wind, rain,
  ocean, city, forest, hum, drone.
* Audio unlocks on the first user gesture (browser autoplay policy). Video export mixes the
  timeline audio offline (`OfflineAudioContext`) so it is sample-accurate.
