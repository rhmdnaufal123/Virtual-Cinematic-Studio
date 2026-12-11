import { AudioBufferSource, BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_HIGH, QUALITY_VERY_HIGH, WebMOutputFormat, canEncodeVideo, getFirstEncodableAudioCodec, type VideoCodec } from 'mediabunny';
import { jsPDF } from 'jspdf';
import { useEditor, getScene } from '@/app/store';
import { engine } from '@/app/engineRef';
import { parseAspect, formatDistance } from '@/camera/Optics';
import { getCamera } from '@/camera/CameraDatabase';
import { getLens } from '@/camera/LensDatabase';
import { downloadBlob, safeFileName } from '@/project/ProjectIO';
import { AudioManager } from '@/audio/AudioManager';
import type { SceneDoc, Shot } from '@/project/types';
import { metalFxSpatialAvailable, nativeUpscaleImage } from '@/platform/NativeBridge';

export const RESOLUTION_PRESETS = [
  { id: '720p', label: '720p HD', width: 1280 },
  { id: '1080p', label: '1080p Full HD', width: 1920 },
  { id: '1440p', label: '1440p QHD', width: 2560 },
  { id: '2160p', label: '4K UHD', width: 3840 }
] as const;

/** Output size for a width at the active camera's delivery aspect (even dimensions). */
export function sizeForCamera(width: number, cameraId?: string | null): { width: number; height: number; aspect: number } {
  const scene = getScene();
  const id = cameraId ?? scene.activeCameraId;
  const cam = id ? scene.objects[id] : null;
  const aspect = cam?.kind === 'camera' ? parseAspect(cam.data.settings.aspectRatio) : 16 / 9;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
  return { width: even(width), height: even(width / aspect), aspect };
}

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function requireCamera() {
  const e = engine();
  const scene = getScene();
  if (!e) throw new Error('Renderer not ready');
  if (!scene.activeCameraId) throw new Error('Add a camera first — renders come from a scene camera, not the editor view.');
  return e;
}

export async function renderStill(opts: { width: number; height: number; format: 'png' | 'jpeg'; quality?: number; cameraId?: string | null; metalFxScale?: number } & RenderLook) {
  const e = requireCamera();
  const type = opts.format === 'png' ? 'image/png' : 'image/jpeg';
  let blob: Blob;
  const s = opts.metalFxScale ?? 1;
  if (s < 1 && metalFxSpatialAvailable()) {
    // native iPad host only: render the still at the input size, then MTLFXSpatialScaler in the
    // host upscales it once to the output size. Lossless PNG goes over the bridge.
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);
    const input = await e.screenshot(even(opts.width * s), even(opts.height * s), 'image/png', 1, opts.cameraId, { motionBlur: opts.motionBlur, quality: opts.renderQuality, nativeResolution: true });
    const r = await nativeUpscaleImage(input, opts.width, opts.height, type, opts.quality ?? 0.92);
    blob = r.blob;
    useEditor.getState().toast(`${r.executed}: ${r.inputWidth}×${r.inputHeight} → ${r.outputWidth}×${r.outputHeight}${r.gpuMs != null ? ` · ${r.gpuMs.toFixed(1)} ms GPU` : ''}`, 'success');
  } else {
    blob = await e.screenshot(opts.width, opts.height, type, opts.quality ?? 0.92, opts.cameraId, { motionBlur: opts.motionBlur, quality: opts.renderQuality });
  }
  downloadBlob(blob, `${safeFileName(useEditor.getState().project.name)}-${stamp()}.${opts.format === 'png' ? 'png' : 'jpg'}`);
  return blob;
}

export async function quickScreenshot() {
  try {
    const { width, height } = sizeForCamera(1920);
    await renderStill({ width, height, format: 'png' });
    useEditor.getState().toast('Screenshot saved', 'success');
  } catch (e) {
    useEditor.getState().toast((e as Error).message, 'error');
  }
}

