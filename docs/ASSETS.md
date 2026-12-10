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
| **Sketchfab** | Downloadable models | Search is public; **download needs an API token**, kept on the backend (`SKETCHFAB_API_TOKEN`) | Only models whose authors enabled downloads; each keeps its Creative Commons licence (CC BY, BY-SA, BY-ND, BY-NC …), author and source link; non-commercial licences are flagged. |
| Kenney, Smithsonian 3D (CC0), NASA 3D Resources, CGTrader free | Models | **Link only**: these sources offer no public download API we may use, so the app opens the official page and you import the downloaded file | Licence text shown per source. |

No scraping and no downloads without permission: providers use documented public endpoints
only. API keys and tokens never reach the browser.

### What a download does

* **HDRI** → stored as an `hdri` asset and set as the scene's sky.
* **Texture set** (Poly Haven / ambientCG) → colour, normal (OpenGL), roughness, metalness, AO,
  displacement, opacity and emission maps stored as textures and applied as a material to
  the selected prop / model (or kept in the library when nothing is selected).
* **Model** → GLB stored and placed in front of the camera; Sketchfab glTF ZIPs are packed to
  GLB in the browser.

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
