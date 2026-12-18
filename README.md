# Virtual Cinematic Studio

A browser-based 3D **previsualization studio** for filmmakers, DPs, directors and storyboard
artists. Build a set, place actors, props and lights, pick a real camera body and lens, block
the action on a timeline, frame through the exact sensor gate and focal length, then export
stills, animatics, storyboards and shot lists.

Built on the **PlayCanvas Engine** (WebGPU first, WebGL 2 fallback) with React, TypeScript,
Tailwind CSS and Zustand. It runs on desktop browsers, iPad and phones (touch, mouse, keyboard,
gamepad and pen input).

```bash
npm install
npm run dev          # app on http://localhost:5173
npm run server       # optional companion backend on :8787 (accounts, cloud sync, provider proxies)
npm test             # unit + backend tests (vitest)
npm run build        # production build → dist/
```

Production as one process: `npm run build && STATIC_DIR=dist npm run server`. See
[docs/BACKEND.md](docs/BACKEND.md).

## What is in it

| Area | Highlights |
| --- | --- |
| **Cameras** | 28 real cinema / mirrorless bodies (ARRI, RED, Sony, Canon, Blackmagic Design, Panasonic, Nikon) plus a generic virtual body; sensor modes and gates, delivery aspect, anamorphic desqueeze, ISO / shutter angle or speed / ND / white balance / tint, frame-rate presets, 3D camera bodies on rigs (tripod, dolly, slider, jib, crane, Steadicam, gimbal, drone, vehicle, shoulder, handheld). |
| **Lenses** | 126 cinema primes and zooms, anamorphics and photo lenses; FOV (h / v / diagonal), crop factor, depth of field, focus breathing, distortion, vignetting, chromatic aberration, flares, focus pulling. |
| **Scene** | 44 procedural environments (interior / exterior / special) with seeds and parameters, terrain sculpting (raise / lower / flatten / smooth) and vegetation painting, dynamic sky with time of day and sun, HDRI skies, fog / rain / snow / dust / wind, 69 props, 22 characters with 18 clips, look-at, expressions and manual posing. |
| **Lighting** | 20 fixtures: 9 named products (ARRI, Aputure, Nanlite, Kino Flo) linked to their official product pages plus 11 generic types (HMI, tungsten Fresnel / open face, LED panel / tube, softbox, lantern, beauty dish, ring light, practical bulb, sun / moon); Kelvin and RGB, physical units (candela / lux), 15 lighting templates. |
| **Animation** | Multi-track timeline with linear / Bézier / smooth / step keys, curve view, markers, camera cuts, audio tracks with waveforms; 30 one-click camera moves (pan, tilt, dolly, truck, crane, arc, orbit, dolly zoom, rack focus, whip pan, drone, handheld …); Bullet (Ammo.js) rigid-body physics with box / sphere / cylinder / capsule / convex-hull colliders, mass, friction, launch velocity, hang / hinge / link / weld joints and trigger zones that drop timeline markers, baked to keys; a character controller (drive a character with keys / joystick / gamepad, collisions, steps, terrain, gravity) that records walks with speed-matched walk / run animation. |
| **Shots** | Storyboard with captured frames, camera and lens data, blocking snapshots, continuity diff, compare view; PDF / PNG / CSV export. |
| **Export** | PNG / JPEG stills, MP4 / WebM video (WebCodecs, frame-accurate offline render, timeline audio mixed in) with real-time MediaRecorder fallback, PNG sequences (ZIP), project JSON / ZIP. |
| **Assets** | Import GLB / glTF (multi-file packed; Draco, meshopt and KTX2/Basis decoded), OBJ+MTL, STL, PLY (mesh or Gaussian splat), SOG splats, HDR, images, audio, ZIP, .cube LUTs, project JSON. Online: Poly Haven (HDRIs, textures, models), ambientCG (CC0 materials), Sketchfab (downloadable models with licence / animated / poly filters; connect your own Sketchfab account with its API token to download in-app). |
| **Projects** | IndexedDB autosave with version history, multi-scene, undo / redo, 11 starter templates, optional cloud sync through the backend. |
| **UI** | Desktop layout (hierarchy, viewport with view modes / overlays / gizmos / snapping, inspector, timeline), tablet overlays, phone bottom sheets with tab bar and on-screen joysticks, PIP camera preview, multi-view, composition guides, graphics presets (Ultra Cinematic → Mobile Performance, 25–125 % render resolution with supersampling, FPS cap, anisotropy, per-device recommendation) with adaptive resolution and a CPU/GPU/VRAM performance overlay; model preview (polygons, materials, textures, size, licence) with Replace selected. |