/** Offline mix of timeline audio clips for [startFrame, endFrame). Positional clips are mixed in mono-centre. */
export async function mixTimelineAudio(scene: SceneDoc, startFrame: number, endFrame: number, sampleRate = 48000): Promise<AudioBuffer | null> {
  const clips = scene.timeline.audio;
  if (!clips.length) return null;
  const fps = scene.timeline.fps;
  const dur = (endFrame - startFrame) / fps;
  if (dur <= 0) return null;
  const ctx = new OfflineAudioContext(2, Math.ceil(dur * sampleRate), sampleRate);
  const assets = useEditor.getState().project.assets;
  let any = false;
  for (const c of clips) {
    const a = assets.find((x) => x.id === c.assetId);
    if (!a) continue;
    const buf = await AudioManager.buffer(a);
    if (!buf) continue;
    const offset = (startFrame - c.startFrame) / fps; // seconds into the clip at export start
    if (offset >= buf.duration) continue;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = c.volume;
    src.connect(g).connect(ctx.destination);
    src.start(Math.max(0, -offset), Math.max(0, offset));
    any = true;
  }
  if (!any) return null;
  return ctx.startRendering();
}

export interface VideoRenderOptions {
  width: number;
  height: number;
  fps: number;
  startFrame: number;
  endFrame: number;
  cameraId?: string | null;
  container: 'mp4' | 'webm';
  includeAudio: boolean;
  quality: 'high' | 'very-high';
  onProgress?: (p: number, label: string) => void;
  signal?: AbortSignal;
  motionBlur?: number;
  renderQuality?: 'preview' | 'final';
}

/** Render look shared by every export: motion-blur samples (1 = off) and preview / final quality. */
export interface RenderLook {
  motionBlur?: number;
  renderQuality?: 'preview' | 'final';
}

/** Which encoders this browser has. */
export async function videoSupport(width: number, height: number) {
  const hasWebCodecs = typeof VideoEncoder !== 'undefined';
  const mp4: VideoCodec[] = [];
  const webm: VideoCodec[] = [];
  if (hasWebCodecs) {
    for (const c of ['avc', 'hevc', 'av1'] as VideoCodec[]) if (await canEncodeVideo(c, { width, height }).catch(() => false)) mp4.push(c);
    for (const c of ['vp9', 'av1', 'vp8'] as VideoCodec[]) if (await canEncodeVideo(c, { width, height }).catch(() => false)) webm.push(c);
  }
  const recorder = typeof MediaRecorder !== 'undefined' && typeof HTMLCanvasElement.prototype.captureStream === 'function';
  return { hasWebCodecs, mp4, webm, recorder };
}

/** Frame-accurate offline render through WebCodecs (mediabunny muxer). */
async function renderWebCodecs(o: VideoRenderOptions, codec: VideoCodec): Promise<Blob> {
  const e = requireCamera();
  const scene = getScene();
  const tlFps = scene.timeline.fps;
  const total = Math.max(1, Math.round(((o.endFrame - o.startFrame) / tlFps) * o.fps));
  const target = new BufferTarget();
  const output = new Output({ format: o.container === 'mp4' ? new Mp4OutputFormat({ fastStart: 'in-memory' }) : new WebMOutputFormat(), target });
  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = o.width;
  frameCanvas.height = o.height;
  const g = frameCanvas.getContext('2d')!;
  const video = new CanvasSource(frameCanvas, { codec, quality: o.quality === 'very-high' ? QUALITY_VERY_HIGH : QUALITY_HIGH, keyFrameInterval: 1 });
  output.addVideoTrack(video, { frameRate: o.fps });
  let audioBuf: AudioBuffer | null = null;
  let audioSrc: AudioBufferSource | null = null;
  if (o.includeAudio) {
    o.onProgress?.(0, 'Mixing audio…');
    audioBuf = await mixTimelineAudio(scene, o.startFrame, o.endFrame);
    if (audioBuf) {
      const ac = await getFirstEncodableAudioCodec(output.format.getSupportedAudioCodecs(), { numberOfChannels: 2, sampleRate: audioBuf.sampleRate });
      if (ac) {
        audioSrc = new AudioBufferSource({ codec: ac, quality: QUALITY_HIGH });
        output.addAudioTrack(audioSrc);
      }
    }
  }
  await output.start();
  const frames = Array.from({ length: total }, (_, i) => o.startFrame + (i / o.fps) * tlFps);
  try {
    await e.renderSequence({
      width: o.width,
      height: o.height,
      frames,
      cameraId: o.cameraId,
      signal: o.signal,
      motionBlur: o.motionBlur,
      quality: o.renderQuality,
      onFrame: async (canvas, i) => {
        g.drawImage(canvas, 0, 0, o.width, o.height);
        await video.add(i / o.fps, 1 / o.fps);
        o.onProgress?.((i + 1) / total, `Frame ${i + 1} / ${total}`);
      }
    });
    if (o.signal?.aborted) {
      await output.cancel();
      throw new DOMException('Render cancelled', 'AbortError');
    }
    if (audioSrc && audioBuf) await audioSrc.add(audioBuf);
    o.onProgress?.(1, 'Finalizing…');
    await output.finalize();
  } catch (err) {
    if (output.state !== 'canceled' && output.state !== 'finalized') await output.cancel().catch(() => undefined);
    throw err;
  }
  return new Blob([target.buffer!], { type: o.container === 'mp4' ? 'video/mp4' : 'video/webm' });
}

