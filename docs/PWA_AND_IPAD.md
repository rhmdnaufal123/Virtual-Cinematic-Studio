# Installable app (iPad, iPhone, desktop)

Source: `public/manifest.webmanifest`, `public/icons/`, `pwa/` (service-worker template and Vite
plugin), `src/app/pwa.ts`, `src/project/FileSave.ts`, `src/ui/layout/SaveCard.tsx`,
`.github/workflows/pages.yml`.

## Install on iPad

1. Open the app's address in **Safari** (for example the GitHub Pages address below).
2. Tap **Share** → **Add to Home Screen** → **Add**. The first visit on iPad / iPhone shows this
   hint once.
3. Start it from the Home Screen icon: it runs full screen without Safari's bars, in landscape or
   portrait, and **works offline** once it has been opened online one time.

Chrome and Edge on desktop or Android offer *Install app* in the address bar for the same build.

## What makes it standalone

| Piece | Role |
| --- | --- |
| `manifest.webmanifest` | Name, icons (192 / 512 / maskable), `display: standalone`, relative `start_url` / `scope` so the app works at a domain root or under a sub-path. |
| `apple-*` meta tags + `apple-touch-icon.png` (180 px) | Home Screen title, icon and black status bar on iOS / iPadOS. |
| `sw.js` | Generated at build by `pwa/serviceWorkerPlugin.ts` from `pwa/sw-template.js`. Precaches every build file, `public/` (decoders, icons) and the page; cache name = hash of that content, so each release replaces the previous cache. The page is network-first (new releases are picked up when online, cached copy after 5 s or offline); other files are cache-first. Other origins (Poly Haven, ambientCG …) and the backend `/api` are never cached. |
| `navigator.storage.persist()` | Asks the browser not to evict IndexedDB (projects, imported assets). |
| Safe-area padding | Content stays clear of the home indicator and rounded corners (`viewport-fit=cover`). |
| `vite.config.ts` `base: './'` | Relative URLs: one build for any host path. |

The service worker registers only in production builds, in a secure context (HTTPS or
localhost), and not where the browser refuses it (sandboxed previews); the app works without it.

## Saving files on iPad

In the Home Screen app, a normal download link opens a full-screen file preview with no way back
to the app. `downloadBlob` (`src/project/FileSave.ts`) therefore uses the **share sheet** there
(Save to Files, AirDrop, Mail …):

* Export started by a tap that is still active (CSV, PNG, project file): the share sheet opens
  directly.
* Long exports (video, image sequence, PDF): the tap has expired when the file is ready, which
  iOS requires for the share sheet, so a **Save** card appears; one tap opens the sheet.
* In Safari tabs and on other platforms, files download normally.

## Storage notes

* On iPadOS the Home Screen app has its **own** storage, separate from Safari: projects saved in a
  Safari tab do not appear in the installed app. Move them with *File → Export project + assets
  (.zip)* and *File → Import files…*, or with cloud sync (needs the backend).
* Online asset sources work when the device is online. Poly Haven works directly; Sketchfab
  works directly once you connect your Sketchfab account (Online → Sketchfab → *Connect*, paste
  your API token; it is kept on the device). Cloud sync and ambientCG need the backend
  (`docs/BACKEND.md`), which GitHub Pages does not run.

## Hosting on GitHub Pages

`.github/workflows/pages.yml` tests, builds and publishes `dist/` on every push to `main` (and to
the development branch), or on demand (*Actions → Deploy to GitHub Pages → Run workflow*).
One-time repository setup: *Settings → Pages → Source: GitHub Actions*; to deploy from a branch
other than the default one, allow it under *Settings → Environments → github-pages → Deployment
branches*. The app is then at `https://<owner>.github.io/<repository>/`.

## Black screen on iPad (WebGPU)

Safari on iPadOS exposes WebGPU on recent versions, and some devices or versions render nothing
with it. The app probes WebGPU before using it, watches the first frames, and switches to WebGL 2
on its own when the device is lost, reports errors or shows only black frames; the failure is
remembered, so the next start uses WebGL 2 directly. Graphics → Renderer shows what is running and
why, and can try WebGPU again. If nothing can render, a diagnostics page replaces the viewport.

**Fixed: WebGPU always failed on Apple GPUs.** The global-illumination ambient chunk sampled the
sky (`textureSample`, which uses implicit derivatives) inside a branch on a private variable.
WGSL only allows that call in uniform control flow, so every lit shader failed to compile under
Safari / Apple GPUs (and current Chrome), and the app fell back to WebGL 2 every time. The sky is
now sampled unconditionally and only the GI blend is branched; `tests/gi.test.ts` guards the
order. A failure recorded by an older build is ignored (`WEBGPU_RENDERER_REV` in
`src/engine/RendererHealth.ts`), so devices that fell back try WebGPU again on their own. If
Graphics → Backend was set to *WebGL 2* by hand, set it back to *Auto* or *WebGPU*.

## iPad 11" workspace

* **Landscape (1194 × 834)**: library left, viewport centre, inspector right, timeline bottom,
  all docked; the viewport keeps 580 × 565 px with both panels open (876 px with the
  inspector closed). **Portrait (834 × 1194)**: library and inspector slide over the viewport
  one at a time; viewport 780 × 925 px. Rotation and Split View re-layout live, with no
  horizontal scrolling.
* Touch sizing (Auto on a touch screen): controls are ≥ 44 × 44 px; long press opens the
  context menu; the quick bar keeps undo / redo in thumb reach; drag library cards onto the
  viewport; pinch / two-finger pan / twist; on-screen joysticks. See [CONTROLS.md](CONTROLS.md).
* **Performance**: the recommended graphics preset on an iPad is *Tablet Balanced* (Tablet High
  with ≥ 6 GB, Tablet Performance on older models): capped pixel ratio, dynamic resolution,
  adaptive shadows and a 60 / 30 fps cap. See LIGHTING_AND_RENDERING.md → Quality presets.
* **Saving**: autosave every 30 s while there are changes, a version every 10 minutes, and a
  save as soon as the page is hidden (app switch, Home gesture, tab closed): iPadOS often never
  fires `beforeunload`. Opening another project saves the current one first; starting from a
  template asks before discarding unsaved changes; closing the tab on desktop asks too.

## Verified

Chromium with the iPad Pro 11 (landscape) profile, the production build served under a sub-path:
service worker active with 22 files precached, manifest and icons resolved, install hint shown
once; after going **offline** and reopening, the app starts from the cache with the saved
project; with the Home Screen mode and share sheet emulated, an export without an active tap
shows the Save card and a tap hands the file to the share sheet, and an export started by a tap
opens it directly. Not tested on a physical iPad.
