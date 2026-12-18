# Testing

## Automated (`npm test`, vitest)

| Suite | What it checks |
| --- | --- |
| `tests/optics.test.ts` | Aspect parsing; gate cropping (spherical and 2× anamorphic); FOV for 50 mm full frame (39.6° / 27.0° / 46.8°); crop factor; breathing; depth of field against reference values; blur disc; shutter angle ↔ speed; EV100 (sunny-16); engine exposure per stop; Kelvin colour; **database integrity**: unique ids, official `https://` source for every real product, the virtual entries flagged as not real, sensor modes within the physical sensor. |
| `tests/animation.test.ts` | Bézier ease endpoints and monotonicity; linear / step / clamping; Catmull-Rom passes through keys; shortest-path rotation; muted tracks; camera cuts; timecode; **every one of the 30 camera moves** produces finite keys inside the requested range; dolly direction, pan amount, dolly-zoom focal / distance relation. |
| `tests/assets.test.ts` | OBJ / MTL parsing and triangulation; binary and ASCII STL with Z-up → Y-up; PLY mesh parsing and Gaussian-splat detection; GLB build → parse round trip; glTF packing with external buffers and missing-file reporting; invalid GLB rejection; `.cube` LUT parsing, trilinear sampling, the 256×16 strip layout and invalid-LUT errors. |
| `tests/templates.test.ts` | All 11 project templates reference existing environments, cameras, lenses, fixtures, props and characters; lighting templates reference existing fixtures. |
| `tests/server.test.ts` | Backend in-process on a random port: health, registration validation, duplicate email, wrong password, forged tokens, per-user isolation of projects and assets, unsafe ids and proxy file names rejected, Sketchfab without token, connected Sketchfab account (bad tokens refused, token stored encrypted and never returned, used for the download, other users unaffected, disconnect), delete. |
| `tests/bvh-worker.test.ts` | BVH built off the page: triangles gathered from a primitive's range (broken indices skipped); a tree rebuilt from its transferred arrays casts exactly like the original (200 rays); the worker handler builds from positions + indices, transfers the five arrays back, and answers a broken job with an error. |
| `tests/full-resolution.test.ts` | Sketchfab archive choice: only GLB / glTF listed with texture size and download size; *auto* picks the larger textures (GLB on a tie / unknown); explicit choice kept, missing one falls back. Texture sizes read from PNG / JPEG / WebP headers; a GLB's embedded textures listed; GPU-memory estimate at a cap (8K → 2K = 1/16). |
| `tests/viewport-size.test.ts` | Compact viewport overlays: not compact before measuring; iPad 11 landscape with both docks (~590 × 535) compact; 800 px / full width not; a short viewport (< 500 px) compact; stick 96 px and hold buttons ≥ 36 px in compact. Height room of a piloted support: handheld at 2.6 m → up blocked / down free, at 1.2 m both free, measured from the ground below; slider / crane / vehicle → no height control; walking lift 0.6 – 3 m/s with speed. |
| `tests/timeline-cuts.test.ts` | Camera cuts: the first cut pins frame 0 to the camera shown before (A then B stays A then B when another camera is made active); A → B → A; a cut at the same frame replaces the old one; change / move (kept between neighbours) / remove; cuts to a deleted camera dropped. Duration: rounding and clamping (1 frame minimum, non-numbers ignored), keys and cuts past the end kept and counted, content end. |
| `tests/ui-custom.test.ts` | UI customisation: invalid stored / imported values are clamped or dropped (scale 0.85–1.3, widths, theme, accent, groups); theme and accent write the Tailwind colour variables and Studio clears them; camera-bar groups toggle; presets save, replace by name, apply (look + presentation + control size) and delete; export → import round trip merges presets by name; non-JSON and foreign files are refused; Ctrl+Shift+L cycles Auto → Desktop → Tablet → Phone → Auto. |
| `tests/autofocus-options.test.ts` | Autofocus follows the chosen options: every area samples exactly the shape drawn on the frame (spot, centre, wide, zone, touch, three sizes); Area size scales Wide and Zone; zones / touch points stay inside the frame; tracking only in AF / AF-C with a target; ray ↔ bone-segment distance; body-accurate hits on a skinned character (a ray beside the body inside its bounds passes). |
| `tests/focus-animation.test.ts` | Animated focus evaluator: near ↔ far pulls in every curve hit the keys exactly and never hunt back; dioptre blending; step; target keys measured at the evaluated frame with a moving camera and a walking subject (offset included); pull from one moving subject to another; missing target → stored distance; transition time (hold, then exactly that long); uneven key spacing; play / pause-resume / shuffled scrubbing give identical values; keyed range; curve sampling; focus source priority (Animated / AF / Manual, AF returns after the range, held edits). |
| `tests/environment-relight.test.ts` | Baked-lighting detection (plain PBR = none; unlit, lightmap on architecture, emitter, file lights; name / shared-image / majority rules; baked AO; colour named baked); material plan per mode (Scene relights unlit and zeroes lightmaps, emitters untouched; Preserve keeps the authored look with no scene shadows on lightmapped surfaces; Hybrid albedo and baked shares sum to 1); presets (Match no change, day → night hours in order, Studio template, HDRI needs an HDRI, Custom values); import stores mode and report. |
| `tests/camera-control.test.ts` | Autofocus sample patterns, subject choice (objects before the set; nearest / centre / target), focal-plane distance; the focus servo: MF never moves, AF-S locks and holds until re-triggered, AF-C follows a moving subject, AF waits for the hold time, lost subject → failed after the hold, lock and min / max clamps, diopter transitions without overshoot; Ease In / Out / In Out / Step key interpolation; rig-aware *Reset Camera Position* (tripod legs stay, slider carriage centred, free supports within their height range). |