/**
 * Fallback for browsers without WebCodecs: MediaRecorder on a 2D canvas. Recording is real-time,
 * so each frame is held on screen for exactly 1/fps seconds of wall-clock time.
 */
async function renderMediaRecorder(o: VideoRenderOptions): Promise<Blob> {
  const e = requireCamera();
  const tlFps = getScene().timeline.fps;
  const total = Math.max(1, Math.round(((o.endFrame - o.startFrame) / tlFps) * o.fps));
  const frameCanvas = document.createElement('canvas');
  frameCanvas.width = o.width;
  frameCanvas.height = o.height;
  const g = frameCanvas.getContext('2d')!;
  const stream = frameCanvas.captureStream(0);
  const track = stream.getVideoTracks()[0] as MediaStreamTrack & { requestFrame?: () => void };
  const mime = ['video/mp4;codecs=avc1', 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
  const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: Math.round(o.width * o.height * o.fps * 0.15) });
  const chunks: Blob[] = [];
  rec.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
  const done = new Promise<void>((r) => (rec.onstop = () => r()));
  rec.start();
  const frames = Array.from({ length: total }, (_, i) => o.startFrame + (i / o.fps) * tlFps);
  const t0 = performance.now();
  await e.renderSequence({
    width: o.width,
    height: o.height,
    frames,
    cameraId: o.cameraId,
    signal: o.signal,
    motionBlur: o.motionBlur,
    quality: o.renderQuality,
    onFrame: async (canvas, i) => {
      const due = t0 + (i * 1000) / o.fps;
      const wait = due - performance.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      g.drawImage(canvas, 0, 0, o.width, o.height);
      track.requestFrame?.();
      o.onProgress?.((i + 1) / total, `Frame ${i + 1} / ${total} (real-time capture)`);
    }
  });
  await new Promise((r) => setTimeout(r, 1000 / o.fps));
  rec.stop();
  await done;
  if (o.signal?.aborted) throw new DOMException('Render cancelled', 'AbortError');
  return new Blob(chunks, { type: (mime || 'video/webm').split(';')[0] });
}

export async function renderVideo(o: VideoRenderOptions): Promise<{ blob: Blob; method: string }> {
  const sup = await videoSupport(o.width, o.height);
  const codecs = o.container === 'mp4' ? sup.mp4 : sup.webm;
  let blob: Blob;
  let method: string;
  if (codecs.length) {
    blob = await renderWebCodecs(o, codecs[0]);
    method = `WebCodecs ${codecs[0].toUpperCase()} → ${o.container.toUpperCase()}`;
  } else {
    const other = o.container === 'mp4' ? sup.webm : sup.mp4;
    if (other.length) {
      const alt = { ...o, container: o.container === 'mp4' ? ('webm' as const) : ('mp4' as const) };
      blob = await renderWebCodecs(alt, other[0]);
      method = `WebCodecs ${other[0].toUpperCase()} → ${alt.container.toUpperCase()} (${o.container.toUpperCase()} encoder unavailable)`;
      o = alt;
    } else if (sup.recorder) {
      blob = await renderMediaRecorder(o);
      method = `MediaRecorder (${blob.type}, real-time, no audio)`;
    } else throw new Error('This browser supports neither WebCodecs nor MediaRecorder video encoding.');
  }
  const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
  downloadBlob(blob, `${safeFileName(useEditor.getState().project.name)}-${stamp()}.${ext}`);
  return { blob, method };
}

