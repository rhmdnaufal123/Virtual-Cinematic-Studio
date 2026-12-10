# Testing

## Automated (`npm test`, vitest)

| Suite | What it checks |
| --- | --- |
| `tests/optics.test.ts` | Aspect parsing; gate cropping (spherical and 2× anamorphic); FOV for 50 mm full frame (39.6° / 27.0° / 46.8°); crop factor; breathing; depth of field against reference values; blur disc; shutter angle ↔ speed; EV100 (sunny-16); engine exposure per stop; Kelvin colour; **database integrity**: unique ids, official `https://` source for every real product, the virtual entries flagged as not real, sensor modes within the physical sensor. |
| `tests/animation.test.ts` | Bézier ease endpoints and monotonicity; linear / step / clamping; Catmull-Rom passes through keys; shortest-path rotation; muted tracks; camera cuts; timecode; **every one of the 30 camera moves** produces finite keys inside the requested range; dolly direction, pan amount, dolly-zoom focal / distance relation. |
| `tests/assets.test.ts` | OBJ / MTL parsing and triangulation; binary and ASCII STL with Z-up → Y-up; PLY mesh parsing and Gaussian-splat detection; GLB build → parse round trip; glTF packing with external buffers and missing-file reporting; invalid GLB rejection; `.cube` LUT parsing, trilinear sampling, the 256×16 strip layout and invalid-LUT errors. |
| `tests/templates.test.ts` | All 11 project templates reference existing environments, cameras, lenses, fixtures, props and characters; lighting templates reference existing fixtures. |
| `tests/server.test.ts` | Backend in-process on a random port: health, registration validation, duplicate email, wrong password, forged tokens, per-user isolation of projects and assets, unsafe ids and proxy file names rejected, Sketchfab without token, connected Sketchfab account (bad tokens refused, token stored encrypted and never returned, used for the download, other users unaffected, disconnect), delete. |

`npm run build` runs `tsc -b` (strict TypeScript over `src` and `tests`) before the Vite build.

## Browser checks performed (headless Chromium, WebGL 2 fallback)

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
   practicals; HDRI sky; weather.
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
