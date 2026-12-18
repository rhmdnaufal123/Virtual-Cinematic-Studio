# Cameras, lenses and optics

Source: `src/camera/` — `CameraDatabase.ts`, `LensDatabase.ts`, `types.ts`, `Optics.ts`
(pure maths), `CameraOptics.ts` (resolves a camera instance), `CameraRig.ts` (3D bodies and rigs).
Tests: `tests/optics.test.ts`.

## Data policy (no invented specifications)

* Every real body and lens carries `verification.sourceUrl` pointing at the **manufacturer's
  official product page** and a `status`:
  * `pending-verification`: transcribed from the official source but not yet re-checked by a
    second person. The UI shows a *Pending verification* badge next to the specs.
  * `verified`: checked against the source on `verifiedOn`.
* Values a manufacturer does not publish are `null` and shown as "—". Nothing is estimated
  and presented as official. Free-text fields (`distortion`, `vignetting`) only hold what the
  maker says.
* The **Virtual** body and **Virtual zoom** are explicitly *not real products*. They exist to
  frame with reference formats (full frame, Super 35, Super 16, Micro Four Thirds, APS-C,
  medium format) when no specific camera is chosen.
* A test makes sure every real entry has an `https://` source, unique ids and recording modes
  that fit on the physical sensor.

Current contents: 28 real bodies (ARRI, Blackmagic Design, Canon, Nikon, Panasonic,
RED Digital Cinema, Sony) plus the virtual body; 126 lenses (cinema primes / zooms,
anamorphic primes / zooms, photo primes / zooms).

### Body fields

`manufacturer, model, category, sensorManufacturer, sensorType, sensorFormat, sensorWidthMm,
sensorHeightMm, maxResolution, sensorModes[] (id, name, widthMm, heightMm, resolution),
supportedAspectRatios, baseIso, isoRange, dynamicRangeStops, maxFrameRate, recordingFormats,
lensMount, shutterType, shutterAngleSupport, internalNd, weightKg, productImageUrl, verification`.

### Lens fields

`manufacturer, series, productName, category, focalMinMm, focalMaxMm, tStopMax/Min,
fStopMax/Min, minFocusM, frontDiameterMm, mounts, imageCircleMm, coverage, anamorphicSqueeze,
focusRotationDeg, irisBlades, weightKg, distortion, vignetting, verification`.

Per camera **instance** (`CameraData.optics`) the user sets simulation parameters (breathing
amount, distortion, vignetting, chromatic aberration, bokeh shape / quality, flare). These are
artistic controls for the real-time simulation, not manufacturer data.

## Optics maths (`Optics.ts`)

| Quantity | Formula / model |
| --- | --- |
| Gate for a delivery aspect | Use the full sensor height and crop the width, or vice versa, after desqueezing by the anamorphic factor: if `W·s/H > aspect`, `w = aspect·H/s`, else `h = W·s/aspect`. |
| Field of view | `fov = 2·atan(size / 2f)` for the horizontal (`w·s`), vertical (`h`) and diagonal. |
| Crop factor | `43.27 mm / gate diagonal` (full-frame 36 × 24 reference). |
| Focus breathing | Thin-lens image distance `v = 1/(1/f − 1/s)`; effective focal `f + b·(v − f)`, with `b ∈ [0,1]` the instance's breathing amount (0 = fully compensated). |
| Circle of confusion | Gate diagonal / 1500. |
| Depth of field | Hyperfocal `H = f²/(N·c) + f`; near `s(H−f)/(H+s−2f)`; far `s(H−f)/(H−s)`, or ∞ when `s ≥ H`. T-stops are used as f-numbers (an approximation within ~⅓ stop). |
| Blur disc | `f²/(N(s−f)) · |d−s|/d` on the sensor. Used to size the renderer's maximum blur. |
| Shutter | `t = angle/360/fps`; angle ↔ speed conversion both ways. |
| Exposure value | `EV100 = log2(N²/t) − log2(ISO/100) + ND stops`. |
| Engine exposure | `50 000 / (2.5 · 2^EV) · 2^compensation`, so lighting in lux (sun ≈ 100 000 lx, office ≈ 500 lx) exposes like a real meter reading at the same settings. |
| White balance | Kelvin → RGB (blackbody approximation) and per-channel gains relative to the light; tint shifts green / magenta. |

### What the renderer does with it (`CameraOptics.resolveOptics`)

* The camera's vertical FOV and gate aspect drive the PlayCanvas camera; the viewport shows the
  gate with masking, frame lines and composition guides.
* Depth of field: a physically based CoC per pixel from the depth buffer and the thin-lens
  equation (`physicalDof`: focus distance and blur of a point at infinity as a fraction of the
  gate), with near / far separation and shaped bokeh. See [DEPTH_OF_FIELD.md](DEPTH_OF_FIELD.md).
  It is still a post-process: objects hidden behind a sharp foreground cannot be revealed.
* Breathing changes the effective focal length (and so the FOV) as focus is pulled.
* Distortion is a radial post effect; vignetting, chromatic aberration (fringing) and lens
  flares are screen-space effects.
* **Anamorphic** lenses desqueeze the horizontal field and enable horizontal streak flares.
  Oval bokeh is simulated (bokeh shape *Anamorphic*, stretched by the squeeze); curved-field and
  mumps distortion are *not* reproduced; this is stated in the inspector.
* Warnings: aperture outside the lens range, focus closer than the minimum focus distance,
  sensor mode larger than the lens image circle, frame rate above the body's listed maximum.

### Exposure tools

Inspector → Camera → Exposure: **Meter subject** reads the illuminance (lux) at the focus point
and the resulting EV; **Auto ND / ISO** meters the focus point and sets ND, ISO and exposure
compensation for a normal exposure. The same routine runs for every camera when a template
loads, so starter scenes come out exposed; it never changes the creative settings (aperture,
shutter, focal length).

### Monitoring aids (View → overlays, camera view only, never in renders)

* **Focus peaking (approximation)** paints edges red where the picture is in focus. Real
  monitors find edges in the already-defocused picture; here the compose pass reads the scene
  before the depth-of-field blur, so a Sobel edge detector on luminance is masked by the scene
  depth: only edges between the near and far limits of acceptable sharpness (the same thin-lens
  numbers shown as *DOF 2.32 m–2.44 m*) are painted. With depth of field off everything is
  sharp, so every edge peaks. (`FocusPeakingEffect`, GLSL + WGSL.)
* **Zebras 95 %**: diagonal stripes where the displayed (tone-mapped, before gamma) level of any
  channel reaches 95 % — a clipping warning. (`ZebraEffect`.)

## 3D camera bodies and rigs (`CameraRig.ts`)

Each camera object shows a body proportioned from the database (sensor format and weight
class), the lens barrel scaled by focal length and front diameter, optional matte box / follow
focus / monitor accessories, and a rig: tripod, dolly, slider, jib, crane, Steadicam, gimbal,
drone, vehicle mount, shoulder rig or handheld. Bodies are drawn on their own render layer
so the PIP preview, which sits inside the body, never shows its geometry. Rig shake (handheld,
Steadicam, vehicle) is a procedural noise amount (0–1) added at render time; the *Handheld*
and *Steadicam* camera moves set it.
