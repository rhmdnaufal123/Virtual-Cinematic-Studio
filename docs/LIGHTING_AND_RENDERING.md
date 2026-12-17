# Lighting, environments and rendering

Source: `src/lighting/` (Fixtures, LightingTemplates, LightRig), `src/engine/EnvironmentManager.ts`,
`src/environments/EnvironmentLibrary.ts`, `src/engine/CineView.ts`, `src/rendering/`
(PostEffects, Looks, CubeLut, MaterialPresets).

## Units

| Quantity | Stored as | Engine mapping |
| --- | --- | --- |
| Spot / point light output | candela (cd), or lux at a distance in the inspector | `cd / 50 000` linear, encoded for the engine (below) with inverse-square falloff |
| Directional (sun / moon / key) | lux | `lux / 50 000` linear, encoded for the engine |
| Sky | sun lux (default 100 000 lx) + sky brightness | PlayCanvas dynamic sky luminance |
| Colour | Kelvin (within the fixture's range, 1800–10 000 K for generic types; presets 1800 / 2700 / 3200 / 4300 / 5600 / 6500 / 7500) or RGB | blackbody → linear RGB |
| Camera exposure | ISO, T-stop, shutter, ND, compensation | see [CAMERAS_AND_OPTICS.md](CAMERAS_AND_OPTICS.md) |

**Engine encoding.** PlayCanvas reads a light `intensity` below 1 as gamma-encoded (it renders
`colour × intensity^2.2`) and above 1 as linear. `toEngineIntensity()` in `src/camera/Optics.ts`
encodes linear values below 1 with the inverse curve so every light renders its photometric
value. (Until this was fixed, any light under 50 000 cd rendered too dark: a 300 cd LED strip
about 460×, a 40 000 cd head about 25 %; the light meter already assumed linear values.)
The location's practical lights keep their hand-tuned raw values; the meter decodes them.

Because lights, sky and camera share these units, a scene lit like a real set exposes like
one: a 5600 K key at f/2.8, 1/48 s, ISO 800 needs roughly the same light level as on set.

## Fixtures

`Fixtures.ts` lists 9 named products (ARRI SkyPanel S60-C, Orbiter, L10; Aputure LS 600d Pro,
LS 600x Pro, LS 1200d Pro, STORM 1200x; Nanlite Forza 500B II; Kino Flo Select 30), each linked
to its official product page, and 11 generic types (HMI par, tungsten Fresnel and open face, LED
panel and tube, softbox, lantern, beauty dish, ring light, practical bulb, sun / moon), plus the 26
generic fixtures of the LED & RGB category below. New lights get the fixture's full beam angle
(they used to start at half of it).

**Photometric honesty:** a fixture's default output is a *class default* for its type
(`classOutputCd`), labelled as such in the inspector. It is not the manufacturer's published
photometric data. Enter published values (candela, or lux at a distance) in the inspector when
accuracy matters.

Each fixture has a 3D model (head, stand, diffusion, barn doors / softbox / lantern geometry)
that can be aimed with the gizmo or pointed at a target object.

Light inspector: fixture, type (spot / point / directional / area — area is rendered as a soft spot, see limits), output and
dimmer, Kelvin or RGB, beam and field angles, range, shadows on / off, **softness** (above 0.55
the light switches from PCF to PCSS soft shadows with a penumbra sized from the source size),
shadow bias, falloff (inverse-square or linear).

### LED & RGB Lighting (Library → Lighting → *LED & RGB Lighting*)

26 generic LED fixtures in three groups (outputs and watts are typical class values, not
product data):

* **LED strips** — RGB, RGBIC (addressable), warm white 2700 K, cool white 6500 K, neon flex,
  corner (L), ceiling cove, under-desk, wall wash.
* **RGB fixtures** — RGB pixel tube, RGB panel, RGB bulb, neon sign (frame), RGB corner floor
  lamp, RGB wall light (hex tile), TV backlight (loop), RGB accent uplight, gaming light bar.
* **Decorative** — wall sconce, table lamp, floor lamp, pendant, flush ceiling lamp, smart bulb,
  decorative neon ring, ambient light bar.

New LED fixtures are placed at their mounting height (desk strip at desk height facing down,
cove strip near the ceiling facing up, lamps on the floor — snap them onto a table with **J**),
need no light stand, and start without shadow maps (switch shadows on per light).

**Visible emitters.** Strips, tubes and neon are swept meshes along the strip path (`LedShape`
on the light: straight / corner / rectangle loop / circle, length, height, vertical, profile tape
/ neon / tube / bar, width). Each addressable pixel is its own vertex-colour range, so RGBIC
effects run along the strip. Glowing faces use the emitter's surface luminance (cd ÷ emitting
area), capped at about two stops over the current view exposure so a neon sign in a dark room
keeps its colour instead of clipping to white.

