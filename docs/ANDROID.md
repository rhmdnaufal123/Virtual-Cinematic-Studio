# Android app (APK)

The Android app is the same web build packed into an APK with [Capacitor](https://capacitorjs.com)
(`android/`, `capacitor.config.ts`). The page runs inside the phone's **Android System WebView**
(Chromium), offline, from the files inside the APK. Nothing is rebuilt natively: the renderer is the
same PlayCanvas WebGL 2 / WebGPU path as in Chrome, so features and limits are the browser's.

Built and checked for the Infinix GT 30 Pro request, but nothing in it is specific to one phone:
Android 8.0 (API 26) or newer with OpenGL ES 3.0 (WebGL 2) — every current phone.

## Install

1. Copy `VirtualCinematicStudio-….apk` to the phone (download it, or send it to yourself).
2. Open it from *Files* / *Downloads*. Android asks to allow installs from that app
   (*Install unknown apps*) the first time: allow it, then *Install*.
3. On XOS (Infinix) the first launch may show a "scanned by …" security notice for apps not from
   Play Store: that is the normal sideload check.

Updating: install the newer APK over the old one. Android only accepts it if it is signed with the
**same key**; a different key means uninstalling first, and uninstalling deletes the app's data
(projects and imported assets live in the WebView's storage). Export projects (*File → Export
project*) before uninstalling.

## What differs from the browser

| Browser | Android app |
|---|---|
| Files download through the browser | A WebView has no downloads. Renders, storyboards and project files are written to **Documents/Virtual Cinematic Studio** (visible in *Files*); a card shows the path with a **Share** button (Android share sheet: Drive, Gmail, WhatsApp, Nearby Share …). Large files are written in 3 MB chunks. |
| File pickers filter by extension | Android has no MIME type for `.glb`, `.fbx`, `.splat` …; Capacitor would hide those files, so the picker opens unfiltered and the importer checks the file type. |
| Offline through the service worker | The files are inside the APK; no service worker is registered. |
| Back = browser history | **Back** closes the open dialog, bottom sheet, save card or focus view, in that order; with nothing open it sends the app to the background (it does not quit or lose the project). A running render's dialog is not closed by Back — use its *Cancel*. |
| A crashed tab shows "Aw, Snap!" | If the page's renderer dies (out of memory on a heavy scene), Android would close the whole app; the app reloads the page instead and reopens the last project from its last save (every 30 s and whenever the app is hidden). After 3 crashes within a minute it stops and asks (*Retry* / *Close*). |
| Browser chrome | Status and navigation bars are hidden (swipe from the edge to show them); the screen stays on while the app is open so a long render or playback is not cut by the screen timeout. |

Everything else is the web app: projects and assets in IndexedDB, Sketchfab / Poly Haven through
their public APIs, the account token stored on the device.

## Renderer: WebGL 2 by default

On Android (the app and Chrome alike) *Auto* uses **WebGL 2**. On the Infinix GT 30 Pro (Dimensity
8350, Mali GPU) the camera view flickered: single frames where the blue channel was replaced by the
red one (skin turned purple, eye whites grey-green) and every other pixel row was darker. The
pattern — whole frames alternating good / bad, not a shader-shaped error — points at the WebGPU
canvas presentation of the WebView on that GPU, which is much newer than its GLES path. The fix
was made from the user's screen recording; it has **not been re-tested on that phone yet**. If the
flicker remains under WebGL 2, report it with *Graphics → Renderer diagnostics*.

WebGPU can still be chosen in *Graphics → Renderer → WebGPU*; the start-up probe falls back to
WebGL 2 if it does not work (see `docs/LIGHTING_AND_RENDERING.md`).

## Screen cut-outs and the Animation dock

The app draws edge to edge, so in landscape the front-camera hole is on the left or right edge.
The tool column and the navigation rail add the display's safe-area inset to their own width
(before, the inset ate into the 92 px tool column and clipped its second column). The Animation
tab opens as a dock **under** the viewport, in landscape and portrait: the viewport (and the
camera view in it) shrinks to the room above instead of being covered, the dock's height is
dragged on its handle and remembered, and the joysticks shrink in that short viewport.

## Build

Needs Node 24+ (Capacitor CLI), JDK 21 and the Android SDK (platform 37; Gradle downloads the rest).

```sh
npm ci
npm run android:sync          # web build + copy into android/
cd android && ./gradlew assembleRelease   # or assembleDebug
```

Release signing reads `android/keystore.properties` (git-ignored):

```
storeFile=/path/to/release.jks
storePassword=…
keyAlias=vcs
keyPassword=…
```

or the environment variables `VCS_KEYSTORE_FILE`, `VCS_KEYSTORE_PASSWORD`, `VCS_KEY_ALIAS`,
`VCS_KEY_PASSWORD`. `VCS_VERSION_CODE` / `VCS_VERSION_NAME` set the version (default 1 / 1.0).

### CI

`.github/workflows/android.yml` builds on every push to the main and development branches and
uploads the APK as a run artifact (*Actions → Android APK → run → Artifacts*). With the repository
secrets `VCS_KEYSTORE_BASE64` (the .jks, base64), `VCS_KEYSTORE_PASSWORD`, `VCS_KEY_ALIAS` and
`VCS_KEY_PASSWORD` it signs with the release key; without them it builds a debug-signed APK (warning
in the run), which cannot update a release-signed install.

## Not done / limits

- Not tested on an Infinix GT 30 Pro or any physical Android device. Checked: the APK's signature
  and manifest (`apksigner`, `aapt2`), and install + launch on an Android 15 x86_64 emulator. That
  emulator had no CPU acceleration (software CPU and GPU): the app installed, Capacitor started
  with its plugins and began loading the page, but the system itself was too slow to run the 3D
  view (Android's own apps were not responding), so the app's behaviour inside the WebView —
  rendering, saving to Documents, the back button — is verified only in desktop Chromium, not on
  Android. Frame rate on the phone is not measured.
- No Play Store bundle (`.aab`) or store listing.
- Performance follows the web app's adaptive performance manager; there is no Android-specific GPU
  tuning, and the phone's 144 Hz mode is whatever the WebView's `requestAnimationFrame` delivers.
