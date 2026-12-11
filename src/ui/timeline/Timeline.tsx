import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { useEditor, useScene } from '@/app/store';
import { createId } from '@/project/defaults';
import { INTERPOLATION_LABELS, evaluateTrack, frameToTimecode } from '@/animation/Interpolation';
import { AudioManager } from '@/audio/AudioManager';
import { keySelection } from '@/app/actions';
import { simulatePhysics } from '@/engine/Physics';
import type { Interpolation, Keyframe, Track, TrackProperty } from '@/project/types';
import { Icon } from '../components/Icon';
import { IconButton, Select, cx } from '../components/ui';
import { Menu } from '../components/Menu';

const PROP_LABEL: Record<TrackProperty, string> = { transform: 'Transform', focalLength: 'Focal length', focusDistance: 'Focus', aperture: 'Aperture', lightOutput: 'Intensity', lightKelvin: 'Kelvin', opacity: 'Opacity', sunTime: 'Time of day', gait: 'Gait (walk)' };
const CHANNELS: Record<TrackProperty, string[]> = { transform: ['X', 'Y', 'Z', 'Rx', 'Ry', 'Rz', 'Sx', 'Sy', 'Sz'], focalLength: ['mm'], focusDistance: ['m'], aperture: ['T'], lightOutput: ['cd'], lightKelvin: ['K'], opacity: ['α'], sunTime: ['h'], gait: ['m/s', 'm'] };
const CH_COLORS = ['#ef6b6b', '#6bd17a', '#6b9cef', '#f0b35a', '#c58af5', '#5ad2d8', '#aaa', '#888', '#666'];
const LABEL_W = 180;
const S = () => useEditor.getState();

interface KeyRef {
  trackId: string;
  frame: number;
}