**Real light, budgeted.** A strip lights the scene with *Real lights* (1–8) light components
spread along it, each carrying its share of the output and the colour of its stretch of the
strip; only the first casts shadows. Settings → Quality → *LED strip lights* sets the scene
budget (Ultra/Cinematic 48, High 32, Medium 24, Low 12, Mobile 8); when strips ask for more,
each keeps at least one and the rest is shared out proportionally. The inspector shows the
active count and the scene's use of the budget.

**Colour.** Kelvin, or RGB with a colour picker, HEX, R/G/B values, hue, saturation and colour
value; the dimmer is the intensity (HSI). Swatches for common gel colours.

**Effects** (Inspector → Effect; any light, colour effects need an RGB fixture): static,
breathing, pulse, rainbow, color cycle (palette crossfade), flash (palette cuts), strobe (with a
photosensitivity warning above 3 Hz), gradient (palette along the strip, optional scroll) and
music reactive. Speed in Hz, depth, palette (up to 8 colours) and spread along the strip.
Effects play live in the editor; during playback and rendering they follow timeline time, so a
render is reproducible. **Music reactive** follows the loudness envelope (RMS at 60 Hz, fast
attack, ~120 ms release, normalised to the track) of the music clips on the timeline's audio
track — or any audio clip when there is no music clip — read at the timeline time, so scrubbing
shows it and renders match. Without audio on the timeline the inspector says so and the light
stays at its low level; there is no microphone input.

Everything is stored on the light (`led`, `fx`) and saved with the project, prefab and undo
history like any other property.

### Aim at object (Inspector → Light → Aim)