/** Image sequence as a ZIP of PNG frames (lossless, for compositing). */
export async function renderImageSequence(o: Omit<VideoRenderOptions, 'container' | 'includeAudio' | 'quality'>): Promise<void> {
  const { zipSync } = await import('fflate');
  const e = requireCamera();
  const tlFps = getScene().timeline.fps;
  const total = Math.max(1, Math.round(((o.endFrame - o.startFrame) / tlFps) * o.fps));
  const files: Record<string, Uint8Array> = {};
  const frames = Array.from({ length: total }, (_, i) => o.startFrame + (i / o.fps) * tlFps);
  const c = document.createElement('canvas');
  c.width = o.width;
  c.height = o.height;
  const g = c.getContext('2d')!;
  await e.renderSequence({
    width: o.width,
    height: o.height,
    frames,
    cameraId: o.cameraId,
    signal: o.signal,
    motionBlur: o.motionBlur,
    quality: o.renderQuality,
    onFrame: async (canvas, i) => {
      g.drawImage(canvas, 0, 0);
      const b = await new Promise<Blob>((r) => c.toBlob((x) => r(x!), 'image/png'));
      files[`frame_${String(i).padStart(5, '0')}.png`] = new Uint8Array(await b.arrayBuffer());
      o.onProgress?.((i + 1) / total, `Frame ${i + 1} / ${total}`);
    }
  });
  if (o.signal?.aborted) throw new DOMException('Render cancelled', 'AbortError');
  const zip = zipSync(files, { level: 0 });
  downloadBlob(new Blob([zip as BlobPart], { type: 'application/zip' }), `${safeFileName(useEditor.getState().project.name)}-frames-${stamp()}.zip`);
}

// ─────────────────────────── storyboard ───────────────────────────
export function shotCameraLine(s: Shot): string {
  if (!s.camera) return '';
  const b = getCamera(s.camera.data.bodyId);
  const l = getLens(s.camera.data.lensId);
  const st = s.camera.data.settings;
  return `${b.manufacturer} ${b.model} · ${l.productName} @ ${st.focalLengthMm}mm · T${st.aperture} · ISO ${st.iso} · ${st.shutterAngle}° · ${st.whiteBalanceK}K · ${st.fps}fps · ${st.aspectRatio} · focus ${formatDistance(st.focusDistanceM)}`;
}

const CSV_COLS = ['Shot', 'Scene', 'Title', 'Type', 'Movement', 'Duration (s)', 'FPS', 'Start frame', 'End frame', 'Camera', 'Body', 'Lens', 'Focal (mm)', 'Aperture', 'ISO', 'Shutter (°)', 'WB (K)', 'Aspect', 'Focus (m)', 'Lighting', 'Description', 'Notes'];