export function Timeline({ compact }: { compact?: boolean }) {
  const scene = useScene();
  const tl = scene.timeline;
  const playing = useEditor((s) => s.playback.playing);
  const frame = useEditor((s) => s.playback.frame);
  const speed = useEditor((s) => s.playback.speed);
  const selection = useEditor((s) => s.selection);
  const [zoom, setZoom] = useState(1);
  const [scroll, setScroll] = useState(0);
  const [selKeys, setSelKeys] = useState<KeyRef[]>([]);
  const [curveTrack, setCurveTrack] = useState<string | null>(null);
  const [onlySelected, setOnlySelected] = useState(false);
  const lanes = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  useEffect(() => {
    const el = lanes.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const labelW = compact ? 110 : LABEL_W;
  const laneW = Math.max(100, width - labelW);
  const pxPerFrame = (laneW / Math.max(1, tl.durationFrames)) * zoom;
  const fx = (f: number) => f * pxPerFrame - scroll;
  const frameAt = (clientX: number) => {
    const r = lanes.current!.getBoundingClientRect();
    return Math.max(0, Math.min(tl.durationFrames, Math.round((clientX - r.left - labelW + scroll) / pxPerFrame)));
  };

  const tracks = useMemo(() => {
    const ts = tl.tracks.filter((t) => !onlySelected || selection.includes(t.targetId));
    const order = new Map(scene.order.map((id, i) => [id, i]));
    return [...ts].sort((a, b) => (order.get(a.targetId) ?? -1) - (order.get(b.targetId) ?? -1));
  }, [tl.tracks, onlySelected, selection, scene.order]);

  const allKeyFrames = useMemo(() => Array.from(new Set(tl.tracks.flatMap((t) => t.keys.map((k) => k.frame)))).sort((a, b) => a - b), [tl.tracks]);
  const jump = (dir: 1 | -1) => {
    const f = Math.round(frame);
    const k = dir > 0 ? allKeyFrames.find((x) => x > f) : [...allKeyFrames].reverse().find((x) => x < f);
    if (k !== undefined) S().setFrame(k);
  };

  // keyboard: delete keys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === 'Delete' || e.key === 'Backspace') && selKeys.length && !(e.target as HTMLElement).closest('input,textarea')) {
        e.stopPropagation();
        S().mutateScene((s) => {
          for (const k of selKeys) {
            const t = s.timeline.tracks.find((x) => x.id === k.trackId);
            if (t) t.keys = t.keys.filter((x) => x.frame !== k.frame);
          }
          s.timeline.tracks = s.timeline.tracks.filter((t) => t.keys.length);
        });
        setSelKeys([]);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [selKeys]);

  const scrub = (e: RPE) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    S().setPlaying(false);
    S().setFrame(frameAt(e.clientX));
    const move = (ev: PointerEvent) => S().setFrame(frameAt(ev.clientX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const dragKey = (e: RPE, track: Track, key: Keyframe) => {
    e.stopPropagation();
    const ref = { trackId: track.id, frame: key.frame };
    const isSel = selKeys.some((k) => k.trackId === ref.trackId && k.frame === ref.frame);
    const group = e.shiftKey ? (isSel ? selKeys.filter((k) => !(k.trackId === ref.trackId && k.frame === ref.frame)) : [...selKeys, ref]) : isSel ? selKeys : [ref];
    setSelKeys(group);
    if (e.shiftKey) return;
    const startX = e.clientX;
    let delta = 0;
    const move = (ev: PointerEvent) => {
      delta = Math.round((ev.clientX - startX) / pxPerFrame);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!delta) {
        S().setFrame(key.frame);
        // a camera key opens Keyframe Edit: the camera shows that key and can be adjusted
        const o = S().scene().objects[track.targetId];
        if (o?.kind === 'camera') {
          if (S().scene().activeCameraId !== o.id) S().setActiveCamera(o.id);
          if (S().camControl.mode !== 'keyframe') S().setCamControl({ mode: 'keyframe' });
        }
        return;
      }
      S().mutateScene((s) => {
        for (const g of group) {
          const t = s.timeline.tracks.find((x) => x.id === g.trackId);
          const k = t?.keys.find((x) => x.frame === g.frame);
          if (!t || !k) continue;
          const nf = Math.max(0, g.frame + delta);
          t.keys = t.keys.filter((x) => x === k || x.frame !== nf);
          k.frame = nf;
          t.keys.sort((a, b) => a.frame - b.frame);
        }
      });
      setSelKeys(group.map((g) => ({ ...g, frame: Math.max(0, g.frame + delta) })));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const setInterp = (interp: Interpolation) => {
    S().mutateScene((s) => {
      for (const g of selKeys) {
        const k = s.timeline.tracks.find((x) => x.id === g.trackId)?.keys.find((x) => x.frame === g.frame);
        if (k) {
          k.interp = interp;
          if (interp === 'bezier' && !k.ease) k.ease = [0.42, 0, 0.58, 1];
        }
      }
    });
  };

  const addMarker = (cameraCut: boolean) => {
    const f = Math.round(frame);
    const cam = scene.activeCameraId;
    const camName = cam ? scene.objects[cam]?.name : null;
    S().mutateScene((s) => {
      s.timeline.markers = s.timeline.markers.filter((m) => !(m.frame === f && !!m.cameraId === cameraCut));
      s.timeline.markers.push({ id: createId('mk'), frame: f, label: cameraCut ? `Cut → ${camName ?? 'camera'}` : `Marker ${s.timeline.markers.length + 1}`, color: cameraCut ? '#4cc9f0' : '#f5a524', cameraId: cameraCut ? cam : null });
      s.timeline.markers.sort((a, b) => a.frame - b.frame);
    });
  };

  const dragMarker = (e: RPE, id: string, f0: number) => {
    e.stopPropagation();
    const startX = e.clientX;
    let nf = f0;
    const move = (ev: PointerEvent) => {
      nf = Math.max(0, Math.min(tl.durationFrames, f0 + Math.round((ev.clientX - startX) / pxPerFrame)));
      (e.target as HTMLElement).style.transform = `translateX(${(nf - f0) * pxPerFrame}px)`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      (e.target as HTMLElement).style.transform = '';
      if (nf === f0) S().setFrame(f0);
      else S().mutateScene((s) => void (s.timeline.markers.find((m) => m.id === id)!.frame = nf));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const dragAudio = (e: RPE, id: string, f0: number) => {
    e.stopPropagation();
    const startX = e.clientX;
    let nf = f0;
    const el = e.currentTarget as HTMLElement;
    const move = (ev: PointerEvent) => {
      nf = Math.max(-tl.durationFrames, f0 + Math.round((ev.clientX - startX) / pxPerFrame));
      el.style.transform = `translateX(${(nf - f0) * pxPerFrame}px)`;
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.style.transform = '';
      if (nf !== f0) S().mutateScene((s) => void (s.timeline.audio.find((a) => a.id === id)!.startFrame = nf));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const ticks = useMemo(() => {
    const fps = tl.fps;
    const minPx = 60;
    const steps = [1, 2, 5, 10, Math.round(fps / 2), Math.round(fps), Math.round(fps * 2), Math.round(fps * 5), Math.round(fps * 10), Math.round(fps * 30), Math.round(fps * 60)];
    const step = steps.find((s) => s * pxPerFrame >= minPx) ?? steps[steps.length - 1];
    const out: number[] = [];
    const start = Math.max(0, Math.floor(scroll / pxPerFrame / step) * step);
    for (let f = start; f <= tl.durationFrames && fx(f) <= laneW; f += step) out.push(f);
    return { out, step };
  }, [pxPerFrame, scroll, tl.durationFrames, tl.fps, laneW]); // eslint-disable-line react-hooks/exhaustive-deps

  const assets = useEditor((s) => s.project.assets);
  const curve = curveTrack ? tl.tracks.find((t) => t.id === curveTrack) : null;
  const playX = fx(frame);
  const selectedKey = selKeys.length === 1 ? tl.tracks.find((t) => t.id === selKeys[0].trackId)?.keys.find((k) => k.frame === selKeys[0].frame) : null;

  return (
    <div className="flex h-full flex-col bg-ink-900 text-[11px]" onWheel={(e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom((z) => Math.max(1, Math.min(60, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))));
      } else if (zoom > 1 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) setScroll((s) => Math.max(0, Math.min(laneW * zoom - laneW, s + e.deltaX)));
    }}>
      {/* transport */}
      <div className="flex shrink-0 flex-wrap items-center gap-0.5 border-b border-ink-700 px-1.5 py-1">
        <IconButton icon="prev" title="Go to start (Home)" onClick={() => S().setFrame(0)} />
        <IconButton icon="stepb" title="Previous key (,)" onClick={() => jump(-1)} />
        <IconButton icon="minus" title="Previous frame (←)" onClick={() => S().setFrame(Math.round(frame) - 1)} />
        <button type="button" onClick={() => S().setPlaying(!playing)} title="Play / pause (Space)" className="ib grid h-8 w-10 place-items-center rounded-md bg-accent text-ink-950 hover:bg-accent-600">
          <Icon name={playing ? 'pause' : 'play'} size={16} />
        </button>
        <IconButton icon="plus" title="Next frame (→)" onClick={() => S().setFrame(Math.round(frame) + 1)} />
        <IconButton icon="stepf" title="Next key (.)" onClick={() => jump(1)} />
        <IconButton icon="next" title="Go to end (End)" onClick={() => S().setFrame(tl.durationFrames)} />
        <IconButton icon="loop" title="Loop playback" active={tl.loop} onClick={() => S().mutateScene((s) => void (s.timeline.loop = !s.timeline.loop))} />
        <div className="mx-1 rounded bg-ink-950 px-2 py-1 font-mono text-[12px] tabular-nums text-accent" title="Timecode (HH:MM:SS:FF)">
          {frameToTimecode(frame, tl.fps)}
        </div>
        <div className="font-mono text-ink-400 tabular-nums">
          {Math.round(frame)} / {tl.durationFrames} @ {tl.fps}
        </div>
        <Select className="ml-1 w-16" value={speed} onChange={(v) => S().setPlaybackSpeed(Number(v))} options={[0.25, 0.5, 1, 1.5, 2].map((x) => ({ value: x, label: `${x}×` }))} />
        <div className="mx-1 h-5 w-px bg-ink-700" />
        <IconButton icon="key" title="Key selected transforms (K)" disabled={!selection.length} onClick={keySelection} />
        <IconButton icon="marker" title="Add marker (M)" onClick={() => addMarker(false)} />
        <IconButton icon="cut" title="Add camera cut to the active camera at playhead" onClick={() => addMarker(true)} />
        <IconButton icon="camera" title="Use camera cuts during playback" active={tl.useCameraCuts} onClick={() => S().mutateScene((s) => void (s.timeline.useCameraCuts = !s.timeline.useCameraCuts))} />
        {selKeys.length > 0 && (
          <>
            <div className="mx-1 h-5 w-px bg-ink-700" />
            <span className="text-ink-400">{selKeys.length} key(s)</span>
            <Select className="w-28" value={selectedKey?.interp ?? 'smooth'} onChange={(v) => setInterp(v as Interpolation)} options={(Object.keys(INTERPOLATION_LABELS) as Interpolation[]).map((i) => ({ value: i, label: INTERPOLATION_LABELS[i] }))} />
          </>
        )}
        <div className="ml-auto flex items-center gap-1">
          {!compact && (
            <button type="button" onClick={() => setOnlySelected(!onlySelected)} className={cx('rounded px-1.5 py-1', onlySelected ? 'bg-accent/20 text-accent' : 'text-ink-300 hover:bg-ink-700')} title="Show only tracks of selected objects">
              Selected only
            </button>
          )}
          <Menu
            align="right"
            title="Timeline options"
            trigger={<Icon name="settings" size={14} />}
            items={[
              { label: 'Simulate physics → bake keys', onClick: () => void simulatePhysics() },
              { label: 'Clear all keys', onClick: () => confirm('Delete every keyframe in this scene?') && S().mutateScene((s) => void (s.timeline.tracks = [])) },
              { label: 'Clear markers', onClick: () => S().mutateScene((s) => void (s.timeline.markers = [])) },
              { label: 'Mute audio', checked: AudioManager.muted, onClick: () => AudioManager.setMuted(!AudioManager.muted) }
            ]}
          />
          <input type="range" min={1} max={40} step={0.1} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="w-20 accent-[#f5a524]" title="Zoom (Ctrl + wheel)" aria-label="Timeline zoom" />
        </div>
      </div>

      {/* lanes */}
      <div ref={lanes} className="relative min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        {/* ruler + markers */}
        <div className="sticky top-0 z-20 flex h-9 border-b border-ink-700 bg-ink-850">
          <div className="flex shrink-0 items-center px-2 text-ink-400" style={{ width: labelW }}>
            {tracks.length} tracks
          </div>
          <div className="relative flex-1 cursor-ew-resize touch-none overflow-hidden" onPointerDown={scrub}>
            {ticks.out.map((f) => (
              <div key={f} className="absolute bottom-0 h-3 border-l border-ink-500 pl-1 text-[9px] text-ink-400" style={{ left: fx(f) }}>
                <span className="absolute -top-3.5 left-1 whitespace-nowrap">{ticks.step >= tl.fps ? `${Math.round(f / tl.fps)}s` : f}</span>
              </div>
            ))}
            {tl.markers.map((m) => (
              <div
                key={m.id}
                title={`${m.label} (frame ${m.frame}) — drag to move, double-click to rename, right-click to delete`}
                onPointerDown={(e) => dragMarker(e, m.id, m.frame)}
                onDoubleClick={() => {
                  const l = prompt('Marker label', m.label);
                  if (l !== null) S().mutateScene((s) => void (s.timeline.markers.find((x) => x.id === m.id)!.label = l));
                }}
                onContextMenu={(e) => {
                  e.preventDefault();
                  S().mutateScene((s) => void (s.timeline.markers = s.timeline.markers.filter((x) => x.id !== m.id)));
                }}
                className="absolute top-0 z-10 flex h-4 -translate-x-1/2 cursor-grab items-center whitespace-nowrap rounded-sm px-1 text-[9px] font-semibold text-ink-950"
                style={{ left: fx(m.frame), background: m.color }}
              >
                {m.cameraId ? '✂ ' : ''}
                {m.label}
              </div>
            ))}
          </div>
        </div>

        {/* audio rows */}
        {tl.audio.map((a) => {
          const asset = assets.find((x) => x.id === a.assetId);
          return (
            <div key={a.id} className="flex h-9 border-b border-ink-800">
              <div className="flex shrink-0 items-center gap-1 truncate px-2" style={{ width: labelW }}>
                <Icon name="audio" size={12} className="shrink-0 text-cyan" />
                <span className="truncate">{asset?.name ?? 'missing audio'}</span>
                <input type="range" min={0} max={1} step={0.01} value={a.volume} title="Volume" aria-label="Clip volume" className="w-10 accent-[#4cc9f0]" onChange={(e) => S().mutateScene((s) => void (s.timeline.audio.find((x) => x.id === a.id)!.volume = Number(e.target.value)), { key: `vol-${a.id}` })} />
                <button type="button" title="Remove clip" className="text-ink-500 hover:text-red-300" onClick={() => S().mutateScene((s) => void (s.timeline.audio = s.timeline.audio.filter((x) => x.id !== a.id)))}>
                  <Icon name="x" size={11} />
                </button>
              </div>
              <div className="relative flex-1 overflow-hidden">
                <AudioBar startX={fx(a.startFrame)} pxPerFrame={pxPerFrame} fps={tl.fps} assetId={a.assetId} onPointerDown={(e) => dragAudio(e, a.id, a.startFrame)} />
              </div>
            </div>
          );
        })}

        {/* key tracks */}
        {tracks.map((t) => {
          const target = t.targetId === '__environment__' ? 'Environment' : scene.objects[t.targetId]?.name ?? '?';
          const sel = selection.includes(t.targetId);
          return (
            <div key={t.id} className={cx('flex h-7 border-b border-ink-800', sel && 'bg-accent/5')}>
              <div className="flex shrink-0 items-center gap-1 px-2" style={{ width: labelW }}>
                <button type="button" className={cx('min-w-0 flex-1 truncate text-left', sel ? 'text-accent' : 'text-ink-200')} onClick={() => t.targetId !== '__environment__' && S().select([t.targetId])} title={`${target} · ${PROP_LABEL[t.property]}`}>
                  {target} <span className="text-ink-400">· {PROP_LABEL[t.property]}</span>
                </button>
                <button type="button" title="Curve view" className={cx(curveTrack === t.id ? 'text-accent' : 'text-ink-500 hover:text-ink-200')} onClick={() => setCurveTrack(curveTrack === t.id ? null : t.id)}>
                  <Icon name="timeline" size={11} />
                </button>
                <button type="button" title={t.muted ? 'Unmute track' : 'Mute track'} className={t.muted ? 'text-red-300' : 'text-ink-500 hover:text-ink-200'} onClick={() => S().mutateScene((s) => void (s.timeline.tracks.find((x) => x.id === t.id)!.muted = !t.muted))}>
                  <Icon name={t.muted ? 'eyeoff' : 'eye'} size={11} />
                </button>
                <button type="button" title="Delete track" className="text-ink-500 hover:text-red-300" onClick={() => S().removeTrack(t.id)}>
                  <Icon name="trash" size={11} />
                </button>
              </div>
              <div className={cx('relative flex-1 overflow-hidden', t.muted && 'opacity-40')} onPointerDown={(e) => e.target === e.currentTarget && (setSelKeys([]), scrub(e))}>
                {t.keys.length > 1 && <div className="absolute top-1/2 h-px bg-ink-600" style={{ left: fx(t.keys[0].frame), width: (t.keys[t.keys.length - 1].frame - t.keys[0].frame) * pxPerFrame }} />}
                {t.keys.map((k) => {
                  const isSel = selKeys.some((x) => x.trackId === t.id && x.frame === k.frame);
                  return (
                    <button
                      key={k.frame}
                      type="button"
                      title={`Frame ${k.frame} · ${k.interp} · ${k.value.map((v) => v.toFixed(2)).join(', ')}`}
                      onPointerDown={(e) => dragKey(e, t, k)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        S().removeKey(t.id, k.frame);
                      }}
                      className={cx('absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rotate-45 border', isSel ? 'border-white bg-accent' : k.interp === 'step' ? 'border-ink-300 bg-ink-500' : k.interp === 'linear' ? 'border-cyan bg-cyan/70' : 'border-accent bg-accent/60')}
                      style={{ left: fx(k.frame) }}
                    />
                  );
                })}
              </div>
            </div>
          );
        })}
        {!tracks.length && !tl.audio.length && (
          <div className="p-4 text-center text-ink-400">
            No animation yet. Select an object, move it, and press <kbd className="rounded bg-ink-700 px-1">K</kbd> (or the key buttons in the inspector) to set keyframes — or generate a camera move in the Animation panel.
          </div>
        )}

        {curve && <CurveView track={curve} fx={fx} width={laneW} labelW={labelW} pxPerFrame={pxPerFrame} durationFrames={tl.durationFrames} />}

        {/* playhead */}
        {playX >= 0 && playX <= laneW && <div className="pointer-events-none absolute bottom-0 top-0 z-30 w-px bg-accent" style={{ left: labelW + playX }} />}
      </div>
    </div>
  );
}

function AudioBar({ startX, pxPerFrame, fps, assetId, onPointerDown }: { startX: number; pxPerFrame: number; fps: number; assetId: string; onPointerDown: (e: RPE) => void }) {
  const asset = useEditor((s) => s.project.assets.find((a) => a.id === assetId));
  const [buf, setBuf] = useState<AudioBuffer | null>(null);
  useEffect(() => {
    if (asset) void AudioManager.buffer(asset).then(setBuf);
  }, [asset]);
  const peaks = buf ? AudioManager.waveform(assetId) : null;
  const w = buf ? buf.duration * fps * pxPerFrame : 120;
  const path = useMemo(() => {
    if (!peaks) return '';
    const n = Math.min(peaks.length, Math.max(10, Math.round(w / 2)));
    let d = 'M0,14';
    for (let i = 0; i < n; i++) {
      const v = peaks[Math.floor((i / n) * peaks.length)];
      d += ` L${((i / n) * w).toFixed(1)},${(14 - v * 13).toFixed(1)}`;
    }
    for (let i = n - 1; i >= 0; i--) {
      const v = peaks[Math.floor((i / n) * peaks.length)];
      d += ` L${((i / n) * w).toFixed(1)},${(14 + v * 13).toFixed(1)}`;
    }
    return d + ' Z';
  }, [peaks, w]);
  return (
    <div onPointerDown={onPointerDown} className="absolute top-1 h-7 cursor-grab overflow-hidden rounded border border-cyan/50 bg-cyan/10" style={{ left: startX, width: w }} title="Drag to sync">
      {peaks ? (
        <svg width={w} height={28} className="text-cyan">
          <path d={path} fill="currentColor" opacity={0.6} />
        </svg>
      ) : (
        <span className="px-1 text-[9px] text-ink-400">{buf === null ? 'decoding…' : ''}</span>
      )}
    </div>
  );
}

function CurveView({ track, fx, width, labelW, pxPerFrame, durationFrames }: { track: Track; fx: (f: number) => number; width: number; labelW: number; pxPerFrame: number; durationFrames: number }) {
  const H = 140;
  const channels = CHANNELS[track.property];
  const samples = useMemo(() => {
    const step = Math.max(1, Math.round(2 / pxPerFrame));
    const out: Array<{ f: number; v: number[] }> = [];
    for (let f = 0; f <= durationFrames; f += step) {
      const v = evaluateTrack(track, f);
      if (v) out.push({ f, v });
    }
    return out;
  }, [track, pxPerFrame, durationFrames]);
  const visible = track.property === 'transform' ? [0, 1, 2, 3, 4, 5] : [0];
  let min = Infinity;
  let max = -Infinity;
  for (const s of samples) for (const c of visible) (min = Math.min(min, s.v[c])), (max = Math.max(max, s.v[c]));
  if (!Number.isFinite(min)) return null;
  if (max - min < 1e-6) (max += 1), (min -= 1);
  const y = (v: number) => H - 8 - ((v - min) / (max - min)) * (H - 16);
  return (
    <div className="flex border-b border-ink-700 bg-ink-950" style={{ height: H }}>
      <div className="shrink-0 space-y-0.5 p-2" style={{ width: labelW }}>
        <div className="font-semibold text-ink-200">Curves</div>
        {visible.map((c) => (
          <div key={c} className="flex items-center gap-1 text-[10px]">
            <span className="h-2 w-2 rounded-full" style={{ background: CH_COLORS[c] }} /> {channels[c]}
          </div>
        ))}
        <div className="text-[9px] text-ink-500">
          {min.toFixed(2)} … {max.toFixed(2)}
        </div>
      </div>
      <svg width={width} height={H} className="flex-1">
        {visible.map((c) => (
          <polyline key={c} fill="none" stroke={CH_COLORS[c]} strokeWidth={1.5} points={samples.map((s) => `${fx(s.f)},${y(s.v[c])}`).join(' ')} />
        ))}
        {track.keys.map((k) => visible.map((c) => <circle key={`${k.frame}-${c}`} cx={fx(k.frame)} cy={y(k.value[c])} r={3} fill={CH_COLORS[c]} />))}
      </svg>
    </div>
  );
}