**Follow object** (a list of the scene's objects): choosing one aims the light at it and turns
*Follow target* on, so wherever the light or the object is moved — by the gizmo, the inspector, a
keyframed animation during playback or a render — the beam keeps pointing at it (checked: error
< 0.02° after moving the light to four places, moving the object and playing an animated move).
*None* stops following and keeps the current direction. The inspector shows *· following* next to
the target. *Aim at object…* then tap an object (the beam goes to its focus point) or any floor / wall point
in the viewport (Esc or *Cancel* stops). *Aim at selection* (Shift+click the light and the
target), *Aim at centre* (of the characters and props), *Aim at camera*, *Clear target*,
*Reset direction* (target cleared, light levelled, heading kept). *Follow target* keeps the light
pointed while the target or the light moves (a constraint: the target is a reference, never the
light's parent, and the aim is saved with the project); *Lock rotation* keeps the rotate tool off
the light. The viewport draws a line to the target, a cross on it and, for spots, the outer-cone
circle where the beam lands; the inspector shows the distance, the beam diameter there and the
illuminance (lux) at the target. Spot / Fresnel / COB / softbox: the beam centre goes to the
target; panels turn their face to it; tubes keep their own roll. Omni bulbs, lanterns and
practicals have no beam to aim. Deleting the target leaves the light pointing where it was.

### Lighting templates

Three-Point, Rembrandt, Butterfly / Paramount, Split, Loop, High Key, Low Key, Film Noir,
Silhouette, Horror (Under-light), Interview (2-camera), Golden Hour, Night Street, Sci-Fi Neon,
Natural Window Light. A template places a group of fixtures around the subject (the selected character / prop, else
the first character, else the placement point), oriented relative to the active camera.

## Environments

44 procedural sets in three groups: **interior** (film studio cyc, living room, bedroom,
kitchen, bathroom, open office, hospital ward, pharmacy, restaurant, classroom, laboratory,
police station, prison block, warehouse, studio apartment, hotel lobby, shopping mall),
**exterior** (city street, downtown, residential area, village, forest, beach, mountain valley,
desert, highway, parking lot, industrial area, construction site, farm, stadium, school and
hospital exteriors) and **special** (abandoned building, post-apocalyptic city, haunted house,
underground tunnel, space station, futuristic city, medieval village, historical city, fantasy
world, open terrain, empty grid). Each has a `seed` and parameters (width, depth,
rows, clear area …) and is generated deterministically, so the same seed always rebuilds the
same set. Walls and large furniture become navigation colliders.

### Relighting imported environments (`src/lighting/EnvironmentRelight.ts`)

Environments from Sketchfab often have their lighting baked in. The import dialog reads the glTF
(no render) and reports what it found: **unlit** materials (`KHR_materials_unlit`: shading painted
into the colour), **lightmaps in the emissive slot** (the emissive map is the colour map, is named
bake / lightmap / LM, sits on floors, walls or ceilings, or most materials carry one), **baked AO**
on a second UV set, colour textures **named "baked"**, **emissive light sources** (lamps, screens)
and **lights of the original scene** (`KHR_lights_punctual`).

Mode per environment (import dialog, then Inspector → environment group → *Relighting*):

| Mode | Unlit (baked colour) | Lightmap in emissive | File's own lights | Scene shadows |
| --- | --- | --- | --- | --- |
| **Use Scene Lighting** (default) | lit, colour texture as albedo, baked emissive 0 | lit, lightmap at 0 | off | on (toggle) |
| **Preserve Original** | unchanged (unlit) | baked light only (unlit), no scene shadows | on | — |
| **Hybrid** | albedo × (1 − s) lit + baked × s | albedo × (1 − s) lit + lightmap × s | off (toggle) | on (toggle) |

Emitters, baked AO and plain PBR materials are not changed by the mode (only the scene-shadow
toggle). Nothing is deleted: the relit materials are clones, the originals and every texture stay
on them, the source file is untouched and switching mode (or Undo) brings the original back.
Environments imported before this feature have no mode and keep their materials exactly as in the
file until one is chosen.

Limit: shading painted into a colour texture cannot be separated from the albedo; in Use Scene
Lighting those baked shadows stay in the texture under the scene's own shadows (the report says
so for such materials). Preserve Original or Hybrid avoid it.

**Presets** (same panel) set the scene's lighting for the environment: *Match Scene* (no change),
*Daylight* (11:00), *Golden Hour* (17:36), *Sunset* (18:36), *Night* (22:30) — dynamic sky, sun,
exposure and white balance, the time eased —, *Studio* (dark studio sky plus a Studio Softbox setup
of real lights), *HDRI* (the scene's chosen HDRI; asks for one if none is set) and *Custom* (hour,
sun lux, ambient, white balance, exposure compensation). A preset switches the environment to Use
Scene Lighting unless it is in Hybrid.

Checked in the browser (studio fixture made "baked": unlit floor, wall lightmap, glowing vase, a
lamp light): detection in the dialog; per-mode materials on the live mesh instances; the file's
lamp off / on; undo; Golden Hour / Studio / HDRI presets; and pixels — with the scene lights and
sky turned dark, the lightmapped wall stayed at 109 → 108.6 (mean luminance) in Preserve Original
and fell 178 → 0 in Use Scene Lighting, so it is lit once, by one or the other.

### Terrain sculpting and vegetation (`src/environments/TerrainEdit.ts`)

Environment → **Terrain & vegetation** arms a brush; drag on the ground in the editor view
(one finger on touch screens, two fingers still navigate; right- or Alt-drag still orbits). A
ring that follows the ground shows the radius. Each stroke is one undo step.

* **Raise / Lower** add or remove height (metres per dab at the centre, cosine falloff).
  **Flatten** pulls the ground towards the height where the stroke started. **Smooth** averages
  out bumps (5 × 5 box filter, blended by strength).
* Sculpting is a 96 m × 96 m grid of offsets (0.5 m spacing) centred on the origin, added to the
  location's own heightfield and saved in the scene as Int16 millimetres (±32 m). It works on the
  locations built on terrain: *Open Terrain (sculptable)*, village, medieval village, forest,
  mountain valley, desert, farm and fantasy world. Interiors and paved streets have flat floors
  and only accept planting. Once sculpted, the terrain mesh is rebuilt finer (about 0.75 m, at
  most 260 × 260 vertices).
* **Plant** scatters broadleaf, pine or palm trees, bushes, grass tufts or rocks in the brush,
  keeping a minimum spacing per kind; **Erase plants** removes items inside the brush. Plants
  sit on the sculpted ground and are saved as a compact list (kind, position, scale, rotation).
* While dragging, the location is rebuilt as a live preview, paced by how long a rebuild takes
  on the device; the stroke is written to the project when the pointer is released.
* Physics, character placement and the editor camera's ground follow the sculpted height.
  Painted trees are built like the location's own trees (thicker trunks become navigation
  colliders); bushes, grass and rocks are visual set dressing only.

### Sky, sun and weather (`EnvironmentManager.ts`)

* **Dynamic sky** (PlayCanvas `DynamicSky`): time of day (or manual elevation / azimuth), sun
  lux, turbidity / haze, flat or volumetric clouds with coverage, sky brightness. The sun light
  follows the sky. At night the sun fades and *practicals* (lamps, street lights, lit windows)
  switch on with the night factor.
* **HDRI sky**: any HDR from the project (e.g. downloaded from Poly Haven) with rotation and
  intensity; the key directional light stays available for shadows.
* **Colour sky**: a flat backdrop colour for studio work.
* **Weather**: rain, snow and dust particle systems with wind; exponential fog with colour and
  density; volumetric fog that scatters the sun and spot lights (it is not lit by the sky
  itself).
* **Practical effects** (Add → Props): *Campfire* and *Fire Barrel* (additive fire particles,
  embers, a smoke plume and a 1900 K point light of ~1500 / 1200 lm that flickers between
  roughly 70 % and 110 %), *Smoke / Fog Machine* (low, drifting smoke) and *Steam Vent*
  (`FxLibrary.ts`). They are real-time particle systems that show the look and placement of an
  effect — not fluid simulations — and the smoke is unlit (it does not take light colour from
  the scene).
