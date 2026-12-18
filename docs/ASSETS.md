# Assets: import, online sources, licences and materials

Source: `src/assets/` (Importer, GlbWriter, MeshParsers, providers/*), `src/ui/panels/AssetPanels.tsx`,
`src/ui/inspector/MaterialEditor.tsx`, `src/rendering/CubeLut.ts`. Tests: `tests/assets.test.ts`.

## Import (drag & drop onto the viewport, **Ctrl+I**, or Assets → Import)

| Format | Handling |
| --- | --- |
| **GLB** | Stored as is; meshes, materials, textures, skins and animations load through PlayCanvas. **Draco** (`KHR_draco_mesh_compression`), **meshopt** (`EXT_/KHR_meshopt_compression`, e.g. gltfpack output) and **KTX2 / Basis** textures (`KHR_texture_basisu`) are decoded on load (see *Compressed assets* below). The import report names the compression used and warns about any *required* extension the engine does not implement. |
| **glTF** (+ .bin + textures, or a ZIP of them) | Packed into one self-contained GLB in the browser (`packGltf`); missing companion files are listed. Meshopt buffer references are remapped and empty meshopt fallback buffers are dropped while packing. |
| **OBJ + MTL** | Parsed (`parseObj`, n-gons triangulated, MTL diffuse / opacity / shininess) and written as GLB. |
| **STL** (binary / ASCII) | Parsed, converted from Z-up to Y-up, written as GLB. |
| **PLY** | Mesh PLYs (ASCII / binary, vertex colours) become GLB; **Gaussian-splat** PLYs (detected from `f_dc_* / scale_* / rot_*` properties) load as splats. |
| **SOG** | PlayCanvas compressed Gaussian splats. |
| **HDR** (Radiance) | Environment / sky lighting (Environment → Sky → HDRI). |
| **PNG / JPEG / WebP / AVIF / KTX2 / .basis** | Textures for the material editor. KTX2 and .basis are transcoded by the Basis Universal worker to a GPU-compressed format the device supports (ASTC, ETC2, BCn …), so they also stay compressed in VRAM. |
| **MP3 / WAV / OGG / M4A / AAC / FLAC / Opus** | Added to the timeline at the playhead. |
| **.cube** | 3D LUT, validated on import, applied per camera (see rendering docs). |
| **ZIP** | Expanded; every supported file inside is imported (glTF sets are packed together). |
| **Project JSON / ZIP** | Opens as a project (a copy gets a new id if the project already exists). |

Refused with an explanation of how to convert (never silently): **FBX** (no reliable browser
loader → Blender or FBX2glTF to GLB), **USD / USDZ / USDA / USDC** (needs a USD runtime →
Blender), **EXR** (decoder not in this build → convert to .hdr), **BVH** (retargeting onto the
built-in mannequins not implemented → retarget in Blender, export animated GLB), **Blend, DAE,
3DS, ABC, MAX, C4D** (export glTF from the authoring tool).

### Model preview before placing

Importing a 3D model (file browser, drag onto the Assets panel, or an online download) opens
the **Model preview** instead of dropping it straight into the scene. It renders the model on a
private layer of the main engine (no second WebGL/WebGPU context) and lists what was actually
loaded: dimensions in metres, triangle count, meshes, materials, textures (with the largest
size), animation clips, file size, bounding box and the licence. Drag the picture to orbit.
Actions:

* **Import** — keep it in the project library only.
* **Import and place** — add it in front of the camera.
* **Replace selected** — swap the selected object: a model keeps its object and only changes
  asset; any other object is replaced by the new model at the same position, rotation, scale and
  parent.

The preview also stores a thumbnail (shown in the asset list) and the measured statistics on
the asset. Assets already in the library have a **Preview** button.

### Library thumbnails (Characters, Props, Lighting)

Every built-in character, prop and light fixture card shows a **rendered 3D thumbnail**, not a
drawing. `src/engine/Thumbnails.ts` builds the real object (the same `createView` code the
scene uses: procedural model, fixture geometry, LED strip pixels and effect colours) on a
private render layer far below the scene, frames it from its bounds at a three-quarter view
(35° yaw, 12–22° pitch) on a neutral studio floor with key / fill / rim lights, and reads the
frame back as a JPEG. Lights are shown switched on: their emitter, glow and LED pixels are lit
and their beam falls on the floor.

* **Lazy** — a card asks for its thumbnail only when it scrolls within ~240 px of view
  (`IntersectionObserver`); off-screen requests are dropped from the queue. Renders are serial,
  one per frame, on the main engine (no second GPU context).
* **Cached** — results live in memory and in the browser Cache Storage (`vcs-thumbs-v4`), so a
  reload or an offline session shows them immediately. Bumping `THUMB_VERSION` discards old
  caches.
* **Fallback** — while a thumbnail renders, or if rendering fails, the card shows its colour
  swatch (skin / clothing colours, prop colour, light colour).
* **Preview** — hover a card for ~0.5 s with a mouse, or tap the **i** button on touch, to open
  a large preview with details: props show category and size; characters show category and
  height; lights show an **info card** (type and category, class output in cd or lx, beam and
  hot-spot angle, CCT range, RGB/HSI and addressable pixels, default effect, dimensions, real
  light count for strips, typical power draw and supply for generic classes, and the product
  page for named fixtures). Typical power figures are class estimates, labelled as such.

### Compressed assets

`src/engine/Decoders.ts` configures three decoders before the PlayCanvas application is created:

| Decoder | Used for | Files (`public/wasm/`) |
| --- | --- | --- |
| Draco (`dracoInitialize`, worker) | `KHR_draco_mesh_compression` | `draco/draco.wasm.js`, `draco.wasm.wasm` |
| Basis Universal (`basisInitialize`, worker) | KTX2 / .basis textures, `KHR_texture_basisu` | `basis/basis.wasm.js`, `basis.wasm.wasm` |
| meshoptimizer (`meshoptInitialize`) | `EXT_meshopt_compression`, `KHR_meshopt_compression` | `meshopt/meshopt_decoder.mjs` |

All three are lazy: nothing is downloaded until the first asset that needs it (about 1 MB in
total). Draco and Basis use two workers on machines with 8 or more cores, otherwise one. The files
come unmodified from the PlayCanvas Engine repository at the installed tag; sources, versions
and licences (Apache-2.0, MIT) are in `public/wasm/README.md`. Update them together with the
`playcanvas` dependency. They are served from the app's base URL, so they also work from the
backend's `STATIC_DIR` (which serves `.wasm` as `application/wasm` and `.mjs` as JavaScript).

Verified in Chromium (WebGL 2): the Stanford dragon as a Draco GLB and as a gltfpack meshopt
GLB (which also requires `KHR_mesh_quantization`) both load with 201,031 triangles; a `.ktx2` and
a `.basis` texture assigned as base-colour maps are transcoded to `ETC2_SRGB` and render.

Imported files are stored as blobs in IndexedDB (`blobs` store) and referenced by id from the
project. The Assets panel shows type, size, licence, favourites, rename / remove and the
browser storage estimate.

## Online asset browser

Every provider implements `AssetProvider` (`providers/types.ts`): `search(query, kind, cursor)`
and `download(item, { resolution })`, plus `credit`, `homepage` and an `access` mode.

| Provider | Kinds | Access | Licence handling |
| --- | --- | --- | --- |
| **Poly Haven** | HDRIs, textures, models | Direct public API (`api.polyhaven.com`, CORS-enabled); 1k / 2k / 4k | CC0. The panel shows **"Powered by Poly Haven"** with a link, as their API terms ask, and says Poly Haven does not endorse the app. |
| **ambientCG** | PBR materials | Through the backend (`/api/providers/ambientcg/*`): ambientCG's API sends no CORS headers | CC0 1.0, credit line shown. |
| **Sketchfab** | Downloadable models | Search is public, with filters (commercial use / CC0, animated / static, low ≤ 10k / high ≥ 100k faces). **Download uses the user's own Sketchfab account**: see *Connecting a Sketchfab account* below | Only models whose authors enabled downloads; each keeps its licence (CC BY, BY-SA, BY-ND, BY-NC, CC0, Free Standard …), author and source link; non-commercial licences are flagged. |
| Kenney, Smithsonian 3D (CC0), NASA 3D Resources, CGTrader free | Models | **Link only**: these sources offer no public download API we may use, so the app opens the official page and you import the downloaded file | Licence text shown per source. |

No scraping and no downloads without permission: providers use documented public endpoints
only. The app ships no API keys; a server-wide key (if any) stays on the backend.

### Connecting a Sketchfab account

Sketchfab serves downloads only to a signed-in Sketchfab user, through that user's **personal API
token**. Online → Sketchfab → **Sketchfab account → Connect**:

1. On sketchfab.com open *Settings → Password & API* and copy the **API token**.
2. Paste it into the field (it is masked; the eye button reveals it) and press *Connect*. The app
   asks Sketchfab `GET /v3/me` with it and shows *Connected as …*, or the error if Sketchfab
   rejects it.
3. *Import* on any result now downloads the model's GLB (or glTF ZIP, packed to GLB in the
   browser) into the project, with its licence and author.

Where the token is kept (`src/assets/providers/SketchfabAccount.ts`):

| Situation | Storage | Who sees the token |
| --- | --- | --- |
| Signed in to the companion backend, *Save in my cloud account* | `PUT /api/me/connections/sketchfab`: the backend checks it with Sketchfab and stores it **AES-256-GCM encrypted** with the account (key derived from `AUTH_SECRET`). Downloads go through `/api/providers/sketchfab/download/:uid`. | The backend only; it is never returned to any browser. |
| No backend (GitHub Pages / installed iPad app) or *This device only* | This browser's `localStorage` (`vcs.sketchfab.token`). Requests go straight from the browser to `api.sketchfab.com` (which allows cross-origin requests) and to Sketchfab's file storage. | This browser profile. Use *Disconnect* on shared devices. |

Order of use: cloud account connection → this device's token → the server's
`SKETCHFAB_API_TOKEN` (optional fallback). *Disconnect* removes the token from wherever it was
saved. Downloads count against the user's own Sketchfab account and its limits.

### What a download does

* **HDRI** → stored as an `hdri` asset and set as the scene's sky.
* **Texture set** (Poly Haven / ambientCG) → colour, normal (OpenGL), roughness, metalness, AO,
  displacement, opacity and emission maps stored as textures and applied as a material to
  the selected prop / model (or kept in the library when nothing is selected).
* **Model** → GLB stored and placed in front of the camera; Sketchfab glTF ZIPs are packed to
  GLB in the browser.

### Full resolution (nothing is reduced unless you choose it)

* **Sketchfab → Download**: *Full resolution — best archive* (default) downloads whichever archive
  Sketchfab reports with the largest textures (`archives.glb / gltf.textureMaxResolution`; the GLB
  on a tie or when unknown), or pick **GLB** / **glTF (ZIP)** yourself; each option shows its
  texture size and download size. The choice is remembered on the device. The archive is recorded
  on the asset (`archive:glb` / `archive:gltf`); importing the other archive later is a new
  download, the same one reuses the stored asset. The backend route takes `?format=glb|gltf`.
  Sketchfab's *source* upload (FBX, .blend …) is not offered: it isn't glTF.
* **Poly Haven / ambientCG**: resolution 1K, 2K, 4K, 8K or **Max (full)** — the highest the
  provider offers for that asset (e.g. 16K HDRIs on Poly Haven).
* **Local files**: imported byte for byte.
* **Import as environment → Texture size**: **Full resolution (keep original)** is the default on
  every device. The dialog reads each embedded texture's size from its header (PNG / JPEG / WebP,
  nothing decoded) and shows the largest one with an *estimate* of GPU memory (RGBA8 + mipmaps) at
  full resolution and at the chosen cap. On iPad / phones it suggests ≤ 2048 / ≤ 1024 px when the
  file has bigger textures, but does not apply it.
* **Reducing keeps the original**: a cap here or **Optimize Scene** replaces the stored file with
  the reduced copy and keeps the original under `orig:<assetId>` (same browser storage). Assets
  panel → **Restore full resolution** puts it back (objects using it reload) and **Discard
  original** frees the space. Files reduced before this existed have no kept original: import
  them again for full resolution. Removing an asset removes its kept original too.

### Licence records

Every asset carries `license { name, url, attributionRequired, commercialUse, author,
sourceUrl }` and its provider id. The inspector shows it for selected models; **Export → Project
ZIP** writes a `CREDITS.txt` listing every third-party asset with author, licence and source.
User imports are marked *"User-provided (check your own rights)"*.

## Materials (`MaterialEditor.tsx`, `ObjectViews.applyMaterialOverride`)

Any prop or imported model can get a material override: base colour, metalness, roughness,
clearcoat and coat roughness, emissive colour and power, opacity and alpha cutoff, IOR /
refraction (transmission, thickness), normal strength, height scale, and **texture maps**
(base colour, normal, roughness, metalness, AO, emissive, opacity, height) with shared tiling,
offset and rotation. Colour and emissive maps load as sRGB, the others as linear data;
roughness maps are inverted to the engine's gloss. Maps the override does not set keep the
model's own textures. 20 presets (paints, car paint, plastic, rubber, varnished wood, fabric, leather, concrete,
marble, brushed steel, chrome, aluminium, gold, copper, glass, frosted glass, emissive screen,
neon tube, chroma green) and
*Reset* are available.