## Honesty rules this project follows

* **No invented specifications.** Camera and lens data comes from manufacturer pages; each
  entry carries its official `sourceUrl` and a verification status. Entries are marked
  *pending verification* until someone checks them against the source, and the inspector shows
  that badge next to the specs. Unknown values are `null`, never estimated. The generic
  "Virtual" camera and zoom are labelled *not a real product*.
* **Simulation, not ray tracing.** Depth of field, bokeh, breathing, anamorphic and flare
  effects are real-time approximations of the optics formulas in
  [docs/CAMERAS_AND_OPTICS.md](docs/CAMERAS_AND_OPTICS.md). Lighting uses physical units for
  intensity; global illumination (multi-bounce, sky occlusion) comes from a baked grid of light
  probes rather than path tracing (see
  [docs/LIGHTING_AND_RENDERING.md](docs/LIGHTING_AND_RENDERING.md)).
* **Legal assets only.** Online assets come from public APIs (no scraping); every asset keeps
  its licence, author and source link, and project ZIPs include a `CREDITS.txt`. API keys live
  only in the backend.
* **Unsupported formats say so.** FBX, USD / USDZ, EXR, BVH, Blend, DAE, Alembic … are refused
  with a message explaining how to convert them, instead of failing silently.

## Documentation

| Document | Covers |
| --- | --- |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Module map, data flow (store → engine), conventions, adding content |
| [docs/CAMERAS_AND_OPTICS.md](docs/CAMERAS_AND_OPTICS.md) | Camera / lens database, verification policy, optics maths, exposure model |
| [docs/LIGHTING_AND_RENDERING.md](docs/LIGHTING_AND_RENDERING.md) | Fixtures, units, sky / environments, post-processing, quality presets, limits |
| [docs/ANIMATION_AND_TIMELINE.md](docs/ANIMATION_AND_TIMELINE.md) | Keyframes, interpolation, camera moves, characters, physics, audio |
| [docs/PWA_AND_IPAD.md](docs/PWA_AND_IPAD.md) | Install on iPad / desktop, offline use, saving files on iPad, GitHub Pages hosting |
| [docs/ANDROID.md](docs/ANDROID.md) | Android app (APK, Capacitor): install, saving files, back button, build and signing |
| [docs/ASSETS.md](docs/ASSETS.md) | Import formats, online providers and licences, materials |
| [docs/EXPORT_AND_STORYBOARD.md](docs/EXPORT_AND_STORYBOARD.md) | Stills, video, sequences, storyboard / shot list, project files |
| [docs/CONTROLS.md](docs/CONTROLS.md) | Desktop, touch, gamepad and pen controls, layouts |
| [docs/CAMERA_CONTROLS.md](docs/CAMERA_CONTROLS.md) | Camera Controls bar: Manual / Preview / Keyframe Edit, keyframe tools, resets, autofocus, focus pull |
| [docs/BACKEND.md](docs/BACKEND.md) | REST API, configuration, storage layout, PostgreSQL / S3 deployment |
| [docs/DEPTH_OF_FIELD.md](docs/DEPTH_OF_FIELD.md) | Physical depth of field, bokeh shapes, quality levels, TAA history resets |
| [docs/PERFORMANCE.md](docs/PERFORMANCE.md) | Adaptive performance manager, render scale, on-demand rendering, device-loss recovery, measured results |
| [docs/METALFX.md](docs/METALFX.md) | Upscaling: browser upscalers, runtime status, native iPad host and Apple MetalFX (scaffold, untested) |
| [docs/TESTING.md](docs/TESTING.md) | Automated tests and the manual QA checklist |