* **Ambience**: procedural Web Audio beds (room tone, wind, rain, ocean, city, forest, hum,
  drone).

### Time of day and exposure (Environment → Time of day & exposure; `src/environments/TimeOfDay.ts`)

* **Clock**: digital 24 h readout, slider with the day's phases underneath, hour / minute inputs,
  ▶ Play / ❚❚ Pause with a speed (1 min/s … 3 h/s) and quick times (dawn, morning, noon,
  afternoon, golden, night) that ease the sun there instead of jumping. Phases: night 00:00–04:59,
  dawn 05:00–06:59, morning 07:00–10:59, midday 11:00–14:59, afternoon 15:00–16:59, golden hour /
  sunset 17:00–18:59, night 19:00–23:59. The sun path is a simplified mid-latitude arc, not a
  geolocated ephemeris. Playing the clock saves the time a few times a second without filling
  the undo history; a time-of-day keyframe track still overrides it during timeline playback.
* **Viewport exposure**: *Auto* (adapts from the raw scene to middle grey, with EV
  compensation; it runs from a base exposure of 1 — an extra base scale used to be applied on
  top and blew night scenes out to white) or *Manual EV* (EV100), its own
  white balance (K) and an *Ambient* multiplier for the sky's environment lighting / flat
  ambient. Sky brightness and sun intensity (klx) sit beside them. Cine cameras keep their own
  exposure (Inspector → Camera); a camera on auto exposure now honours its compensation.
* **Cameras follow the light** (on by default): when the sun or sky changes by a quarter stop,
  cameras on manual exposure are re-metered (ND, then ISO, then compensation) like an operator
  would, so a set-up done at dusk is not blown out at noon. Turn it off to keep hand-set values.
* **Presets**: *Realistic* (physical daylight, auto exposure, neutral), *Cinematic* (eases to
  17:54, haze, −0.5 EV, warmer balance, less fill), *Studio Lighting* (dark backdrop, no sun, low
  ambient — the scene lights do the work), *Reset Environment* (sky, weather and exposure back to
  the location's own defaults). Each is one undo step.

* **Night**: the dynamic sky's own night defaults (moon = 1 engine unit, night glow ≈ 1800 lx at
  this project's scale) are replaced with physical values: full moon 0.3 lx, urban night sky
  glow 2 lx. Helper lines are drawn exposure-independent so they keep their colours at night.
  The rest of the effect's night values were also in its own units and are set relative to the
  night glow (`src/engine/nightSky.ts`): night clouds were lit ~2000× brighter than the sky
  around them, so any cloud cover turned the night sky flat grey and lit the scene through the
  sky lighting; they now read a little above the sky (city glow on the cloud base). Stars are
  small and sparse (the defaults read as snow at long focal lengths), the moon disc ~2000× the
  glow, the dusk glow towards the set sun of the order of the twilight sky.
* **Dusk / blue hour**: the effect's daylight model has no ozone absorption, so with the sun
  1.5°–7° below the horizon it rendered a neutral grey sky, and it was still far too bright at
  −6° before dropping ~100× within a few minutes. It now fades out over sun 0° … −4°, and the
  night colour (deep blue) is raised to a twilight zenith luminance from measured clear-sky
  values (≈ 100 cd/m² at −2°, 15 at −4°, 2 at −6°, ×7 per 2°) until it meets the night glow
  around −9°. The sky illuminance used for metering and the sky-lit ambient follow the same
  curve (≈ 90 lx at −4°, ≈ 13 lx at −6°, 2 lx at night). This is a calibration of the engine's
  sky, not a physical atmosphere model: no Earth shadow, no Belt of Venus, no light pollution
  colour.

### Viewfinder meter scale (camera view, on by default; overlays → *Viewfinder meter scale*)

A small exposure level scale like the one in a camera's viewfinder info line —
`-3 · · 2 · · 1 · · 0 · · 1 · · 2 · · +3` with ⅓-stop ticks and a pointer — sits in the camera
HUD's info line (next to timecode · HFOV · DOF: at the bottom of the view, or under the top HUD
when the on-screen sticks are on). It shows the same reading as the full meter below (rendered
frame, current metering mode), so it follows the lights, the sky / environment and the camera's
ISO, shutter, T-stop and ND: checked headless, ISO 100 → 400 moved it +2.00 and +2 stops of ND
moved it −2.00. `MM` = manual exposure (the pointer is the metered offset), `AE` = auto exposure.
The value is white within ±0.5 stop, red over, blue under; beyond ±3 a blinking arrow replaces
the pointer at that end. Without a reading for the active camera from the last 3 s it shows no
pointer and "—" (never a value derived from the settings alone). Tap it to open the full
Exposure meter; while that panel is open the small scale steps aside. Keeping it on keeps the
meter's tiny passes running (every ~6 frames, async readback).

### Exposure meter (camera view → top bar overlays → *Exposure meter*; `src/rendering/ExposureMeter.ts`)