export function storyboardCsv(shots: Shot[]): string {
  const esc = (v: unknown) => {
    const s = String(v ?? '');
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const rows = shots.map((s) => {
    const c = s.camera?.data;
    return [s.number, s.sceneName, s.title, s.shotType, s.movement, s.durationSec, s.fps, s.startFrame, s.endFrame, s.cameraObjectId ?? '', c ? `${getCamera(c.bodyId).manufacturer} ${getCamera(c.bodyId).model}` : '', c ? getLens(c.lensId).productName : '', c?.settings.focalLengthMm ?? '', c?.settings.aperture ?? '', c?.settings.iso ?? '', c?.settings.shutterAngle ?? '', c?.settings.whiteBalanceK ?? '', c?.settings.aspectRatio ?? '', c?.settings.focusDistanceM ?? '', s.lighting, s.description, s.notes];
  });
  return [CSV_COLS, ...rows].map((r) => r.map(esc).join(',')).join('\n');
}

export function exportStoryboardCsv(shots: Shot[]) {
  downloadBlob(new Blob([storyboardCsv(shots)], { type: 'text/csv' }), `${safeFileName(useEditor.getState().project.name)}-shotlist.csv`);
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((r) => {
    const img = new Image();
    img.onload = () => r(img);
    img.onerror = () => r(null);
    img.src = src;
  });
}

/** A4 landscape PDF, 6 panels per page (3×2) with shot metadata. */
export async function exportStoryboardPdf(shots: Shot[]) {
  const projectName = useEditor.getState().project.name;
  const pdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const W = 297;
  const M = 10;
  const cols = 3;
  const cellW = (W - M * 2 - (cols - 1) * 6) / cols;
  const imgH = cellW / (16 / 9);
  const cellH = imgH + 34;
  const perPage = 6;
  for (let i = 0; i < shots.length; i++) {
    if (i && i % perPage === 0) pdf.addPage();
    if (i % perPage === 0) {
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(12);
      pdf.text(`${projectName} — Storyboard`, M, 9);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.text(`Page ${Math.floor(i / perPage) + 1} / ${Math.ceil(shots.length / perPage)} · ${new Date().toLocaleDateString()}`, W - M, 9, { align: 'right' });
    }
    const s = shots[i];
    const k = i % perPage;
    const x = M + (k % cols) * (cellW + 6);
    const y = 14 + Math.floor(k / cols) * (cellH + 4);
    pdf.setDrawColor(60);
    pdf.rect(x, y, cellW, imgH);
    if (s.thumbnail) {
      const img = await loadImage(s.thumbnail);
      if (img) {
        const ar = img.width / img.height;
        let w = cellW;
        let h = cellW / ar;
        if (h > imgH) {
          h = imgH;
          w = imgH * ar;
        }
        pdf.addImage(img, 'JPEG', x + (cellW - w) / 2, y + (imgH - h) / 2, w, h);
      }
    }
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9);
    pdf.text(`${s.number}  ${s.shotType}  ${s.title}`.slice(0, 60), x, y + imgH + 5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7);
    const lines = [shotCameraLine(s), `Move: ${s.movement || '—'} · ${s.durationSec}s · frames ${s.startFrame}–${s.endFrame}`, s.lighting ? `Light: ${s.lighting}` : '', s.description, s.notes ? `Notes: ${s.notes}` : ''].filter(Boolean).join('\n');
    pdf.text(pdf.splitTextToSize(lines, cellW).slice(0, 6), x, y + imgH + 9);
  }
  if (!shots.length) pdf.text('No shots captured.', M, 20);
  pdf.save(`${safeFileName(projectName)}-storyboard.pdf`);
}

/** Contact sheet PNG (grid of panels with captions). */
export async function exportStoryboardPng(shots: Shot[]) {
  const cols = Math.min(4, Math.max(1, shots.length));
  const cw = 480;
  const ch = 270;
  const cap = 64;
  const rows = Math.ceil(shots.length / cols) || 1;
  const c = document.createElement('canvas');
  c.width = cols * (cw + 16) + 16;
  c.height = rows * (ch + cap + 16) + 56;
  const g = c.getContext('2d')!;
  g.fillStyle = '#111317';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#f5a524';
  g.font = 'bold 22px system-ui, sans-serif';
  g.fillText(`${useEditor.getState().project.name} — Storyboard`, 16, 34);
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i];
    const x = 16 + (i % cols) * (cw + 16);
    const y = 52 + Math.floor(i / cols) * (ch + cap + 16);
    g.fillStyle = '#000';
    g.fillRect(x, y, cw, ch);
    if (s.thumbnail) {
      const img = await loadImage(s.thumbnail);
      if (img) {
        const ar = img.width / img.height;
        let w = cw;
        let h = cw / ar;
        if (h > ch) {
          h = ch;
          w = ch * ar;
        }
        g.drawImage(img, x + (cw - w) / 2, y + (ch - h) / 2, w, h);
      }
    }
    g.fillStyle = '#e8e8ea';
    g.font = 'bold 15px system-ui, sans-serif';
    g.fillText(`${s.number} · ${s.shotType} · ${s.title}`.slice(0, 52), x, y + ch + 20);
    g.fillStyle = '#9aa0a8';
    g.font = '12px system-ui, sans-serif';
    g.fillText(shotCameraLine(s).slice(0, 78), x, y + ch + 38);
    g.fillText(`${s.movement || '—'} · ${s.durationSec}s`.slice(0, 78), x, y + ch + 54);
  }
  const blob = await new Promise<Blob>((r) => c.toBlob((b) => r(b!), 'image/png'));
  downloadBlob(blob, `${safeFileName(useEditor.getState().project.name)}-storyboard.png`);
}
