# VCSNative — iPad host app (scaffold, NOT compiled, NOT tested)

A small SwiftUI app that shows the web studio in a `WKWebView` and adds native services through a
`WKScriptMessageHandlerWithReply` named `vcsNative`:

| Message | Answer |
| --- | --- |
| `capabilities` | GPU name, Apple GPU families, `MTLFXSpatialScalerDescriptor.supportsDevice`, `MTLFXTemporalScalerDescriptor.supportsDevice`, thermal state, Low Power Mode |
| `upscaleImage` | Runs `MTLFXSpatialScaler` on a PNG from the web app and returns the image, what ran, sizes and GPU time |

Thermal / power changes are pushed to the page with `window.__vcsNativeEvent(...)`.

**Status**: written in a Linux container without Xcode, without a Swift compiler and without an
iPad. It has never been built or run. Expect compile fixes. MetalFX is not claimed to work until
the acceptance test in `docs/METALFX.md` passes on an A16 iPad.

## Build

1. macOS with Xcode 16 or later, and [XcodeGen](https://github.com/yonaskolb/XcodeGen)
   (`brew install xcodegen`).
2. Deploy the web studio over https (GitHub Pages, see `docs/PWA_AND_IPAD.md`) and put its address
   in `project.yml` → `VCSStartURL`. https keeps the page a secure context (WebGPU, IndexedDB).
3. `cd native/ios && xcodegen generate && open VCSNative.xcodeproj`
4. Set your signing team and bundle id, connect the iPad, Run.

## Files

| File | Role |
| --- | --- |
| `VCSNative/VCSNativeApp.swift` | App entry, `WebViewController` (WKWebView, bridge registration, start URL) |
| `VCSNative/NativeBridge.swift` | `vcsNative` message handler, capabilities, thermal events |
| `VCSNative/MetalFXUpscaler.swift` | `MTLFXSpatialScaler` for stills (Phase 1); `MetalFXTemporalUpscaler` design for a future native renderer (Phase 2, unused) |
| `project.yml` | XcodeGen project: iPad only, iPadOS 18+, Metal / MetalKit / MetalFX / WebKit |

The web side is `src/platform/NativeBridge.ts`.