The meter reads the rendered camera frame, not the settings. A `CameraFrame` effect (only
built and run while the meter, the viewfinder scale or the histogram is shown; otherwise it adds no passes) downsamples
the frame every ~6 frames to a 96×54 grid twice:

* **linear**: the HDR scene colour before tone mapping × the exposure the renderer applied
  (`E`), i.e. display-referred linear light, where 0.18 is middle grey;
* **display**: the same cells after the camera's tone curve and sRGB encoding (8 bit), which
  is what the histogram, clip and crush figures use.

Only the cells inside the camera gate count (letterbox / pillarbox bars are ignored). Per cell
`L = 0.2126 R + 0.7152 G + 0.0722 B`. Modes:

| Mode | Measured luminance `Lm` | Target |
| --- | --- | --- |
| Evaluative | weighted geometric mean of `L`, weight 0.6 + 0.4·gauss(σ 0.35) from the centre, darkest and brightest 2 % trimmed | 0.18 |
| Center weighted | weighted geometric mean, weight gauss(σ 0.18 of frame height) | 0.18 |
| Spot | geometric mean inside a disc of radius 4.5 % of the frame height at the tapped point (*Set spot*, then tap the frame) | 0.18 |
| Highlight priority | 99.5th percentile of `L` | 0.18 · 2^2.5 (highlights about 2.5 stops over grey keep detail under the filmic curves) |

`offset = log2(Lm / target)` in stops. Within ±0.5 stop the status is **Proper**, above it
**Over** (red), below **Under** (blue). The needle sits on a −3…+3 EV scale with ⅓-stop ticks.

Exposure values shown: `Cam EV` is the EV100 the renderer actually applied, recovered from the
exposure multiplier, `log2(50000 / (2.5·E))`. On manual exposure it equals the camera settings,
`EV = log2(N²/t) − log2(ISO/100) + ND stops` (minus compensation); on auto exposure it is what the
adaptation chose. `Scene EV = Cam EV + offset` — the EV100 the camera would need for
the metered area to land on its target. ISO, T-stop, shutter, ND, compensation and AUTO are the
camera's own values.

Overlays (each off by default, toggled in the meter panel or the top bar; when off they cost
nothing — the effect is inactive and builds no shader pass):

* **Histogram**: luma (white) and additive R/G/B, 64 bins over the gated cells, square-root
  scale; % clipped (any channel ≥ 250/255) and % crushed (luma ≤ 4/255).
* **False colour**: on the final sRGB signal — < 2.5 % purple, 2.5–4 % blue, 38–42 % green
  (grey), 52–56 % pink (skin), 97–99 % yellow, ≥ 99 % red; everything else greyscale. Legend at
  bottom right.
* **Clip warning**: pixels with any channel ≥ 99 % blink magenta / black.
* **Zebras**: the existing zebra stripes.

Verified in this container on WebGL2 (swiftshader): changing ISO by two stops moves the offset
by two stops while Scene EV stays the same, and spot readings follow the tapped quadrant. The
WebGPU path (same passes in WGSL, top-down readback) could not be run here — the software WebGPU
adapter lost its device — so it is untested until it is run on real hardware.

### Global illumination (`src/engine/gi/`)

Environment → **Global illumination** (on by default). A grid of light probes is fitted inside
the set (World layer geometry, inset from walls / floor / ceiling so no probe sits outside the
room) and baked on the GPU in the background:

1. Each probe renders a small cube map (8–16 px per face, 6 faces, packed into one RGBA16F
   atlas, a batch of probes per frame) of the set lit by the sun, lights, practicals and — from
   the second pass on — the previous pass's GI. That gives **multiple bounces** (1–3).
2. The atlas is read back and projected on the CPU into L1 spherical harmonics: bounce radiance
   (RGB) and **sky visibility** (the fraction of the sky dome each direction can see; the
   alpha of the capture marks where no geometry was hit).
3. The result goes into four 3D textures. Global `StandardMaterial` chunk overrides (GLSL and
   WGSL) change every lit material:
   * diffuse ambient = sky ambient × visibility(normal) + bounce(normal) — interiors are only lit
     by the sky through their windows and by light bouncing off walls, floor and furniture, with
     colour bleeding; this is what removes the "too bright" flat-lit look of rooms;
   * reflections = environment × visibility(reflection dir) + bounce — interiors no longer
     mirror the open sky.

| Quality | Probes (max) | Face size | Min spacing |
| --- | --- | --- | --- |
| Low | 160 | 8 px | 0.9 m |
| Medium | 400 | 12 px | 0.6 m |
| High | 900 | 16 px | 0.45 m |

The bake restarts automatically (after a short delay) when objects, assets, the sky, sun or
lights change, and pauses while the timeline plays or a gizmo is dragged; the previous result
stays visible until the new one is complete. *Re-bake* forces it. Renders / exports wait for a
running bake to finish before the first frame. *Bounce intensity* scales only the bounced light
(1 = physical). Devices without renderable half-float textures fall back to the plain sky
ambient (status *unsupported*).

