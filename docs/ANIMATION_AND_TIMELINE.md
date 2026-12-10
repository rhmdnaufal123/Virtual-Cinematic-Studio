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
  * `bezier`: cubic-Bézier easing on the outgoing segment, handles `[x1, y1, x2, y2]`
    (default ease-in-out `0.42, 0, 0.58, 1`), editable in the curve view;
  * `smooth`: Catmull-Rom through neighbouring keys (non-uniform spacing aware), giving C1
    continuous camera paths;
  * `step`: hold.
* Rotations are unwrapped key to key, so 350° → 10° turns 20°, not 340°.
* Evaluation is pure (`evaluateTimeline(tl, frame)`); the engine applies the result as
  overrides, so scrubbing never changes the document. **K** (or the key buttons in the
  inspector) writes the current value at the playhead.

### Timeline UI

Transport (start / prev / play / next / end, loop, speed 0.25×–2×), SMPTE timecode, key / marker /
cut / capture-shot buttons, interpolation for the selected keys, zoom, ruler scrubbing,
draggable markers (double-click to rename), audio rows with waveforms and volume, key rows with
drag, multi-select (Shift), right-click delete, per-track mute / delete / curve view. The
options menu has *Simulate physics*, *Clear keys / markers* and *Mute audio*. On tablets and
phones the timeline is compact (bottom dock or bottom sheet).

### Camera cuts and shots

A marker with a `cameraId` is a **cut**: during playback (and in video export) the active
camera switches at that frame when *Use camera cuts* is on. The cut button adds a cut for the active
camera at the playhead; the *Camera cuts* toggle turns cutting on or off.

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

Props and imported models can be *static* or *dynamic*. **Timeline → Options → Simulate
physics** drops every dynamic object under gravity (9.81 m/s²) onto the ground, environment
colliders, static objects and already-settled objects, with bounce (restitution 0.28), and
bakes the motion into linear transform keys from the playhead. Scope, stated plainly: vertical
drop and settle only, with no tipping, rolling, friction sliding or lateral object-object
collisions. A full rigid-body engine (e.g. Ammo.js) would be the next step.

## Audio (`src/audio/`)

* Timeline audio clips (imported MP3 / WAV / OGG / M4A / AAC / FLAC / Opus) with start frame,
  volume, kind (music / ambience / dialogue / sfx) and optional **positional** playback from an object (Web Audio panner following
  the camera that is being looked through).
* Environment ambience beds generated procedurally (no sample files): room tone, wind, rain,
  ocean, city, forest, hum, drone.
* Audio unlocks on the first user gesture (browser autoplay policy). Video export mixes the
  timeline audio offline (`OfflineAudioContext`) so it is sample-accurate.
