# Depth of field and bokeh

Source: `src/rendering/CinematicDof.ts` (effect, kernels, quality levels), `src/camera/CameraOptics.ts`
(`physicalDof`), `src/engine/CineView.ts` (wiring, TAA history reset), Inspector → Camera → Lens
effects (`BokehControls`), Graphics → *Depth of field quality (preview)*.

## Why the old effect ghosted

The iPad report (Sony FX9, Supreme Prime 85 mm, T2.8, AF at 2.09 m) showed doubled ears and
eyebrows, halos and a bright line around the head. Disabling effects one at a time reproduced it
with the engine `DofEffect` alone (TAA, motion vectors and upscaling were not involved). Causes:

| Cause | Effect on the image |
| --- | --- |
| CoC was a linear ramp over the thin-lens DOF zone (≈ 8 cm at 85 mm T2.8, 2 m) | Ears and hair a few cm behind focus jumped to maximum blur |
| Sparse ring kernel (25 or 61 taps in 3–4 rings) | Rings of copies of the subject: the ghost layers |
| Blur radius normalised to a 540 px reference height | Twice the intended radius on most screens |
| Far blur premultiplied twice, composed with a low-resolution CoC | Dark/bright halos at in-focus silhouettes |

## What replaced it

* **Physical CoC** from the thin-lens equation, per pixel from the depth buffer:
  `c(d) = c∞ · (1 − s/d)` where `s` is the focus distance (AF or MF, see CAMERA_CONTROLS.md) and
  `c∞ = f² / (N (s − f)) / 2` is the blur radius of a point at infinity, expressed as a fraction
  of the sensor gate height and then of the rendered height. Negative = in front of focus.
  Unit test: matches `blurDiscMm` for FX9 + Supreme Prime 85.
* **Near / far separation**: a half-resolution prefilter keeps colour and CoC; the gather blur
  weights background samples by `min(centre, sample)` CoC (a sharp subject never spreads into
  the background, so no halo) and foreground samples by their own near CoC with a coverage
  alpha (a blurred foreground spreads over the sharp subject, as a real lens does).
* **Dense kernels**: a centre tap and rings of 7k taps (Performance 2 rings / 22 taps …
  Ultra 5 rings / 106 taps), staggered between rings.
* **Composite at full resolution** with a bilateral upsample (only far-layer texels with a similar
  CoC are used; if none, the pixel keeps its own colour), so the in-focus edge stays clean.
* Render targets are RGBA16F (the frame's HDR format has no alpha, which earlier made the whole
  head blur).

## Bokeh

Inspector → Camera → Lens effects:

| Control | Range | Notes |
| --- | --- | --- |
| Bokeh | on / off | Off = soft Gaussian-weighted blur without highlight shaping |
| Shape | circular, hexagonal (6), octagonal (8), anamorphic oval, oval, custom | Polygons map the disc kernel to an n-gon; anamorphic uses the lens squeeze (≥ 1.33, default 2) |
| Blades | 3–16 | Custom shape only |
| Rotation | 0–180° | Polygon orientation |
| Highlight threshold | HDR luminance | Above it samples are boosted |
| Highlight boost | 0–2 | Brighter, defined bokeh balls from point lights |
| Cat-eye | 0–1 | Clips the disc towards the frame edges (optical vignetting) |
| Blur amount | 0–2 | Scales the physical CoC (1 = physical); 0 switches the effect off |

## Quality

| Level | Rings / taps | Max CoC (fraction of height) |
| --- | --- | --- |
| Performance | 2 / 22 | 1.4 % |
| Balanced | 3 / 43 | 2.2 % |
| Cinematic | 4 / 71 | 3.2 % |
| Ultra | 5 / 106 | 4.5 % |

The camera's *DOF quality* overrides the Graphics setting; *Auto* follows Graphics. Final renders
use at least Cinematic. The adaptive ladder drops the preview to Performance at level 2 and turns
the preview off at level 5 (renders are never reduced).

## Turning it off

DOF stops completely (the passes are not run) with any of: camera DOF off, Graphics → Depth of
field off, Blur amount 0, or a CoC under a quarter pixel at 1080 p.

## Temporal stability

DOF runs after the TAA resolve, so blurred pixels never enter the TAA history. The TAA history is
discarded (`CineView.resetHistory`) on a camera cut, a lens swap, a change of view mode,
orthographic mode, canvas size or render scale, another scene or location, a field-of-view jump of
more than 1° in one frame, and when the camera jumps (teleport, reset) more than 1.5 m in a frame.
Gradual changes — zoom keys, the focus breathing of a pull — reproject like camera motion and keep
the history. Focus changes alone (pulls, animated focus) never reset it: DOF is not in the history,
so it cannot leave a ghost of the previous focus. Checked in the browser: a 0.33 m focus change
during a pull caused 0 resets, a lens swap 1.

DOF quality presets (Graphics → Depth of field, or per camera in the Inspector): Performance,
Balanced, Cinematic, Ultra — kernel rings and maximum blur radius (`DOF_QUALITY` in
`src/rendering/CinematicDof.ts`); final renders use at least Cinematic.
Checked: camera moves with TAA on show no trails; cutting to another camera gives a clean frame.

## Limits

* Light sources smaller than a pixel give slightly mottled bokeh discs (the gather samples a
  fixed kernel; per-pixel jitter was tried and rotated the polygon shapes, so it was removed).
* The blur is clamped at the quality's maximum CoC; extreme macro blur is capped.
* DOF composites after lens distortion: with strong distortion the blur is very slightly offset.
* WebGPU: all WGSL shaders compile (checked by compiling the processed shaders); a live WebGPU
  render could not be checked in the test container (its software WebGPU fails), only WebGL 2.