### Stage lights, moving heads and the stage console (`src/lighting/MovingHead.ts`, `StageConsole.ts`, `StageRigs.ts`)

Lighting library → Fixtures → **Stage** adds generic stage fixture classes (no brand names;
outputs are typical class values shown as *class default*, not manufacturer photometrics):
moving head beam 230 W (3°), spot 300 W LED (18°), hybrid 350 W (8°), wash 19×15 W RGBW (30°),
mini moving head 60 W (15°), tilt-only moving LED bar, followspot 1200 W on a stand, LED PAR,
PAR64 1 kW, ellipsoidal profile 750 W, LED strobe, 2-lite blinder and LED batten. Stage fixtures
start without shadow maps (many lights) and with a 60 m range.

**Moving heads** have a real yoke: the light object is the base (on the floor, or hung upside
down from a truss: rotation X = 180), a pan node turns about the base axis and a tilt node at
the fixture's pivot height carries the head geometry *and the light components*, so the beam,
the light it casts, the inspector readouts and the aim helpers all follow pan / tilt. Tilt 0 =
straight out of the base, 90 = level toward the base front; each class has its own pan / tilt
range (e.g. ±270° / ±135°). Programs (Inspector → *Moving head*): Static, Circle, Figure 8, Pan
sweep, Tilt wave, Ballyhoo, Fan in / out, Random (smooth, repeatable) and **Follow target**.
They are pure functions of time: the editor uses the wall clock, playback and renders use the
timeline time, so every render repeats the same movement. *Aim at object* on a moving head
moves the yoke (the base stays rigged where it is); *Follow* switches it to the Follow program,
which picks the pan solution nearest the current one so the yoke never spins round.

**Haze** (Stage console → Haze, `environment.stageHaze`) makes beams of stage fixtures visible:
nested additive cones from the lens, coloured and dimmed with the light (and its effect), cut
where they meet the floor / stage under the fixture. They live on their own *StageBeams* layer,
so picking, snapping, autofocus and ray casts ignore them. This is an approximation, not
volumetric scattering: objects inside a beam do not cast shadows into it, and a beam is not
stopped by walls other than the surface under the fixture. Haze does not trigger a GI re-bake.

**Stage console** (Lighting → *Stage console*) controls many fixtures at once — all stage
fixtures, moving heads only, the selected lights or a console group — each change one undo step
(slider drags coalesce): movement program with speed, pan / tilt size and *spread* (phase offset
across the fixtures, ordered across the rig, plus fan positions), a common pan / tilt position,
follow an object, colour (white-only fixtures are skipped), white in Kelvin (clamped to each
fixture's range), effects with a *chase* offset (colour chase, flash, breathe, pulse, strobe,
rainbow), dimmer master with Blackout / Full, zoom (beam angle) and grouping the selection.
**Rigs**: *Concert* (two 8 × 5 m goalpost trusses, 6 hung spots on Circle, 6 floor beams on
Fan, 4 front washes on the subject, 4 PAR uplights on a colour chase, 2 blinders), *Club / DJ*
and *Theatre* (followspot following the subject, two profiles on stands, PAR64 back light).
Rigs are added as one group around the selected subject relative to the active camera, with
console groups already named. Gobos, prisms, colour wheels, iris and frost are not simulated.

Truss props (Props → Set Construction): 4 m box truss, 5 m tower, 8 × 5 m goalpost and an
8 × 4 m stage deck; each truss is one merged mesh. The goalpost collides (camera navigation,
light-meter occlusion) only with its legs and top beam, so cameras and light pass under it.

## Rendering

* **Backend** (`src/engine/RendererHealth.ts`): before starting, the app probes WebGPU (adapter,
  device, limits, features; 5 s timeouts) and WebGL 2. WebGPU is used only when the probe passes,
  otherwise WebGL 2. While running on WebGPU the app watches for a lost device, validation errors
  in the first 15 s and black frames (the viewport sampled several times); any of those switches
  to WebGL 2 in place, without reloading and without changing the scene, shows a message, and
  remembers the failure for this browser build and renderer revision (`WEBGPU_RENDERER_REV`,
  bumped when a release fixes a WebGPU failure) so the next start goes straight to WebGL 2. If neither
  backend starts, a diagnostics page lists what each probe found, with *Reload*, *Force WebGL 2*
  and *Copy diagnostics*. Graphics → Renderer shows the backend, GPU, fallback reason and a
  *Try WebGPU again* button; Graphics → Backend can force one (applied after reload).
  Shader chunks patched by the app must stay valid WGSL: `textureSample` (implicit derivatives)
  only in uniform control flow; a branch on a private or per-pixel value needs `textureSampleLevel`
  or the sample hoisted out of the branch. A WGSL shader that includes an engine chunk must not
  redefine what the chunk defines (the exposure meter's display pass redefined `getExposure()`
  next to `tonemappingPS`; WGSL rejects redeclarations, so WebGPU fell back at every start once
  the viewfinder meter was on by default). Effect shaders are checked by compiling their generated
  WGSL headless (see TESTING.md, "WGSL compile check").
