# Export, storyboard and project files

Source: `src/export/Exporters.ts`, `src/ui/dialogs/Dialogs.tsx` (Render dialog),
`src/ui/storyboard/Storyboard.tsx`, `src/project/ProjectIO.ts`, `src/project/Storage.ts`.

## How captures work

All exports render **from a scene camera, never from the editor UI**. `Engine.renderSequence`
switches the canvas to the exact output resolution, hides helpers, gizmos and overlays, sets
the playhead to each frame, lets the post stack settle (warm-up frames, extra frames when TAA
is on) and grabs the canvas right after the frame is rendered. Rendering is offline: a 4K
export is frame-accurate even on a slow GPU, it just takes longer. Output size follows the
camera's delivery aspect (e.g. 1920 × 1016 for 1.89:1 at 1080p width), with even dimensions.

## Render dialog (top bar → Render)

| Tab | Output |
| --- | --- |
| **Still image** | PNG (lossless) or JPEG at 720p / 1080p / 1440p / 4K width from any camera. **F12** saves a quick 1080p PNG from the active camera. |
| **Video** | MP4 or WebM, 24 / 25 / 30 / 60 fps, frame range or a shot's range, quality *High* / *Very high*, timeline audio on / off. |
| **PNG sequence** | Numbered PNGs in a ZIP, for editing or compositing elsewhere. |

Every tab also has:

* **Render quality** — *Final* (default) renders with the Ultra Cinematic settings (TAA, SSAO,
  4096 shadow maps, 16× anisotropic filtering, volumetric clouds) for the duration of the render
  and then restores the editor's graphics settings; *Preview* renders with the editor's
  current settings, which is faster. Together with the Graphics dialog presets these are the
  three modes of the brief: editor quality (Graphics dialog), preview and final render. Switching
  never changes the scene.
* **Motion blur** — off, or 4 / 8 / 16 samples per frame. Each output frame is the average of
  that many renders spread over the rendering camera's exposure time, centred on the frame:
  shutter angle ÷ camera fps (180° at 24 fps = 1/48 s), or the shutter speed when the camera is
  set by speed. Everything that moves blurs — keyframed objects, characters, camera moves,
  baked physics. Render time grows with the sample count.

### Video path

1. **WebCodecs** (preferred) through *mediabunny*: the dialog lists the encodable codecs for the
   chosen size (MP4: AVC / HEVC / AV1; WebM: VP9 / AV1 / VP8). Every frame is encoded with an
   exact timestamp. Timeline audio is mixed offline (`OfflineAudioContext`) and encoded as
   AAC / Opus in the same file. Camera cuts are honoured.
2. **MediaRecorder fallback** when WebCodecs cannot encode at that size: the sequence is played
   in real time into a `captureStream` recording. The dialog says so, because real-time capture
   can drop frames on slow machines.

Verified in headless Chromium: 48 frames at 1280 × 678 / 24 fps produce a valid H.264 MP4 of
exactly 2.0 s.

## Storyboard and shot list

*Capture shot* (camera button in the timeline / storyboard, **Ctrl+Shift+S**) stores:

* a frame grab from the active camera,
* a **camera snapshot** (body, lens, every setting, transform),
* a **blocking snapshot** (transform of every object),
* shot number, type (EWS … ECU, OTS, POV, insert …), movement, duration, in / out frames,
  description, lighting notes and general notes. In / out default to the camera-cut segment
  under the playhead (the whole timeline when there are no cut markers) and can be edited.

In the storyboard: reorder, edit, recapture, delete, **compare** two shots side by side, and
**continuity**: list every object that moved since the shot was captured, and *Restore
blocking* to put the set back.

Exports:

* **PDF**: A4 landscape, three frames per row with shot number, type, lens / camera line and
  description (jsPDF).
* **PNG**: a contact sheet of up to four columns.
* **CSV shot list**: Shot, Scene, Title, Type, Movement, Duration, FPS, Start / End frame,
  Camera, Body, Lens, Focal, Aperture, ISO, Shutter, WB, Aspect, Focus, Lighting, Description,
  Notes. Quotes, commas and line breaks are escaped.

## Projects

* **Local**: IndexedDB database `virtual-cinematic-studio` with stores `projects`, `versions`
  (history), `blobs` (asset files) and `meta`. **Autosave** every 30 s when something changed,
  a named *Autosave* version every 10 minutes, and a save on page close. **Ctrl+S** saves and
  renders a project thumbnail; background autosaves reuse the last thumbnail so the viewport
  is never interrupted. File → Projects lists local projects and the version history (restore
  any version).
* **Export / import**: *Project JSON* (document only) or *Project ZIP* (document + every local
  asset blob + `CREDITS.txt`). Importing a project that already exists creates a copy with a
  new id. Files are validated (`format: 'vcs-project'`, `formatVersion`) before opening.
* **Cloud sync** (optional backend): sign in, upload a project with its assets, list, open and
  delete cloud projects. See [BACKEND.md](BACKEND.md).