`npm run build` runs `tsc -b` (strict TypeScript over `src` and `tests`) before the Vite build.

## Browser checks performed (headless Chromium, WebGL 2 fallback)

Timeline length, camera cuts and light aim (30 checks, desktop 1440 × 900):

* Length: 15 s typed → 360 frames; 300 frames typed → 12.5 s; +5 s; the counter showed 17.50 s;
  dragging the end of the ruler to the middle of the lane gave 210 frames with a live
  "8.75 s · 210 f" label; a key at frame 300 past the end was listed as kept; *Fit to animation*
  → 301 frames with both keys still there; shortening to 5 s moved the playhead to frame 120.
* Cuts: one *Active camera* shot before any cut; *Cut to B Cam* at 4 s gave A 0–96 and B 96–240
  (frame 0 pinned to A) and turned cuts on; making B active did not change the edit; Ctrl+Z
  removed the cut in one step and Ctrl+Y restored it; playback from frame 84 showed A until the
  cut and B after it; `renderFrames` for frames 40 and 150 rendered through A, then B (the view at
  each camera's position); a shot's camera was changed and changed back; *Look through this shot*
  went to frame 96 with B active in camera view; dragging the cut 1 s moved it to frame 120;
  A → B → A, then removing the last cut; deleting B removed its cuts and undo restored both.
* Light aim: choosing the Interviewee in *Follow object* aimed the key light (error 0°) and turned
  follow on; moving the light to four places, moving the Interviewee and playing a keyframed move
  of the Interviewee kept the error ≤ 0.01°; *None* stopped following; no page errors.

Interface switch and UI customisation (38 checks, desktop 1440 × 900 and iPhone 13 emulation):

* The top-bar button showed *Auto · Desktop*; its menu listed Auto / Desktop / Tablet / Phone /
  Customize UI…; Tablet and Phone switched the shell on a desktop window and kept the scene, the
  selection, the camera position and the same canvas element; in phone landscape (no top bar)
  the ☰ menu carried the entries; the forced presentation was marked on the button and kept in
  `localStorage`; Ctrl+Shift+L cycled Auto → Desktop → Tablet → Phone → Auto.
* Customize UI: Midnight changed the real top-bar colour (rgb 11,13,16 → 5,6,7) and the cyan
  accent coloured the switches (rgb 34,211,238); panel scale 1.2 made the library 300 → 360 px
  while its height stayed the column height, the viewport still filled the middle and the page
  did not overflow; Mirror put the library right and the inspector left; the keyframe and status
  groups, the viewport toolbar and then the whole Camera Controls bar were hidden; a preset was
  saved, exported (`kind: vcs-ui`), the look reset (presets kept), the preset applied from the
  switch menu, the exported file imported after a full reset, and a foreign file refused with a
  message; dragging the library edge 60 px at scale 1.2 widened it by 60 px on screen; none of
  this changed the scene, selection or camera; the look survived a reload; the forced tablet
  layout at scale 1.2 did not overflow; on the phone the button and Settings → *Customize UI…*
  worked; no page errors.
* Escape that closes a menu no longer also clears the selection (found by this test).

Camera Controls (scripts drive the real toolbar buttons and read the store and engine):

* Autofocus options and tracking (16 checks): for every area (spot, centre, wide 0.3 / 1,
  zone, touch) the shape drawn equals the sampled shape; Area size changed Wide (0.55 → 0.90);
  choosing the Interviewee as target set priority *Focus target first* and AF focused on them;
  *Track* kept that target while another object was selected and showed `TRACK`; the subject
  walked 1.2 m away and the lens followed to the head distance (3.635 vs 3.629 m); a wall placed
  between them gave `TARGET HIDDEN` and the focus held (3.628 m); a tap on the wall in AF-C tracked
  the tapped point (stored in the wall's space) and, with the wall moved 1 m back, the focus
  followed (1.737 → 2.737 m, point 2.737 m); the wall removed, the subject was reacquired; moved
  out of the frame it was held (`TARGET OUT OF FRAME`); AF-S with a target focused once and locked
  (no tracking, panel explains); tracking on from AF-S selected AF-C; imported rigged characters
  focus at the head (Fox: `b_Head_05`; RiggedFigure: top of the neck), not at the feet; spot AF on
  the skinned RiggedFigure measured its body (3.09 m vs 3.15 m to the chest bone axis); a focus key
  at 5 cm held at the floor (0.1 m: the lens lists no MOD). No page errors.
* Integration (7 checks): a baked environment imported in Scene mode, the exposure meter read
  EV 15.2 at noon and 6.5 at 22:30 (studio lights at night: 7.1 vs 6.5), relit materials use scene
  lights and the sky; a dolly plus a target-to-target focus pull played with TAA on: paused at
  frame 40 the lens equalled the evaluator (2.095 m), the DOF range contained it, no TAA history
  reset, no page errors.

* Desktop 1440 × 900: the bar is full width under the top bar (canvas starts below it, no
  overlap, nothing cut off). Reset Speed changed only the speed (7.5 → Normal, sensitivity and
  pose unchanged); Reset Camera Position eased the tripod head back to its home pan / tilt
  (exactly) with the legs in place and the custom speed kept; Full Camera Reset restored pose,
  speed and sensitivity. Add Keyframe then panning in Manual mode moved the camera without
  touching the key; Previous key → Keyframe Edit showed the keyed pose; a tilt there was held,
  Update Keyframe wrote it (only that key changed), Preview played and Manual moved freely again.
* Autofocus: AF-C found the Interviewee (DOF readout followed the AF distance), followed them
  1.5 m further away, AF-S locked and held while the camera panned away, a tap on the subject
  started AF-C tracking, MF kept the distance it was at and ignored subject moves, a tracked
  target outside the frame or hidden was reported lost / failed with focus held, a recorded
  focus pull keyed 1.5 m → 6 m and evaluated 1.5 / 3.75 / 6 m at start / middle / end.
* iPad 11 landscape (1194 × 834) and portrait, iPhone 13 (390 × 844), touch: all toolbar
  controls ≥ 44 × 44 px, horizontal scroll on the phone with the ⋯ More panel, floating panels
  above the joysticks, joystick Reset ▾ menu (Reset Speed from Very fast 20 → 4 with the slider
  in sync), no page errors.


Done with Playwright during development; screenshots were inspected, not only saved.

* Desktop 1440 × 900: welcome dialog, template load, hierarchy, inspector (camera, light,
  prop, material, scene / environment), timeline with camera-cut markers, camera view with
  gate / HUD, PIP preview through the active camera.
* Tablet 1024 × 768 (touch) and phone 390 × 844 (touch): compact bars, overlay panels,
  bottom sheets for Library / Scene / Timeline / Shots above the tab bar, joysticks, PIP
  placement clear of the joysticks.
* Online: ambientCG search and download through the backend, material applied to a selected
  chair with colour / normal / roughness maps visible in the viewport.
* Cloud sync: register, upload, list.
* Export: 1920 × 1016 PNG still from the camera (DOF visible, no editor UI); MP4 video
  (H.264, 1280 × 678, 24 fps, 48 frames, exactly 2.0 s, verified with ffprobe and a decoded
  frame).
* `.cube` LUT import and per-camera application (before / after comparison).
* Shading modes (lit / clay / wireframe).
* Production build served by the backend (`STATIC_DIR=dist`): loads without console errors.

* Sketchfab account in the browser with Sketchfab's API simulated (Playwright routes): wrong
  token rejected with a message, connect, *Import* downloads and places the model with licence and
  author, connection survives reload, disconnect clears it. Search filters against the live API.
* GI WGSL validated with the browser's WebGPU shader compiler.
* Autofocus in a big imported environment (rows of seats as one mesh, camera 1.00 m from the
  nearest seat back, AF-C Wide Nearest): 4 k triangles → locks at 1.00 m; 1.64 M triangles (worker
  build) → *preparing surfaces* while building, then 1.00 m on "Test Hall › Seats" (before the
  fix: 0.50 m, the bounding-box face).
* Full-resolution imports (14 checks, Sketchfab simulated with Playwright routes): auto picks the
  glTF ZIP with 8192 px textures over the 2048 px GLB and downloads it; GLB chosen → a new asset,
  the same archive again → reused; environment import reads the 4096 px texture, defaults to full
  resolution (file untouched); a 1024 px cap keeps the original; the Assets panel's *Restore full
  resolution* button brings it back.
* Animated focus (Interview template, 23 checks): a pull recorded Interviewer → Interviewee
  (hold 1 s, 1.5 s ease-in-out) with the Interviewee walking 2 m away; at frames 0 / 12 / 24 / 36 /
  48 / 60 the lens matched the evaluator (distances measured at that frame) to < 1 cm, HUD showed
  ANIM HOLD / ANIM PULLING; after the last key AF-C took over again; re-scrubbing in another order
  and pausing playback gave the same values; with the camera dollying by keys the lens still
  matched; priority AF handed the range to autofocus; TAA history kept during a focus-only change
  (0 resets) and reset on a lens swap (1); Focus Pull editor, ease curve and animated focus curve
  shown in the Inspector, dragging an ease handle switched to Bezier; no page errors.

- **iPad viewport declutter** (iPad 11 landscape 1180×820, library + inspector docked, object
  selected, joysticks on): viewport 579×560 → compact overlays; before: toolbar and camera strip
  overlapped by 5 px, the camera strip was 530 px wide and overlays covered ~42 % of the
  viewport; after: no overlaps between toolbar, camera strip, PiP, PiP label, action bar, sticks
  and speed chip, ~36 % covered. Viewport 800 px (inspector only) and 1126 px (no docks) keep the
  full-size controls, no overlaps. PiP pixel diff (WebGL 2): the picture changes inside the
  engine's reported box at the bottom (no joysticks) and the top (joysticks), the label sits
  just outside it. Adaptive (54/54) and Customize UI (38/38) suites still pass.

- **iPad camera view with sticks** (iPad 11 landscape, Assets + Inspector docked, Camera A
  selected, piloted on Handheld, panel scale 1 and 1.2): with the camera at 2.6 m (above the
  handheld 2.1 m limit) ▲ — pressed with real touch events — left the height unchanged as before,
  now with a MAX badge, a tooltip and a message; ▼ lowered it. At 1.2 m ▲ / ▼ moved handheld,
  tripod and drone cameras. Action bar placed between the stick groups (two rows of icons, 214 ×
  95 px in a 230 px gap), no overlap with toolbar, camera strip, sticks, speed chip or HUD line;
  inspector `scrollWidth == clientWidth` (271 / 226 px) and a sideways scroll attempt stays at 0
  for camera, light and character inspectors. Adaptive 54/54, Customize UI 38/38, PiP 2/2.

- **Viewfinder meter scale** (`meterMini`, desktop 1440×900 + iPad 11 landscape with sticks):
  shown in camera view with a pointer once the first reading arrives (~3 s on SwiftShader);
  manual ISO 100 → 400 moved it +2.00 stops, ND +2 moved it −2.00, equal to the engine's meter
  reading; tapping it opens the full meter (and it steps aside), closing brings it back, the
  overlay toggle hides it; on the iPad it sits under the top HUD, inside the viewport, overlapping
  no control; a +4 EV frame shows the red end arrow instead of a pointer. 11/11, no page errors.

- **Bokeh after focus changes** (adaptive quality on, WebGL2 headless at 2–6 fps): 8 focus taps
  with idle gaps walked the governor from level 0 to 6; DOF stayed enabled at *Cinematic* quality
  at every level (before the fix it dropped to *Performance* at level 2 and switched off at level
  5 until Graphics was opened). Three camera focus/aperture edits marked GI dirty 0 times; moving a
  prop marked it once (control). Unit tests cover both (`tests/performance-manager.test.ts`).

- **WGSL compile check** (WebGPU, SwiftShader, no canvas present): builds the app's effect passes
  on a PlayCanvas WebGPU device that never presents and compiles the generated WGSL of each stage
  with `getCompilationInfo()`: exposure meter (linear + display, all 9 tone curves), cinematic DOF
  (prefilter, blur, post) and the compose shader with every custom effect active (exposure, DOF,
  lens distortion, grain, false colour, zebras, focus peaking, PiP, meter). 57/57 stages compile.
  The previous build fails 9 (display pass, every tone curve: "redeclaration of 'getExposure'"),
  which is the start-up error Safari on iPad reported. Tint (Chromium) is not Safari's WGSL
  compiler, so a pass here is necessary, not sufficient: confirm on the iPad.

- **Overlay toggles** (Overlays & guides menu: iPad 11 landscape with touch, desktop 1440×900,
  iPhone 13 portrait "More tools"): focus peaking, zebras, viewfinder meter, light helpers and
  performance stats each tapped 3× in a row: the setting flips every tap, the check mark
  (`aria-checked`) follows and the menu stays open. 18/18, no page errors. Before the fix the
  toolbar's menu was built from a stale snapshot, so focus peaking stayed on after 3 taps
  ([true, true, true]). Customize UI 38/38.

- **Timeline under UI scale** (iPad 11 landscape, touch; Customize UI scale 0.85 / 1 / 1.3): taps
  at 25–95 % of the ruler and a touch drag put the playhead within 0.4 px of the finger; a key
  dragged 180 px lands on the frame under the pointer. 12/12. Before the fix the playhead fell
  54–168 px short of the finger at 0.85 (and up to 260 px past it at 1.3); 1.0 was exact.
  `tests/zoom-geometry.test.ts` covers both getBoundingClientRect behaviours (standard and older
  WebKit) — Safari itself is not available headless here. Timeline cuts 30/30.

* **Light aim toward the camera** (scratch `aimrev.cjs`): lights stored with Euler roll ±180° (an
  equivalent form) were aimed at the camera and checked by the beam direction of the light
  component: before the fix the beam pointed away (dot −0.994); now 18/18 at dot 1.000.
  `tests/aim-math.test.ts` (11).
* **Android APK** (`docs/ANDROID.md`): `assembleRelease` with Capacitor 9 / AGP 9.4 / SDK 37;
  `apksigner verify`: v2 signature, CN=Virtual Cinematic Studio; `aapt2 dump badging`:
  app.vcstudio.previs, minSdk 26, target 37, requires GLES 3.0; web build in assets/public.
  Emulator (Android 15 x86_64, no KVM: software CPU + SwiftShader, WebView 124): installs,
  launches, Capacitor registers App / Filesystem / Share / SystemBars and loads https://localhost;
  the first launch lost the page renderer (SIGTRAP inside the WebView) and, unhandled, took the
  app down — now handled (reload, crash-loop guard). Beyond that the emulator was too slow to run
  the page (system-wide ANRs), so nothing inside the WebView was verified on Android. Desktop
  Chromium: the browser download path is unchanged (`downloadBlob` → download event).
  `tests/android-platform.test.ts` (2: picker filter outside the app, chunked base64 == whole).
* **Infinix landscape layout + camera flicker** (scratch `infx2.cjs`): Chromium at the phone's
  landscape CSS size 906 × 408, touch, Android user agent, a 39 px left safe-area inset set with
  `Emulation.setSafeAreaInsetsOverride` (the camera hole). Tool column 131 px (92 + 39) with both
  tool columns inside it (before: the inset took 39 of the 92 px and clipped the second column).
  Animation tab: dock 188 px under the viewport, canvas resized to 711 × 214 (the whole camera
  frame visible above it), transport in one row, the length panel opens above its button (not
  clipped by the row), Camera moves view, portrait keeps the tab and the chosen view as a dock,
  back to landscape keeps it. The flicker was analysed from the user's 60 fps screen recording
  (purple frames: B = R, alternate rows darker, whole frames alternating) — not reproducible here
  (no Mali GPU); Android now defaults to WebGL 2. `tests/rendererHealth.test.ts` (+3: Android auto
  → WebGL 2 without probing, forced WebGPU still tried, desktop UA not Android).
* **Night / dusk sky** (scratch `nightsky.cjs`, `dusk.cjs`): City Street, flat clouds 0.3,
  camera looking up. Before: at 22:00 the night clouds' light was 0.03 units against a 1.4e-5
  sky (grey sky, buildings lit white through the sky lighting, star blobs); with the user's
  manual exposure (ISO 800, T2.8, ND 3) the sky is now black with small stars and the buildings
  dark. Zenith colour from sun 0° to −16° is blue at every step (was neutral grey from −1.6° to
  −7.3°) with no step larger than the real twilight slope (was ~100× between −6.5° and −8°).
  `tests/night-sky.test.ts` (5).
* **Stage lights** (scratch `stage.cjs`, `stageui.cjs`, `thumbs.cjs`): all 13 stage fixtures
  build (7 with a yoke); the Concert rig adds 25 objects in one undo step; all 12 programmed
  heads move over time; the light component's beam matches `beamDirection(pan, tilt)` in the
  base frame (worst dot 1.0000); 22 haze beams on the StageBeams layer only, cut at the surface
  below; *Aim at camera* on a hung wash: beam dot 1.000 and the base rotation unchanged;
  Follow keeps dot 1.000 after the camera moves; console: Random on 16/16 heads with 16
  distinct phases in one undo step, colour on one group only, undo restores it, dimmer master;
  JSON save / reload keeps 16 heads, programs, 5 groups and haze; haze 0 removes every beam;
  console buttons in the panel apply Ballyhoo / colour chase; thumbnails show each fixture
  model; no page errors. Unit: `tests/moving-head.test.ts` (9), `tests/stage-console.test.ts`
  (12). Checked headless (WebGL 2), not on an iPad: frame rate with a full rig on A16 is not
  measured.

Not testable headless here: a full WebGPU render (headless software WebGPU loses its device as
soon as a canvas presents, with or without this app's changes), real touch hardware, Apple
Pencil, gamepads, audio output, and a real Sketchfab download (needs a personal API token).

## Manual QA checklist (per release)

1. **Start**: fresh browser profile → welcome dialog → each template loads and is exposed.
2. **Camera**: change body / sensor mode / aspect / lens; FOV readouts change; DOF visible at
   T1.4 vs T16; breathing on a focus pull; warnings for MOD / image circle; Auto ND / ISO.
3. **Navigation**: WASD / QE / RMB / MMB / wheel / Shift / Ctrl; orbit mode; collision on;
   pilot camera; gamepad; touch gestures and joysticks on a tablet and a phone.
4. **Editing**: gizmos 1–4, snapping, duplicate, group / parent in the hierarchy, lock / hide,
   undo / redo across all of these.
5. **Lighting**: each template; Kelvin and dimmer; soft shadows; time of day and night
   practicals; HDRI sky; weather; each stage rig, haze, console programs / colour / dimmer on
   a group, a moving head aimed at and following an object; frame rate with the Concert rig.
6. **Animation**: keys with each interpolation, curve editing, each camera move, camera cuts,
   physics bake, audio clip sync and positional audio.
7. **Storyboard**: capture, edit, compare, continuity restore, PDF / PNG / CSV export.
8. **Render**: still in each format; video MP4 and WebM at 720p and 4K, with audio; PNG
   sequence; MediaRecorder fallback (Firefox).
9. **Assets**: import every supported format; refused formats show the conversion hint;
   Poly Haven HDRI / texture / model; ambientCG; Sketchfab account connect / import / disconnect (device and cloud); licence shown and
   `CREDITS.txt` in the project ZIP.
10. **Persistence**: reload restores the last project; version history restore; project
    JSON / ZIP export and re-import; cloud upload / open on a second browser.
11. **Performance**: Graphics presets, adaptive resolution on a phone, Restore default,
    backend switch WebGPU ↔ WebGL 2.