* **Post stack** (per camera, see Inspector → Camera → Post / look): tone mapping (ACES, ACES 2,
  AgX, Filmic, Neutral, Linear), bloom with threshold, vignette, film grain, sharpen,
  saturation / contrast / brightness / tint, shadows / highlights / vibrance, an optional
  imported **.cube LUT** with amount, plus the lens effects (DOF, distortion, chromatic
  aberration, flares).
* **Looks**: 12 presets (Clean Digital, Hollywood Cinematic, Warm Film Print, Cool Film Print,
  Flat / Log-style Monitor, Vintage Film, Horror, Thriller, Sci-Fi, Documentary, Commercial,
  Music Video) that set the post parameters; any edit switches the look to *Custom*.
* **LUTs**: `.cube` 3D LUTs of any size are parsed, resampled to the engine's 16×16×16 strip
  and applied after tone mapping. Use display-referred LUTs (Rec.709 / sRGB in → out);
  log-to-display LUTs expect log footage and look wrong on a tone-mapped render.
* **Exposure**: in camera view the exposure is the camera's physical exposure (or auto
  exposure if the camera is set to auto); the editor perspective view auto-adapts so any
  location stays readable.

### PiP preview (viewport toolbar → PIP, `Engine.renderPip`)

The PiP shows the active camera through **the same pipeline as the Camera Preview**: a second
`CineView` with its own `CameraFrame` gets the same `apply()` call the camera view uses — camera
position and rotation, sensor gate aspect and vertical FOV, focal length, aperture and focus
distance (physical DOF + bokeh, CoC scaled to the PiP's own height), exposure (manual camera
exposure or the camera's auto exposure with its compensation), white balance, grade, tone
mapping, LUT, bloom, vignette, chromatic aberration, distortion, grain, sun flares — plus its own
copy of the dynamic sky and volumetric fog (`EnvironmentManager.attachFrame`). It renders first
into an RGBA8 target; the main view then draws that finished frame into its corner at the end of
its compose pass (`PipCompositeEffect`, decoded with the inverse of the compose encoding so the
pixels pass through unchanged). Any camera or post change applies on the next frame.

*Audit (before)*: the PiP was a plain camera with no post stack — no DOF, no grade, LUT or white
balance, ACES 2 regardless of the camera's tone curve, the sky as the still environment atlas,
and only the exposure scale. Measured with a graded camera at T2.1 (48×27 downsample of the
Camera Preview gate vs the PiP): mean difference **80.6 / 255 per channel** (the PiP 80 levels too
bright, background sharp where the camera's is defocused); after: **4.7 / 255**, mean luma within
0.5 / 255 (the rest is resampling of a 347×184 render against a full-size one).

The editor view no longer applies the active camera's lens vignetting (it belongs to the
camera's image), so the PiP corner is not darkened by it.

Quality (⚙ next to the PiP label; kept per device):

| Mode | What it renders |
| --- | --- |
| **Match Camera Preview** (default) | Camera Preview quality (TAA, SSAO, MSAA, DOF quality, render scale, upscaler) at the PiP's displayed size in device pixels. Badge **MATCH**. |
| **Performance** | Half the displayed size, no TAA / SSAO / MSAA, *performance* DOF. Badge **REDUCED**. |
| **Custom resolution** | Camera Preview quality at 480 – 1920 px wide (height from the gate aspect), scaled to the PiP; marked reduced when it is below the displayed size. |

The label shows the size the PiP was actually rendered at (from the engine, not from the
setting). The PiP costs a second render of the scene, including its shadow maps; on iPad use
*Performance* when the frame rate matters more than the preview.

### Quality presets (Graphics dialog)

| Preset | Render scale | MSAA | SSAO | Bloom / DOF / flares | Shadows | Clouds | Sky lighting | Anisotropy | FPS cap | Adaptive |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ultra Cinematic | 1.25 (supersampled, TAA) | – | yes | yes | 4096 | volumetric | yes | 16× | off | no |
| Desktop Ultra | 1.0 (TAA) | – | yes | yes | 4096 | volumetric | yes | 16× | off | no |
| Desktop High | 1.0 | 4× | yes | yes | 2048 | volumetric | yes | 8× | off | no |
| Medium | 1.0 | 2× | no | yes | 2048 | flat | yes | 4× | off | yes |
| Low | 0.75 | – | no | no | 1024 | flat | yes | 2× | off | yes |
| Tablet High | 1.0, pixel ratio ≤ 1.5 | 2× | yes | yes | 2048 | flat | yes | 8× | 60 fps | yes (target 40) |
| Tablet Balanced | 0.85, pixel ratio ≤ 1.25 | – | no | bloom + DOF | 1024 | flat | yes | 4× | 60 fps | yes |
| Tablet Performance | 0.7, pixel ratio 1 | – | no | no | 1024 | none | yes | 2× | 30 fps | yes |
| Mobile Performance | 0.6 | – | no | no | 1024 | none | flat ambient | 1× | 30 fps | yes |

Changing any individual setting switches the dialog to **Custom**.

* **Render resolution** (25 %–125 %, with 25/50/75/100/125 % chips) and **Render scale** (Auto or
  fixed 100 / 90 / 80 / 75 / 70 / 67 / 50 %). Below 100 % the camera frame renders into a smaller
  target and is upscaled by the chosen upscaler (Graphics → Upscaling: spatial bilinear + CAS or
  temporal TAA upscale; see [METALFX.md](METALFX.md)). Above 100 % the canvas back buffer itself
  is enlarged (`RESOLUTION_FIXED`, e.g. 611 CSS px → 764 px at 125 %) and the browser scales it
  down — real supersampling, at roughly 1.56× the pixel cost.
* **Frame-rate limit** (off / 24 / 30 / 60): the engine stops rendering automatically
  (`app.autoRender = false`) and requests a frame only when the interval has elapsed, which
  saves battery on iPad / phones. Off renders at the display rate.
* **Anisotropic filtering** (1×–16×, clamped to the GPU's maximum) is applied to every
  mipmapped texture, including ones loaded later.
* **Recommended preset**: the dialog marks the preset suggested for this device. Phones →
  Mobile Performance; tablets (iPad included, detected through touch points) → Tablet Balanced,
  Tablet High with ≥ 6 GB reported memory, Tablet Performance with ≤ 3 GB or ≤ 4 cores;
  desktops → Desktop Ultra with ≥ 12 threads and ≥ 8 GB, otherwise Desktop High.
  The browser only exposes coarse hints (`hardwareConcurrency`, `deviceMemory`), so this is a
  starting point, not a benchmark. *Restore default* returns to it.
* *Adaptive* lowers the render scale (down to half the preset's) when the frame rate drops below
  the target and raises it again when there is headroom (dynamic resolution). **Adaptive
  shadows**: while the scale is at 65 % or less, every shadow map (sun and lights) drops to half
  the preset size (not below 512) and returns when the frame rate recovers
  (`Engine.effectiveShadowResolution`, `shadowCap` in ObjectViews). Captures and exports always
  render at the requested output resolution with full-size shadows.
* Other levers already in place: lazy-loaded and cached library thumbnails, Draco / meshopt /
  KTX2 compressed assets, the engine's frustum culling, clustered lighting with an LED light
  budget, a frame-rate cap, pixel-ratio caps, and location geometry plus vegetation merged into
  a few static meshes (`MeshMerger`) instead of one draw call per piece. Not implemented: GPU
  instancing of repeated props and mesh LODs (the procedural models are already low-poly;
  imported GLBs render at their own detail).

### Performance overlay (Graphics → Performance overlay)

Shows FPS, frame time and the active FPS cap; CPU time split into update and render; GPU frame
time from timer queries when the device supports them (otherwise *n/a* — never an estimate);
draw calls, primitives and mesh instances; scene objects and lights; texture memory and total
VRAM (textures + vertex + index buffers) as tracked by the engine; the backend and the effective
render scale.

## Known limits (stated, not hidden)

* **Global illumination is probe-based, not path traced.** Light is stored per probe as
  first-order spherical harmonics (a smooth, low-frequency field), so sharp contact bounce, small
  emissive caustics and light passing through thin gaps narrower than the probe spacing are not
  resolved. Characters and props moved after the bake are lit by it but only re-bake when
  editing stops; walls thinner than the probe spacing can leak a little light.
* Area lights are approximated with spot lights and soft shadows (PCSS); there are no true
  rect-area light integrals.
* Depth of field and lens effects are screen-space approximations. Motion blur is not shown in
  the real-time viewport; renders can include it (Render → Motion blur), averaged from sub-frame
  renders over the camera's shutter — accurate in timing, but with few samples a fast object
  shows as several overlapping copies rather than a smooth streak.
* Volumetric fog is not lit by the sky dome.
* Stage haze beams are additive cones, not volumetric light: they are not shadowed by objects in
  the beam and only stop at the surface under the fixture.
* LED strips light the scene through a limited number of point / spot lights along their length,
  not as true line or area emitters; close to a long strip the wash shows the individual
  lights. Neon and strip glow is emissive (it shows in reflections and bloom, and in GI after a
  bake) but only the real lights cast light in real time.
* At very low sun (dawn / dusk) the dynamic sky sets the sun light's intensity itself, so the
  engine's gamma rule for intensities below 1 still darkens the last minutes of direct sun
  slightly.
