# Lighting, environments and rendering

Source: `src/lighting/` (Fixtures, LightingTemplates, LightRig), `src/engine/EnvironmentManager.ts`,
`src/environments/EnvironmentLibrary.ts`, `src/engine/CineView.ts`, `src/rendering/`
(PostEffects, Looks, CubeLut, MaterialPresets).

## Units

| Quantity | Stored as | Engine mapping |
| --- | --- | --- |
| Spot / point light output | candela (cd), or lux at a distance in the inspector | `intensity = cd / 50 000` with inverse-square falloff |
| Directional (sun / moon / key) | lux | `intensity = lux / 50 000` |
| Sky | sun lux (default 100 000 lx) + sky brightness | PlayCanvas dynamic sky luminance |
| Colour | Kelvin (within the fixture's range, 1800–10 000 K for generic types; presets 1800 / 2700 / 3200 / 4300 / 5600 / 6500 / 7500) or RGB | blackbody → linear RGB |
| Camera exposure | ISO, T-stop, shutter, ND, compensation | see [CAMERAS_AND_OPTICS.md](CAMERAS_AND_OPTICS.md) |

Because lights, sky and camera share these units, a scene lit like a real set exposes like
one: a 5600 K key at f/2.8, 1/48 s, ISO 800 needs roughly the same light level as on set.

## Fixtures

`Fixtures.ts` lists 9 named products (ARRI SkyPanel S60-C, Orbiter, L10; Aputure LS 600d Pro,
LS 600x Pro, LS 1200d Pro, STORM 1200x; Nanlite Forza 500B II; Kino Flo Select 30), each linked
to its official product page, and 11 generic types (HMI par, tungsten Fresnel and open face, LED
panel and tube, softbox, lantern, beauty dish, ring light, practical bulb, sun / moon).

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

### Lighting templates

Three-Point, Rembrandt, Butterfly / Paramount, Split, Loop, High Key, Low Key, Film Noir,
Silhouette, Horror (Under-light), Interview (2-camera), Golden Hour, Night Street, Sci-Fi Neon,
Natural Window Light. A template places a group of fixtures around the subject (the selected character / prop, else
the first character, else the placement point), oriented relative to the active camera.

## Environments

43 procedural sets in three groups: **interior** (film studio cyc, living room, bedroom,
kitchen, bathroom, open office, hospital ward, pharmacy, restaurant, classroom, laboratory,
police station, prison block, warehouse, studio apartment, hotel lobby, shopping mall),
**exterior** (city street, downtown, residential area, village, forest, beach, mountain valley,
desert, highway, parking lot, industrial area, construction site, farm, stadium, school and
hospital exteriors) and **special** (abandoned building, post-apocalyptic city, haunted house,
underground tunnel, space station, futuristic city, medieval village, historical city, fantasy
world, empty grid). Each has a `seed` and parameters (width, depth,
rows, clear area …) and is generated deterministically, so the same seed always rebuilds the
same set. Walls and large furniture become navigation colliders.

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
* **Ambience**: procedural Web Audio beds (room tone, wind, rain, ocean, city, forest, hum,
  drone).

## Rendering

* **Backend**: WebGPU when the browser exposes an adapter, otherwise WebGL 2 (Graphics →
  Backend can force one; it is saved and applied after reload).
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

### Quality presets (Graphics dialog)

| Preset | Render scale | MSAA | SSAO | Bloom / DOF / flares | Shadows | Clouds | Sky lighting | Adaptive |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Ultra | 1.0 (TAA) | – | yes | yes | 4096 | volumetric | yes | no |
| High | 1.0 | 4× | yes | yes | 2048 | volumetric | yes | no |
| Medium | 1.0 | 2× | no | yes | 2048 | flat | yes | yes |
| Low | 0.75 | – | no | no | 1024 | flat | yes | yes |
| Mobile | 0.6 | – | no | no | 1024 | none | flat ambient | yes |

Phones and small touch tablets start on **Mobile**. *Adaptive* lowers the render scale (down to
half the preset's) when the frame rate drops below the target and raises it again when there
is headroom. *Restore default* returns to the device's default preset. Captures and exports
always render at the requested output resolution.

## Known limits (stated, not hidden)

* **No full global illumination.** Lighting is direct light + shadows + image-based / sky
  ambient + SSAO. Bounce light from walls, colour bleeding and light leaking through occluders
  are not simulated; sky ambient is not occluded indoors, so interiors with the dynamic sky
  read brighter than a real room. Add bounce / fill fixtures as on a real set.
* Area lights are approximated with spot lights and soft shadows (PCSS); there are no true
  rect-area light integrals.
* Depth of field, motion blur and lens effects are screen-space approximations. Motion blur is
  not rendered.
* Volumetric fog is not lit by the sky dome.
