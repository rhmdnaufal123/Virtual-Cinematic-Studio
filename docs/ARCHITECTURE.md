# Architecture

## Principles

* **One source of truth.** Everything the user edits lives in a serialisable `ProjectDoc`
  (`src/project/types.ts`) inside the Zustand store (`src/app/store.ts`). The 3D engine never
  owns state: it *reconciles* the scene graph to the document every frame it changes.
* **Pure maths is separated from rendering.** Optics, interpolation, camera moves, asset
  parsers and the backend are plain modules with unit tests (`tests/`).
* **Modules are replaceable.** Online providers, fixtures, environments, props, characters,
  looks and templates are registries: adding content means adding one entry.

## Module map

```
src/
  app/            store (Zustand + immer, undo/redo), actions (high-level commands),
                  shortcuts, App layout (desktop / tablet / phone), engineRef
  project/        types (ProjectDoc schema), defaults, Builders, Templates (11 starters),
                  Storage (IndexedDB), ProjectIO (save/open/autosave/JSON/ZIP), CloudClient
  camera/         CameraDatabase, LensDatabase, types, Optics (pure maths),
                  CameraOptics (resolve body+lens+settings → gate/FOV/DOF/exposure), CameraRig (3D bodies + rigs)
  lighting/       Fixtures (named products + generic types), LightingTemplates, LightRig (3D fixtures)
  characters/     CharacterLibrary (presets, clips, joints), Mannequin (procedural rig), CharacterAnimator
  environments/   EnvironmentLibrary (43 procedural sets with seeds / parameters)
  engine/         Engine (PlayCanvas app, sync loop, picking, gizmos, capture), CineView (camera + post stack),
                  ObjectViews (one view class per object kind), EnvironmentManager (sky, sun, weather, HDRI),
                  gi/ (light-probe global illumination: capture, SH projection, shader chunks),
                  NavigationController (fly/orbit, keyboard, touch, gamepad), Kit / MeshMerger (procedural meshes),
                  PropLibrary, Physics (Ammo.js / Bullet rigid-body bake)
  rendering/      PostEffects (exposure, grain, lens distortion), Looks (12 post presets), MaterialPresets
  animation/      Interpolation (track evaluation, timecode), CameraMoves (30 generated moves)
  assets/         Importer, GlbWriter (GLB build/pack/parse), MeshParsers (OBJ/MTL, STL, PLY), providers/*
  audio/          AudioManager (Web Audio playback, positional clips), AmbientSounds (procedural ambiences)
  export/         Exporters (stills, video, sequences, storyboard PDF/PNG/CSV, audio mixdown)
  ui/             components, layout (TopBar, LeftSidebar, Toasts), viewport (Viewport, toolbar, overlay HUD),
                  panels (libraries, cameras/lenses, assets, online), inspector, timeline, storyboard, dialogs, mobile
server/index.mjs  companion backend (zero dependencies)
tests/            vitest suites
```

## Data flow

```
 UI event ─► store action (immer recipe, optional undo record) ─► ProjectDoc changes
                                                                    │
 Engine.update() ◄──────────── subscribe / revision counter ◄───────┘
   ├─ reconcile: create / update / destroy ObjectViews whose data changed
   ├─ evaluate timeline at the playhead → per-object overrides (transform, focal, focus, light…)
   ├─ resolve active camera optics (CameraOptics) → CineView (FOV, exposure, DOF, post)
   └─ render main view, PIP, multi-view tiles
```

* Every mutation goes through `mutateScene(recipe, { record, key })`. Undo snapshots are
  structural-shared immer states; repeated edits with the same `key` within 1.2 s coalesce
  (dragging a slider is one undo step).
* `revision` increments on load / undo / redo so the engine resyncs everything.
* The timeline never writes into objects while playing; it produces overrides at evaluation
  time, so scrubbing is non-destructive. Pressing **K** writes the current value as a key.

## Conventions

* Right-handed, **+Y up, metres**. Cameras look down −Z, spot / directional lights shine
  along −Y, characters face +Z. Rotations are Euler XYZ in **degrees** stored in the document
  (pitch, yaw, roll); interpolation unwraps angles so 350° → 10° goes through 0°.
* Light intensity in the engine is `lux / 50 000` (`LUX_PER_UNIT`), so the dynamic sky's
  "sunny day" matches 100 000 lux.
* Asset blobs live in IndexedDB keyed by asset id; the document only stores metadata
  (`AssetMeta`: type, licence, provider, stats).
* Zustand selectors must return stable references (no `.filter()` inside a selector — derive
  with `useMemo`), otherwise React re-renders forever.

## Rendering pipeline (PlayCanvas)

* Device: WebGPU when available, WebGL 2 fallback (Graphics settings can force one).
* `CineView` wraps a camera entity with a `CameraFrame` post stack (tone mapping, bloom, SSAO,
  TAA, DOF, grading, vignette, fringing) plus custom effects: physical exposure, film grain,
  lens distortion, lens flares.
* Layers: `World` → `CameraBodies` (camera body geometry, excluded from the PIP so it never
  renders the inside of its own camera) → depth / skybox / immediate → `Helpers` (icons,
  frustums, gizmos; hidden in captures).
* Captures (`renderSequence`) switch the canvas to a fixed resolution, hide helpers and grab
  each frame at `frameend`, so exports are frame-accurate and independent of the window size.

## Adding content

| To add | Edit | Notes |
| --- | --- | --- |
| Camera body | `src/camera/CameraDatabase.ts` | Only official data; add `sourceUrl`; leave unknowns `null`; status `pending-verification` until checked. |
| Lens | `src/camera/LensDatabase.ts` | Same rules. Breathing / distortion fields are *simulation parameters*, documented as such. |
| Light fixture | `src/lighting/Fixtures.ts` | Link the official product page. Output is a generic class default (`classOutputCd`) until someone enters published photometrics; never invent numbers. |
| Prop | `src/engine/PropLibrary.ts` | `build(kit, parent, colour)` with Kit primitives, metres, origin on the floor. |
| Environment | `src/environments/EnvironmentLibrary.ts` | Deterministic from `seed` + params; colliders for navigation. |
| Online provider | `src/assets/providers/` + `index.ts` | Implement `AssetProvider`; if it needs a key or lacks CORS, add a backend proxy route. |
| Template | `src/project/Templates.ts` | `tests/templates.test.ts` checks every referenced id exists. |
