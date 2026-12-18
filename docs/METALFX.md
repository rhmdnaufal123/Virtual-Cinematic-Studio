# Upscaling and Apple MetalFX

Source: `src/engine/CineView.ts` (`upscaler`, `upscaleState`), `src/engine/Engine.ts`
(`upscaleStatus`), `src/ui/dialogs/UpscalingSection.tsx`, `src/platform/NativeBridge.ts`,
`native/ios/` (Swift host app, **not yet compiled or tested**).

## What runs where

| Mode | When | Viewport upscaler | MetalFX |
| --- | --- | --- | --- |
| **Browser Mode** | Safari, the installed PWA, any desktop browser | Native resolution, Spatial (bilinear + CAS) or Temporal (TAA upscale), all inside PlayCanvas | Never. Browsers cannot call MetalFX. Every MetalFX field in the status reads *unavailable* with that reason. |
| **Native iPad Mode** | The `native/ios` host app (WKWebView + Swift) | Same as Browser Mode | `MTLFXSpatialScaler` for final stills, only when the host reports `MTLFXSpatialScalerDescriptor.supportsDevice` = true |

The app never shows MetalFX as active because of a setting. The status block (Graphics →
Upscaling → Status) shows only runtime values: the mode detected from the presence of the
`vcsNative` message handler, the backend that was created, the GPU name from the WebGPU adapter /
WebGL renderer string (or `MTLDevice.name` in the host), the size of the frame's scene target
(input) and back buffer (output), and MetalFX support as answered by the host. *Last MetalFX run*
is set only from a reply of the host saying what it executed.

## Browser upscalers (implemented, tested in this repo)

* **Render scale**: Auto (adaptive) or fixed 100 / 90 / 80 / 75 / 70 / 67 / 50 %, or custom.
  Auto follows FPS and GPU time (timer queries where available); in the native host it also
  follows `ProcessInfo.thermalState` (serious / critical counts as a missed frame).
* **Off — native resolution**: renders at the output size whatever the render scale.
* **Spatial**: the scene renders into a smaller target; the compose pass stretches it bilinearly
  and applies contrast-adaptive sharpening (*Upscale sharpening*, default 35 %).
* **Temporal**: PlayCanvas TAA with `upscale` — jittered low-resolution frames accumulate into a
  full-resolution history. TAA history resets on cuts, FOV / resolution changes and jumps.
* **Quality mode**: Quality 75 %, Balanced 67 %, Performance 50 % (a fixed render scale each).
* Order: scene → TAA (upscale) → depth of field → bloom / grading / tone mapping → CAS. DOF runs
  once, after upscaling; nothing is upscaled twice.

Measured in the test container (Chromium, SwiftShader **CPU** rasteriser, WebGL 2, 611 × 616
viewport, interview set, camera view, 8 s per mode). These numbers say nothing about an iPad;
they only show that a lower render scale reduces the work:

| Mode | Input | FPS |
| --- | --- | --- |
| 100 % | 611×616 | 2.16 (2.19 repeated) |
| 75 % spatial | 458×462 | 2.87 |
| 50 % spatial | 305×308 | 4.04 |
| 75 % temporal | 458×462 | 2.60 |
| 50 % temporal | 305×308 | 3.44 |

## Why MetalFX cannot upscale the live viewport

WKWebView renders WebGPU / WebGL in WebKit's GPU process. The host app has no API to the
`MTLTexture`s behind a canvas, its depth buffer or motion vectors, so it cannot feed
`MTLFXSpatialScaler` or `MTLFXTemporalScaler` per frame. Reading pixels back to JavaScript and
posting them to Swift every frame would cost far more than MetalFX saves. So:

* **Phase 1 (scaffold in `native/ios`)**: final stills. The web app renders the still at the
  input size (render scale forced to 100 % for that capture, so the browser does not upscale
  first), sends the PNG to the host, the host runs `MTLFXSpatialScaler` (perceptual colour mode)
  and answers with the image plus `executed: "MTLFXSpatialScaler"`, sizes and GPU time
  (`MTLCommandBuffer.gpuEndTime − gpuStartTime`). Render dialog → *MetalFX Spatial upscale*
  appears only when the host reports support.
* **Phase 2 (design only)**: real-time MetalFX needs a native Metal renderer that owns colour,
  depth and motion textures (`MetalFXTemporalUpscaler` in `MetalFXUpscaler.swift` shows the
  calls: jitter offset, motion-vector scale, reset on cuts, reversed depth). The scene would be
  rendered natively from the same project data, which is a separate renderer, not a wrapper.

## Hardware

MetalFX ships with iOS / iPadOS 16+. A16 Bionic reports the `apple8` GPU family. Support is never
inferred from the model: the host asks `supportsDevice` on the actual `MTLDevice`. WebGPU inside
WKWebView depends on the iPadOS version; the web app probes it at start and falls back to WebGL 2.

## Building the host app

See `native/ios/README.md`. Needs macOS with Xcode 16+, XcodeGen, an Apple developer team and an
iPad. Set `VCSStartURL` to the https address of the deployed studio.

## Acceptance test on the iPad (not done yet)

1. Build and run on the A16 iPad. Graphics → Upscaling → Status must read *Native iPad Mode*, the
   GPU name, `apple8`, and *MetalFX Spatial: supported by GPU (host report)*.
2. Render dialog → Still → *MetalFX Spatial upscale: Render 50 %* → Render. Expect a toast
   `MTLFXSpatialScaler: W×H → 2W×2H · n ms GPU` and *Last MetalFX run* filled in.
3. Compare the file with a 100 % render and a 50 % Spatial (browser) render of the same frame.
4. Thermal: run a long session; *Thermal state* must follow Control Centre / heat, and Auto must
   step down at *serious*.
5. Open Safari → Develop → [iPad] → the web view; no errors in the console.

Until these pass on a device, MetalFX support is unverified.
