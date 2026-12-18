# Performance (iPad first)

Source: `src/engine/PerformanceManager.ts` (ladder, governor, idle tracker, session trend),
`src/engine/Engine.ts` (sampling, on-demand rendering, shadow throttling, device loss),
`src/ui/viewport/PerformanceMonitor.tsx`. Upscaling is in [METALFX.md](METALFX.md).

## Adaptive quality

With *Adaptive quality* on, a governor judges the frame rate in windows of 4 samples against the
target FPS (and the FPS cap). Two bad windows step one level down; going back up waits for 5
good windows, doubling after each bounce (up to 60), so it does not oscillate. Loading hitches,
idle keep-alive frames, hidden tabs and captures are not judged. Levels are cumulative:

| Level | Resolution (Auto) | Also |
| --- | --- | --- |
| 0 | 100 % of the setting | — |
| 1 | 90 % | — |
| 2 | 80 % | SSAO off |
| 3 | 75 % | Bloom, flares, grain off; LED lights halved; moving light shadows every 2nd frame |
| 4 | 70 % | Shadow maps halved, MSAA off, anisotropy 2× |
| 5 | 60 % | Flat clouds, 2 sun cascades, moving light shadows every 3rd frame |
| 6 | 50 % | Shadow maps quartered, clouds off, 1 sun cascade |

The ladder never touches depth of field: the bokeh is part of the shot the camera operator is
judging, and a focus change is exactly the moment a slow device misses its target. When the ladder
used to lower DOF quality (level 2) and switch the preview off (level 5), every focus pull walked it
down and the bokeh vanished until *Graphics* was opened (which resets the level). Lower the DOF cost
with *DOF quality* in Graphics instead; resolution scaling already makes the DOF passes cheaper.

Editing only a camera's settings (focus distance, aperture, lens, AF mode) does not start a GI
re-bake either (`src/engine/giDirty.ts`); moving, hiding or re-parenting a camera still does, since
the probe grid is centred on the user's objects.

The stored settings never change; renders and exports always use the full settings. With
*Render scale* fixed (100 / 90 / 80 / 75 / 70 / 67 / 50 %) the ladder keeps the resolution and only
trims effects. In the native iPad host a *serious* / *critical* thermal state counts as a missed
frame.

## Other savings

* **On-demand rendering**: after 1.5 s with nothing moving and no input, the view draws only a
  keep-alive frame every 0.5 s; any input or animation renders again at once.
* **Local shadow maps** (spot / point) are view-independent: re-rendered only when the scene
  changes, while something moves, and at least every 2 s. Orbiting a static set measured
  1713 → 1361 shadow draw calls (−21 %) in the test scene.
* **Frame-rate cap** (24 / 30 / 60), pixel-ratio caps, anisotropy and LED light budgets per preset.

## Device loss

WebGL: the engine restores a lost context itself; if the browser does not return it in 4 s the
viewport recreates the engine from the project (nothing is lost). WebGPU: a lost device, early
validation errors or black frames switch to WebGL 2 in place and remember the failure.

## Performance Monitor

FPS history against the target, frame time, worst frame, CPU update / render, GPU frame time
(timer queries; else *unavailable*), draw calls, primitives, mesh instances, objects / lights,
textures / buffers, engine GPU allocations, JS heap (Chromium only), drawing buffer, render scale,
adaptive level and what it reduced, device losses. **GPU utilisation, device GPU memory and
thermal state are shown as *unavailable*** in browsers: no API reports them and they are never
estimated. *Optimize scene* (it caps model textures at the device size — the full-resolution
originals are kept and can be restored from the Assets panel) and a long-session diagnosis (leak / memory / complexity / workload /
likely thermal / stable) are based on the recorded trend.

## Measured (test container only)

All numbers come from Chromium with the SwiftShader **CPU** rasteriser in a Linux container. They
are not iPad figures; no FPS gain on an iPad is claimed until measured there.

* 30-minute session, interview set, camera view, animated characters: buffers 158 → 185–189
  (plateau from minute 6), textures 56 → 58, texture memory 43.5 → 44.2 MB, no device losses,
  probe FPS steady at 3.2–3.5 from minute 5 (3.9 at minute 0 with fewer draw calls before all
  assets loaded). Diagnosis: *stable*. JS heap 82 → 117 MB (coarse, quantised by Chromium).
* Render scale / upscaler comparison: see [METALFX.md](METALFX.md).
