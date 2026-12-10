import { useEditor, getScene } from '@/app/store';
import { blobUrl } from '@/project/Storage';
import { engineRef } from '@/app/engineRef';
import type { AssetMeta, AudioClip } from '@/project/types';
import { buildAmbience } from './AmbientSounds';

/**
 * Plays the environment ambience and the timeline's audio clips in sync with playback.
 * Positional clips use a PannerNode following the object, with the listener on the camera
 * being rendered. Audio needs a user gesture before the AudioContext may start.
 */
class AudioManagerImpl {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private ambienceGain!: GainNode;
  private ambienceId: string | null = null;
  private stopAmbience: (() => void) | null = null;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private peaks = new Map<string, Float32Array>();
  private playing: Array<{ src: AudioBufferSourceNode; clip: AudioClip; panner: PannerNode | null }> = [];
  private timer = 0;
  muted = false;
  private started = false;

  init() {
    if (this.started) return;
    this.started = true;
    const unlock = () => {
      this.ensure();
      void this.ctx?.resume();
    };
    window.addEventListener('pointerdown', unlock, { capture: true });
    window.addEventListener('keydown', unlock, { capture: true });
    let prevPlaying = false;
    let prevFrame = 0;
    useEditor.subscribe((s) => {
      const scene = getScene();
      this.syncAmbience(scene.environment.ambientSound, scene.environment.ambientVolume);
      const playing = s.playback.playing;
      if (playing && !prevPlaying) this.startClips(s.playback.frame);
      else if (!playing && prevPlaying) this.stopClips();
      else if (playing && Math.abs(s.playback.frame - prevFrame) > 3 && s.playback.frame < prevFrame) {
        // loop wrap or jump backwards → reschedule
        this.stopClips();
        this.startClips(s.playback.frame);
      }
      prevPlaying = playing;
      prevFrame = s.playback.frame;
    });
  }

  private ensure() {
    if (this.ctx) return this.ctx;
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return null;
    this.ctx = new Ctx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    this.master.connect(this.ctx.destination);
    this.ambienceGain = this.ctx.createGain();
    this.ambienceGain.connect(this.master);
    const scene = getScene();
    this.syncAmbience(scene.environment.ambientSound, scene.environment.ambientVolume);
    return this.ctx;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  private syncAmbience(id: string | null, volume: number) {
    if (!this.ctx) return;
    this.ambienceGain.gain.setTargetAtTime(volume * 0.6, this.ctx.currentTime, 0.1);
    if (id === this.ambienceId) return;
    this.stopAmbience?.();
    this.stopAmbience = null;
    this.ambienceId = id;
    if (id) this.stopAmbience = buildAmbience(this.ctx, id, this.ambienceGain);
  }

  /** Decoded buffer for an audio asset (local blob or remote URL). */
  buffer(asset: AssetMeta): Promise<AudioBuffer | null> {
    let p = this.buffers.get(asset.id);
    if (!p) {
      p = (async () => {
        const ctx = this.ensure();
        if (!ctx) return null;
        const url = asset.storage === 'local' ? await blobUrl(asset.id) : asset.remoteUrl;
        if (!url) return null;
        const data = await (await fetch(url)).arrayBuffer();
        const buf = await ctx.decodeAudioData(data);
        this.peaks.set(asset.id, computePeaks(buf, 2000));
        return buf;
      })().catch(() => null);
      this.buffers.set(asset.id, p);
    }
    return p;
  }

  /** Waveform peaks (0..1, 2000 buckets) once the asset is decoded. */
  waveform(assetId: string): Float32Array | null {
    return this.peaks.get(assetId) ?? null;
  }

  private async startClips(frame: number) {
    const ctx = this.ensure();
    if (!ctx) return;
    const scene = getScene();
    const fps = scene.timeline.fps;
    const assets = useEditor.getState().project.assets;
    const speed = useEditor.getState().playback.speed;
    for (const clip of scene.timeline.audio) {
      const asset = assets.find((a) => a.id === clip.assetId);
      if (!asset) continue;
      const buf = await this.buffer(asset);
      if (!buf || !useEditor.getState().playback.playing) continue;
      const nowFrame = useEditor.getState().playback.frame;
      const offset = (nowFrame - clip.startFrame) / fps;
      if (offset >= buf.duration) continue;
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = speed;
      const g = ctx.createGain();
      g.gain.value = clip.volume;
      let panner: PannerNode | null = null;
      if (clip.attachToId) {
        panner = ctx.createPanner();
        panner.panningModel = 'HRTF';
        panner.distanceModel = 'inverse';
        panner.refDistance = 1.5;
        src.connect(g).connect(panner).connect(this.master);
      } else src.connect(g).connect(this.master);
      const when = offset < 0 ? ctx.currentTime - offset / speed : ctx.currentTime;
      src.start(when, Math.max(0, offset));
      this.playing.push({ src, clip, panner });
    }
    void frame;
    if (!this.timer) this.timer = window.setInterval(() => this.updateSpatial(), 66);
  }

  private stopClips() {
    for (const p of this.playing) {
      try {
        p.src.stop();
      } catch {
        /* not started */
      }
    }
    this.playing = [];
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
  }

  private updateSpatial() {
    const e = engineRef.current;
    const ctx = this.ctx;
    if (!e || !ctx) return;
    const pose = e.listenerPose();
    if (!pose) return;
    const l = ctx.listener;
    const t = ctx.currentTime;
    if (l.positionX) {
      l.positionX.setTargetAtTime(pose.position[0], t, 0.05);
      l.positionY.setTargetAtTime(pose.position[1], t, 0.05);
      l.positionZ.setTargetAtTime(pose.position[2], t, 0.05);
      l.forwardX.setTargetAtTime(pose.forward[0], t, 0.05);
      l.forwardY.setTargetAtTime(pose.forward[1], t, 0.05);
      l.forwardZ.setTargetAtTime(pose.forward[2], t, 0.05);
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else {
      l.setPosition(...pose.position);
      l.setOrientation(...pose.forward, 0, 1, 0);
    }
    for (const p of this.playing) {
      if (!p.panner || !p.clip.attachToId) continue;
      const w = e.worldPosition(p.clip.attachToId);
      if (!w) continue;
      p.panner.positionX.setTargetAtTime(w.x, t, 0.05);
      p.panner.positionY.setTargetAtTime(w.y + 1.5, t, 0.05);
      p.panner.positionZ.setTargetAtTime(w.z, t, 0.05);
    }
  }
}

function computePeaks(buf: AudioBuffer, buckets: number): Float32Array {
  const d = buf.getChannelData(0);
  const out = new Float32Array(buckets);
  const step = Math.max(1, Math.floor(d.length / buckets));
  for (let b = 0; b < buckets; b++) {
    let m = 0;
    for (let i = b * step, end = Math.min(d.length, (b + 1) * step); i < end; i += 8) m = Math.max(m, Math.abs(d[i]));
    out[b] = m;
  }
  return out;
}

export const AudioManager = new AudioManagerImpl();
