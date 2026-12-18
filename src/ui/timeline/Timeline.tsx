import { useEffect, useMemo, useRef, useState, type PointerEvent as RPE } from 'react';
import { useEditor, useScene } from '@/app/store';
import { createId } from '@/project/defaults';
import { INTERPOLATION_LABELS, cameraAtFrame, evaluateTrack, frameToTimecode } from '@/animation/Interpolation';
import { addCut, contentEndFrame, cutRange, cutSegments, moveCut, pastEnd, removeCut, setCutCamera, setDurationFrames, type CutSegment } from '@/animation/cuts';
import { AudioManager } from '@/audio/AudioManager';
import { keySelection } from '@/app/actions';
import { simulatePhysics } from '@/engine/Physics';
import type { Interpolation, Keyframe, ObjectOfKind, SceneDoc, Track, TrackProperty } from '@/project/types';
import { Icon } from '../components/Icon';
import { IconButton, NumberField, Select, Vec3Field, cx } from '../components/ui';
import { Menu } from '../components/Menu';
import { ObjectPicker } from '../components/ObjectPicker';
import { EaseCurveEditor, FocusTrackCurve } from '../camera/FocusCurveEditor';
import { cssZoom, localFrame } from '../components/zoom';
import { FOCUS_MODE_LABELS } from '@/camera/Autofocus';

const PROP_LABEL: Record<TrackProperty, string> = { transform: 'Transform', focalLength: 'Focal length', focusDistance: 'Focus', aperture: 'Aperture', lightOutput: 'Intensity', lightKelvin: 'Kelvin', opacity: 'Opacity', sunTime: 'Time of day', gait: 'Gait (walk)' };
const CHANNELS: Record<TrackProperty, string[]> = { transform: ['X', 'Y', 'Z', 'Rx', 'Ry', 'Rz', 'Sx', 'Sy', 'Sz'], focalLength: ['mm'], focusDistance: ['m'], aperture: ['T'], lightOutput: ['cd'], lightKelvin: ['K'], opacity: ['α'], sunTime: ['h'], gait: ['m/s', 'm'] };
const CH_COLORS = ['#ef6b6b', '#6bd17a', '#6b9cef', '#f0b35a', '#c58af5', '#5ad2d8', '#aaa', '#888', '#666'];
const LABEL_W = 180;
const S = () => useEditor.getState();

interface KeyRef {
  trackId: string;
  frame: number;
}

/** `strip`: one scrolling row of transport controls (short docks such as the phone landscape dock). */
export function Timeline({ compact, strip }: { compact?: boolean; strip?: boolean }) {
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
  // touch: tap adds / removes keys from the selection (Shift on a keyboard)
  const [multi, setMulti] = useState(false);
  const [keyMenu, setKeyMenu] = useState<{ x: number; y: number; z?: number; trackId: string; frame: number } | null>(null);
  const [segMenu, setSegMenu] = useState<{ x: number; y: number; z?: number; seg: CutSegment } | null>(null);
  const [endDrag, setEndDrag] = useState<number | null>(null);
  const touchPts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ d0: number; z0: number; f: number } | null>(null);
  const swipe = useRef<number | null>(null);
  const lastPointer = useRef('mouse');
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
  // pointer x → frame, in the lanes' own px (the timeline sits in a zoomed box under Customize UI
  // → scale; clientX is in viewport px): measured once per gesture
  const frameAtX = (lf: ReturnType<typeof localFrame>, clientX: number) => Math.max(0, Math.min(tl.durationFrames, Math.round((lf.x(clientX) - labelW + scroll) / pxPerFrame)));
  /** viewport px of a pointer move → frames (CSS zoom of the timeline divided out) */
  const zoomOf = () => cssZoom(lanes.current);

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
    const lf = localFrame(lanes.current!);
    S().setFrame(frameAtX(lf, e.clientX));
    const move = (ev: PointerEvent) => S().setFrame(frameAtX(lf, ev.clientX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const dragKey = (e: RPE, track: Track, key: Keyframe) => {
    e.stopPropagation();
    lastPointer.current = e.pointerType;
    const ref = { trackId: track.id, frame: key.frame };
    const isSel = selKeys.some((k) => k.trackId === ref.trackId && k.frame === ref.frame);
    const additive = e.shiftKey || multi;
    const group = additive ? (isSel ? selKeys.filter((k) => !(k.trackId === ref.trackId && k.frame === ref.frame)) : [...selKeys, ref]) : isSel ? selKeys : [ref];
    setSelKeys(group);
    if (additive) return;
    const startX = e.clientX;
    const startY = e.clientY;
    const z = zoomOf();
    let delta = 0;
    let held = false;
    // long press (touch / pen) on a key = key menu
    const hold = e.pointerType !== 'mouse' ? window.setTimeout(() => {
      held = true;
      navigator.vibrate?.(10);
      setKeyMenu({ x: startX, y: startY, z, trackId: track.id, frame: key.frame });
    }, 500) : 0;
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) window.clearTimeout(hold);
      if (!held) delta = Math.round((ev.clientX - startX) / z / pxPerFrame);
    };
    const up = () => {
      window.clearTimeout(hold);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (held) return;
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

  const addMarker = () => {
    const f = Math.round(frame);
    S().mutateScene((s) => {
      s.timeline.markers = s.timeline.markers.filter((m) => !(m.frame === f && !m.cameraId));
      s.timeline.markers.push({ id: createId('mk'), frame: f, label: `Marker ${s.timeline.markers.length + 1}`, color: '#f5a524', cameraId: null });
      s.timeline.markers.sort((a, b) => a.frame - b.frame);
    });
  };

  // ── camera cuts (Cameras lane) ──
  const cams = scene.order.map((id) => scene.objects[id]).filter((o): o is ObjectOfKind<'camera'> => o?.kind === 'camera');
  const segments = cutSegments(tl, scene.activeCameraId);
  /** Cut to a camera at the playhead (the first cut also pins the camera shown before it). */
  const cutTo = (camId: string) => {
    const f = Math.min(tl.durationFrames - 1, Math.round(frame));
    const shown = cameraAtFrame(tl, f) ?? scene.activeCameraId;
    const onCut = tl.markers.some((m) => m.cameraId && m.frame === f);
    if (shown === camId && !onCut) return S().toast(`${scene.objects[camId]?.name ?? 'That camera'} is already the camera here — move the playhead to where the cut should be`, 'info', 2600);
    S().mutateScene((s) => void addCut(s, f, camId, shown));
    S().toast(`Cut to ${scene.objects[camId]?.name} at ${frameToTimecode(f, tl.fps)}`, 'success', 1600);
  };
  const cutItems = cams.map((c) => ({ label: `Cut to ${c.name} at playhead`, icon: 'camera', onClick: () => cutTo(c.id) }));

  const dragCut = (e: RPE, seg: CutSegment) => {
    e.stopPropagation();
    if (!seg.markerId) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const id = seg.markerId;
    const [lo, hi] = cutRange(tl, id);
    const startX = e.clientX;
    const z = zoomOf();
    let nf = seg.start;
    const move = (ev: PointerEvent) => {
      nf = Math.max(lo, Math.min(hi, seg.start + Math.round((ev.clientX - startX) / z / pxPerFrame)));
      el.style.transform = `translateX(${(nf - seg.start) * pxPerFrame}px)`;
      el.dataset.frame = String(nf);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.style.transform = '';
      if (nf !== seg.start) S().mutateScene((s) => moveCut(s, id, nf));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ── duration: drag the end of the timeline ──
  const dragEnd = (e: RPE) => {
    e.stopPropagation();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const d0 = tl.durationFrames;
    const ppf = pxPerFrame * zoomOf();
    const startX = e.clientX;
    let nd = d0;
    const move = (ev: PointerEvent) => {
      nd = Math.max(1, d0 + Math.round((ev.clientX - startX) / ppf));
      setEndDrag(nd);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setEndDrag(null);
      if (nd !== d0) changeDuration(nd);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  const dragMarker = (e: RPE, id: string, f0: number) => {
    e.stopPropagation();
    const startX = e.clientX;
    const z = zoomOf();
    let nf = f0;
    const move = (ev: PointerEvent) => {
      nf = Math.max(0, Math.min(tl.durationFrames, f0 + Math.round((ev.clientX - startX) / z / pxPerFrame)));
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
    const z = zoomOf();
    let nf = f0;
    const el = e.currentTarget as HTMLElement;
    const move = (ev: PointerEvent) => {
      nf = Math.max(-tl.durationFrames, f0 + Math.round((ev.clientX - startX) / z / pxPerFrame));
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

  return (
    <div className="flex h-full flex-col bg-ink-900 text-[11px]" onWheel={(e) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom((z) => Math.max(1, Math.min(60, z * (e.deltaY < 0 ? 1.15 : 1 / 1.15))));
      } else if (zoom > 1 && Math.abs(e.deltaX) > Math.abs(e.deltaY)) setScroll((s) => Math.max(0, Math.min(laneW * zoom - laneW, s + e.deltaX)));
    }}>
      {/* transport */}
      <div className={cx('flex shrink-0 items-center gap-0.5 border-b border-ink-700 px-1.5 py-1', strip ? 'overflow-x-auto [scrollbar-width:none] [&>*]:shrink-0' : 'flex-wrap')} data-testid="tl-transport">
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
        <DurationControl frame={frame} fixed={strip} />
        <Select className="ml-1 w-16" value={speed} onChange={(v) => S().setPlaybackSpeed(Number(v))} options={[0.25, 0.5, 1, 1.5, 2].map((x) => ({ value: x, label: `${x}×` }))} />
        <div className="mx-1 h-5 w-px bg-ink-700" />
        <IconButton icon="key" title="Key selected transforms (K)" disabled={!selection.length} onClick={keySelection} />
        <IconButton icon="marker" title="Add marker (M)" onClick={addMarker} />
        <Menu placement={strip ? 'fixed' : undefined} testid="tl-cut-menu" title="Camera cut at the playhead: from here on, play / render through the camera you choose" trigger={<Icon name="cut" size={15} />} items={cutItems.length ? [{ heading: 'Cut at the playhead' }, ...cutItems] : [{ label: 'Add a camera first', disabled: true }]} />
        <IconButton icon="camera" title="Use camera cuts during playback and rendering" active={tl.useCameraCuts} onClick={() => S().mutateScene((s) => void (s.timeline.useCameraCuts = !s.timeline.useCameraCuts))} />
        <button type="button" aria-pressed={multi} onClick={() => setMulti(!multi)} title="Multi-select keys: each tap adds or removes a key (Shift+click on a keyboard)" data-testid="tl-multi" className={cx('ib rounded px-1.5 py-1', multi ? 'bg-accent/20 text-accent' : 'text-ink-300 hover:bg-ink-700')}>
          Multi
        </button>
        <div className="ml-auto flex items-center gap-1">
          {!compact && (
            <button type="button" onClick={() => setOnlySelected(!onlySelected)} className={cx('rounded px-1.5 py-1', onlySelected ? 'bg-accent/20 text-accent' : 'text-ink-300 hover:bg-ink-700')} title="Show only tracks of selected objects">
              Selected only
            </button>
          )}
          <Menu
            align="right"
            placement={strip ? 'fixed' : undefined}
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

      {selKeys.length > 0 && <KeyPanel selKeys={selKeys} setSelKeys={setSelKeys} compact={!!compact} />}
      {keyMenu && <KeyMenu at={keyMenu} close={() => setKeyMenu(null)} selKeys={selKeys} setSelKeys={setSelKeys} />}

      {/* lanes */}
      <div
        ref={lanes}
        className={cx('relative flex-1 touch-pan-y overflow-y-auto overflow-x-hidden', strip ? 'min-h-[64px]' : 'min-h-[132px]')}
        data-testid="timeline-lanes"
        onPointerDownCapture={(e) => {
          if (e.pointerType !== 'touch') return;
          touchPts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (touchPts.current.size === 2) {
            // two fingers: pinch to zoom around the midpoint (the frame under it stays put)
            const [a, b] = [...touchPts.current.values()];
            pinch.current = { d0: Math.max(10, Math.abs(a.x - b.x)), z0: zoom, f: (localFrame(lanes.current!).x((a.x + b.x) / 2) - labelW + scroll) / pxPerFrame };
            e.stopPropagation();
          }
        }}
        onPointerMove={(e) => {
          if (e.pointerType !== 'touch' || !touchPts.current.has(e.pointerId)) return;
          const prev = touchPts.current.get(e.pointerId)!;
          touchPts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
          if (pinch.current && touchPts.current.size >= 2) {
            const [a, b] = [...touchPts.current.values()];
            const z = Math.max(1, Math.min(60, pinch.current.z0 * (Math.max(10, Math.abs(a.x - b.x)) / pinch.current.d0)));
            const mid = localFrame(lanes.current!).x((a.x + b.x) / 2) - labelW;
            const ppf = (laneW / Math.max(1, tl.durationFrames)) * z;
            setZoom(z);
            setScroll(Math.max(0, Math.min(laneW * z - laneW, pinch.current.f * ppf - mid)));
          } else if (swipe.current === e.pointerId) setScroll((v) => Math.max(0, Math.min(laneW * zoom - laneW, v - (e.clientX - prev.x) / zoomOf())));
        }}
        onPointerUp={(e) => {
          touchPts.current.delete(e.pointerId);
          if (touchPts.current.size < 2) pinch.current = null;
          if (swipe.current === e.pointerId) swipe.current = null;
        }}
        onPointerCancel={(e) => {
          touchPts.current.delete(e.pointerId);
          if (touchPts.current.size < 2) pinch.current = null;
          if (swipe.current === e.pointerId) swipe.current = null;
        }}
      >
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
            {tl.markers.filter((m) => !(m.cameraId && cams.length)).map((m) => (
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
            <div
              role="slider"
              aria-label="Timeline length"
              aria-valuenow={tl.durationFrames}
              title={`End of the timeline (${(tl.durationFrames / tl.fps).toFixed(2)} s) — drag to change the length`}
              data-testid="tl-end-handle"
              onPointerDown={dragEnd}
              className="absolute bottom-0 top-0 z-20 w-3 cursor-col-resize touch-none"
              style={{ left: Math.min(laneW, fx(tl.durationFrames)) - 10 + (endDrag !== null ? (endDrag - tl.durationFrames) * pxPerFrame : 0) }}
            >
              <div className="absolute right-1 top-0 h-full w-1 rounded bg-accent/70" />
              {endDrag !== null && (
                <span className="absolute -top-0.5 right-3 whitespace-nowrap rounded bg-accent px-1 text-[10px] font-semibold text-ink-950" data-testid="tl-end-preview">
                  {(endDrag / tl.fps).toFixed(2)} s · {endDrag} f
                </span>
              )}
            </div>
          </div>
        </div>

        {/* cameras lane: shot segments between camera cuts */}
        {cams.length > 0 && (
          <div className="flex h-8 border-b border-ink-700 bg-ink-900" data-testid="tl-cameras-lane">
            <div className="flex shrink-0 items-center gap-1 px-2" style={{ width: labelW }}>
              <Icon name="camera" size={12} className="shrink-0 text-cyan" />
              <span className="min-w-0 flex-1 truncate font-semibold">Cameras</span>
              <button type="button" role="switch" aria-checked={tl.useCameraCuts} title={tl.useCameraCuts ? 'Cuts on: playback and renders switch cameras at each cut' : 'Cuts off: the active camera plays the whole timeline'} data-testid="tl-cuts-toggle" onClick={() => S().mutateScene((s) => void (s.timeline.useCameraCuts = !s.timeline.useCameraCuts))} className={cx('rounded px-1 text-[10px]', tl.useCameraCuts ? 'bg-cyan/20 text-cyan' : 'text-ink-400 hover:bg-ink-700')}>
                {tl.useCameraCuts ? 'cuts on' : 'cuts off'}
              </button>
              <Menu placement={strip ? 'fixed' : undefined} testid="tl-lane-cut" title="Cut to a camera at the playhead" trigger={<Icon name="plus" size={12} />} items={[{ heading: 'Cut at the playhead' }, ...cutItems]} />
            </div>
            <div className={cx('relative flex-1 overflow-hidden', !tl.useCameraCuts && 'opacity-40')} onPointerDown={(e) => e.target === e.currentTarget && scrub(e)}>
              {segments.map((seg) => {
                const c = seg.cameraId ? scene.objects[seg.cameraId] : null;
                const color = camColor(scene, seg.cameraId);
                const left = fx(seg.start);
                const w = (seg.end - seg.start) * pxPerFrame;
                if (left > laneW || left + w < 0) return null;
                return (
                  <button
                    key={`${seg.markerId ?? 'pre'}-${seg.start}`}
                    type="button"
                    data-testid="tl-seg"
                    data-camera={seg.cameraId ?? ''}
                    data-start={seg.start}
                    data-end={seg.end}
                    title={`${c?.name ?? 'Active camera'} · ${frameToTimecode(seg.start, tl.fps)} – ${frameToTimecode(seg.end, tl.fps)}${seg.markerId ? '' : ' (before the first cut: the active camera)'} — click for options`}
                    onClick={(e) => setSegMenu({ x: e.clientX, y: e.clientY, z: zoomOf(), seg })}
                    className="absolute bottom-1 top-1 flex items-center overflow-hidden rounded border px-1.5 text-left text-[10px] font-semibold text-ink-950"
                    style={{ left, width: Math.max(2, w - 1), background: seg.markerId ? color : 'transparent', borderColor: color, color: seg.markerId ? undefined : color, borderStyle: seg.markerId ? 'solid' : 'dashed' }}
                  >
                    <span className="truncate">{c?.name ?? 'Active camera'}</span>
                  </button>
                );
              })}
              {segments.filter((seg) => seg.markerId && seg.start > 0).map((seg) => (
                <div
                  key={`h-${seg.markerId}`}
                  role="slider"
                  aria-label="Cut position"
                  aria-valuenow={seg.start}
                  data-testid="tl-cut-handle"
                  title="Drag to move the cut"
                  onPointerDown={(e) => dragCut(e, seg)}
                  className="absolute bottom-0 top-0 z-10 w-3 -translate-x-1/2 cursor-col-resize touch-none"
                  style={{ left: fx(seg.start) }}
                >
                  <div className="mx-auto h-full w-0.5 bg-white/80" />
                </div>
              ))}
            </div>
          </div>
        )}
        {segMenu && <SegMenu at={segMenu} cams={cams} close={() => setSegMenu(null)} />}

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
              <div className={cx('relative flex-1 overflow-hidden', t.muted && 'opacity-40')} onPointerDown={(e) => {
                if (e.target !== e.currentTarget) return;
                setSelKeys([]);
                // touch on an empty lane scrolls the timeline sideways; the ruler moves the playhead
                if (e.pointerType === 'touch') swipe.current = e.pointerId;
                else scrub(e);
              }}>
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
                        // right click deletes; the contextmenu a long touch press fires opens the key menu instead
                        if (lastPointer.current === 'mouse') S().removeKey(t.id, k.frame);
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
        {playX >= 0 && playX <= laneW && <div data-testid="playhead" className="pointer-events-none absolute bottom-0 top-0 z-30 w-px bg-accent" style={{ left: labelW + playX }} />}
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

const CAMERA_PROPS: Array<[TrackProperty, string, string]> = [
  ['focusDistance', 'Focus distance', 'm'],
  ['aperture', 'Aperture', 'T'],
  ['focalLength', 'Focal length', 'mm']
];

function editKey(trackId: string, frame: number, fn: (k: Keyframe) => void, key?: string) {
  S().mutateScene(
    (s) => {
      const k = s.timeline.tracks.find((t) => t.id === trackId)?.keys.find((x) => x.frame === frame);
      if (k) fn(k as Keyframe);
    },
    { key }
  );
}

/**
 * The selected key's values, editable with fingers or keys: frame, interpolation, duration to
 * the next key, and — by track — position / rotation / scale, or focus distance, aperture and
 * focal length (a camera key also shows its other camera tracks at the same frame).
 */
function KeyPanel({ selKeys, setSelKeys, compact }: { selKeys: KeyRef[]; setSelKeys: (k: KeyRef[]) => void; compact: boolean }) {
  const scene = useScene();
  // compact layouts (tablet / phone): values fold away so the lanes keep their room
  const [open, setOpen] = useState(!compact);
  const tl = scene.timeline;
  const first = selKeys[0];
  const track = tl.tracks.find((t) => t.id === first.trackId);
  const key = track?.keys.find((k) => k.frame === first.frame);
  if (!track || !key) return null;
  const target = scene.objects[track.targetId];
  const many = selKeys.length > 1;
  const next = track.keys.find((k) => k.frame > key.frame);
  const field = 'flex items-center gap-1 text-[10px] text-ink-400';
  const moveTo = (nf: number) => {
    nf = Math.max(0, Math.round(nf));
    if (nf === key.frame || track.keys.some((k) => k.frame === nf)) return;
    S().mutateScene((s) => {
      const t = s.timeline.tracks.find((x) => x.id === track.id)!;
      t.keys.find((k) => k.frame === key.frame)!.frame = nf;
      t.keys.sort((a, b) => a.frame - b.frame);
    });
    setSelKeys([{ trackId: track.id, frame: nf }]);
  };
  const setDuration = (d: number) => {
    if (!next) return;
    const delta = key.frame + Math.max(1, Math.round(d)) - next.frame;
    if (!delta) return;
    // ripple: the next key and every later key on this track move by the same amount
    S().mutateScene((s) => {
      const t = s.timeline.tracks.find((x) => x.id === track.id)!;
      for (const k of t.keys) if (k.frame > key.frame) k.frame += delta;
    });
  };
  const setInterp = (interp: Interpolation) =>
    S().mutateScene((s) => {
      for (const g of selKeys) {
        const k = s.timeline.tracks.find((x) => x.id === g.trackId)?.keys.find((x) => x.frame === g.frame);
        if (k) {
          k.interp = interp;
          if (interp === 'bezier' && !k.ease) k.ease = [0.42, 0, 0.58, 1];
        }
      }
    });
  const vec = (label: string, i0: number) => (
    <label className={field}>
      {label}
      <Vec3Field value={[key.value[i0], key.value[i0 + 1], key.value[i0 + 2]]} step={i0 === 3 ? 1 : 0.05} precision={i0 === 3 ? 1 : 3} onChange={(v) => editKey(track.id, key.frame, (k) => void k.value.splice(i0, 3, ...v), `kp-${track.id}-${key.frame}-${i0}`)} />
    </label>
  );
  const camTracks = target?.kind === 'camera' ? CAMERA_PROPS.map(([p, label, unit]) => ({ p, label, unit, t: tl.tracks.find((t) => t.targetId === target.id && t.property === p) })) : [];
  return (
    <div className="flex max-h-[45%] shrink-0 flex-wrap items-end gap-x-3 gap-y-1.5 overflow-y-auto border-b border-ink-700 bg-ink-850 px-2 py-1.5" data-testid="key-panel" data-open={open || undefined}>
      <div className="min-w-0 text-[11px]">
        <div className="font-semibold text-accent">{many ? `${selKeys.length} keys` : `${target?.name ?? 'Environment'} · ${PROP_LABEL[track.property]}`}</div>
        {!many && <div className="text-[10px] text-ink-400">frame {key.frame}</div>}
      </div>
      {compact && (
        <button type="button" className="ib rounded border border-ink-600 px-2 py-1 text-[11px] text-ink-200" aria-expanded={open} onClick={() => setOpen(!open)} data-testid="key-values-toggle">
          {open ? 'Hide values ▴' : 'Edit values ▾'}
        </button>
      )}
      {open && !many && (
        <label className={field}>
          Frame
          <NumberField value={key.frame} step={1} precision={0} min={0} onChange={moveTo} className="w-16" />
        </label>
      )}
      <label className={field}>
        Interpolation
        <Select className="w-28" value={key.interp} onChange={(v) => setInterp(v as Interpolation)} options={(Object.keys(INTERPOLATION_LABELS) as Interpolation[]).map((i) => ({ value: i, label: INTERPOLATION_LABELS[i] }))} />
      </label>
      {open && !many && next && (
        <label className={field} title="Frames to the next key on this track (changing it moves the later keys too)">
          Duration
          <NumberField value={next.frame - key.frame} step={1} precision={0} min={1} unit="f" onChange={setDuration} className="w-20" />
        </label>
      )}
      {open && !many && track.property === 'transform' && (
        <>
          {vec('Position', 0)}
          {vec('Rotation', 3)}
        </>
      )}
      {open && !many && track.property !== 'transform' && (
        <label className={field}>
          {PROP_LABEL[track.property]}
          <NumberField value={key.value[0]} step={track.property === 'aperture' ? 0.1 : 0.05} onChange={(v) => editKey(track.id, key.frame, (k) => void (k.value[0] = v), `kp-${track.id}-${key.frame}`)} className="w-20" />
        </label>
      )}
      {open &&
        !many &&
        camTracks
          .filter((c) => c.t && c.t.id !== track.id)
          .map((c) => {
            const k = c.t!.keys.find((x) => x.frame === key.frame);
            return (
              <label key={c.p} className={field}>
                {c.label}
                {k ? <NumberField value={k.value[0]} unit={c.unit} step={c.p === 'aperture' ? 0.1 : 0.05} onChange={(v) => editKey(c.t!.id, key.frame, (x) => void (x.value[0] = v), `kp-${c.t!.id}-${key.frame}`)} className="w-20" /> : <span className="text-ink-500">not keyed here</span>}
              </label>
            );
          })}
      {open && !many && track.property === 'focusDistance' && target?.kind === 'camera' && (
        <div className="flex w-full flex-wrap items-end gap-x-3 gap-y-1.5" data-testid="focus-key-fields">
          <label className={field} title="The key focuses on this object, measured at every frame (empty = the fixed distance)">
            Focus target
            <ObjectPicker value={key.focus?.targetId ?? null} exclude={target.id} placeholder="Fixed distance" onChange={(v) => editKey(track.id, key.frame, (k) => void (k.focus = { ...(k.focus ?? {}), targetId: v }))} />
          </label>
          {key.focus?.targetId && (
            <label className={field} title="Added to the measured distance: − front focus, + back focus">
              Offset
              <NumberField value={key.focus?.offsetM ?? 0} step={0.05} unit="m" onChange={(v) => editKey(track.id, key.frame, (k) => void (k.focus = { ...(k.focus ?? {}), offsetM: v }), `kpo-${track.id}-${key.frame}`)} className="w-20" />
            </label>
          )}
          {track.keys[0] !== key && (
            <label className={field} title="Seconds the change into this key takes; before that the previous key holds (0 = the whole segment)">
              Transition
              <NumberField value={key.focus?.transitionS ?? 0} min={0} step={0.1} unit="s" onChange={(v) => editKey(track.id, key.frame, (k) => void (k.focus = { ...(k.focus ?? {}), transitionS: Math.max(0, v) }), `kpt-${track.id}-${key.frame}`)} className="w-20" />
            </label>
          )}
          {key.focus?.mode && <span className="text-[10px] text-ink-500">keyed in {FOCUS_MODE_LABELS[key.focus.mode]}</span>}
          {next && (
            <EaseCurveEditor
              interp={key.interp}
              ease={key.ease}
              testid="key-ease-curve"
              onChange={(h) =>
                editKey(track.id, key.frame, (k) => {
                  k.interp = 'bezier';
                  k.ease = h;
                }, `kpe-${track.id}-${key.frame}`)
              }
            />
          )}
          <div className="min-w-[200px] flex-1">
            <FocusTrackCurve camId={target.id} />
          </div>
        </div>
      )}
      {open && !many && target?.kind === 'camera' && (
        <span className="text-[10px] text-ink-500" title="ISO, shutter and ND are camera settings, not animation tracks">
          Exposure: not animated (camera settings)
        </span>
      )}
      <button type="button" className="ib ml-auto rounded px-2 py-1 text-red-300 hover:bg-red-500/10" data-testid="key-delete" onClick={() => {
        S().mutateScene((s) => {
          for (const g of selKeys) {
            const t = s.timeline.tracks.find((x) => x.id === g.trackId);
            if (t) t.keys = t.keys.filter((x) => x.frame !== g.frame);
          }
          s.timeline.tracks = s.timeline.tracks.filter((t) => t.keys.length);
        });
        setSelKeys([]);
      }}>
        Delete {many ? `${selKeys.length} keys` : 'key'}
      </button>
    </div>
  );
}

/** Long-press menu of a key (touch): go to, interpolation, select the frame, duplicate to the playhead, delete. */
function KeyMenu({ at, close, selKeys, setSelKeys }: { at: { x: number; y: number; z?: number; trackId: string; frame: number }; close: () => void; selKeys: KeyRef[]; setSelKeys: (k: KeyRef[]) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    const t = window.setTimeout(() => window.addEventListener('pointerdown', down, true), 0);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('pointerdown', down, true);
    };
  }, [close]);
  // the click a touch release fires right after a long press must not hit an item
  const opened = useRef(performance.now());
  const run = (fn: () => void) => () => {
    if (performance.now() - opened.current < 450) return;
    fn();
    close();
  };
  const item = 'menu-item flex w-full items-center px-3 py-2 text-left text-[12px] hover:bg-ink-700';
  const w = 220;
  // placed in viewport px, then divided by the timeline's CSS zoom (a fixed box inside it is zoomed too)
  const z = at.z ?? 1;
  const left = Math.max(8, Math.min(at.x - (w * z) / 2, window.innerWidth - w * z - 8)) / z;
  // below the finger if it fits, else above it — never under the finger
  const Hv = Math.min(360 * z, window.innerHeight * 0.6);
  const top = (at.y + 28 + Hv <= window.innerHeight - 8 ? at.y + 28 : Math.max(8, at.y - 28 - Hv)) / z;
  const H = Hv / z;
  const targets = selKeys.some((k) => k.trackId === at.trackId && k.frame === at.frame) ? selKeys : [{ trackId: at.trackId, frame: at.frame }];
  return (
    <div ref={ref} role="menu" aria-label="Key actions" data-testid="key-menu" className="fixed z-[90] overflow-y-auto rounded-xl border border-ink-600 bg-ink-850 py-1 shadow-2xl" style={{ left, top, width: w, maxHeight: H }}>
      <button type="button" className={item} onClick={run(() => S().setFrame(at.frame))}>
        Go to frame {at.frame}
      </button>
      <button
        type="button"
        className={item}
        onClick={run(() => {
          const sc = S().scene();
          setSelKeys(sc.timeline.tracks.flatMap((t) => (t.keys.some((k) => k.frame === at.frame) ? [{ trackId: t.id, frame: at.frame }] : [])));
        })}
      >
        Select all keys at this frame
      </button>
      <button
        type="button"
        className={item}
        onClick={run(() => {
          const f = Math.round(S().playback.frame);
          S().mutateScene((s) => {
            for (const g of targets) {
              const t = s.timeline.tracks.find((x) => x.id === g.trackId);
              const k = t?.keys.find((x) => x.frame === g.frame);
              if (!t || !k || f === g.frame) continue;
              t.keys = t.keys.filter((x) => x.frame !== f);
              t.keys.push({ ...JSON.parse(JSON.stringify(k)), frame: f });
              t.keys.sort((a, b) => a.frame - b.frame);
            }
          });
        })}
      >
        Duplicate to playhead
      </button>
      <div className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-400">Interpolation</div>
      {(Object.keys(INTERPOLATION_LABELS) as Interpolation[]).map((i) => (
        <button
          key={i}
          type="button"
          className={item}
          onClick={run(() =>
            S().mutateScene((s) => {
              for (const g of targets) {
                const k = s.timeline.tracks.find((x) => x.id === g.trackId)?.keys.find((x) => x.frame === g.frame);
                if (k) {
                  k.interp = i;
                  if (i === 'bezier' && !k.ease) k.ease = [0.42, 0, 0.58, 1];
                }
              }
            })
          )}
        >
          {INTERPOLATION_LABELS[i]}
        </button>
      ))}
      <div className="my-1 border-t border-ink-700" />
      <button
        type="button"
        className={cx(item, 'text-red-300')}
        data-testid="key-menu-delete"
        onClick={run(() => {
          S().mutateScene((s) => {
            for (const g of targets) {
              const t = s.timeline.tracks.find((x) => x.id === g.trackId);
              if (t) t.keys = t.keys.filter((x) => x.frame !== g.frame);
            }
            s.timeline.tracks = s.timeline.tracks.filter((t) => t.keys.length);
          });
          setSelKeys([]);
        })}
      >
        Delete {targets.length > 1 ? `${targets.length} keys` : 'key'}
      </button>
    </div>
  );
}

const CAM_COLORS = ['#4cc9f0', '#f5a524', '#a78bfa', '#34d399', '#f472b6', '#f2555a', '#e2e8f0'];
/** A stable colour per camera (its place among the scene's cameras). */
function camColor(scene: SceneDoc, id: string | null) {
  if (!id) return '#9aa4b2';
  const i = scene.order.filter((x) => scene.objects[x]?.kind === 'camera').indexOf(id);
  return CAM_COLORS[(i < 0 ? 0 : i) % CAM_COLORS.length];
}

/** Changes the length; the playhead stays inside it. Keys and cuts past the end are kept. */
function changeDuration(frames: number) {
  S().mutateScene((s) => setDurationFrames(s.timeline, frames));
  const tl = S().scene().timeline;
  if (S().playback.frame > tl.durationFrames) S().setFrame(tl.durationFrames);
}

/** Frame counter + timeline length (seconds / frames), fit to the animation, +/- steps. */
function DurationControl({ frame, fixed }: { frame: number; fixed?: boolean }) {
  const tl = useScene().timeline;
  const [open, setOpen] = useState(false);
  // fixed: placed on the screen above / below the button (inside a scrolling strip it would be clipped)
  const [box, setBox] = useState<React.CSSProperties | undefined>();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener('pointerdown', down, true);
    return () => window.removeEventListener('pointerdown', down, true);
  }, [open]);
  const secs = tl.durationFrames / tl.fps;
  const past = pastEnd(tl, tl.durationFrames);
  const end = contentEndFrame(tl);
  return (
    <div ref={ref} className="relative">
      <button type="button" onClick={() => {
        if (!open && fixed && ref.current) {
          const r = ref.current.getBoundingClientRect();
          const up = r.top > window.innerHeight - r.bottom;
          setBox({ position: 'fixed', left: Math.max(4, Math.min(r.left, window.innerWidth - 260)), ...(up ? { bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4 }), maxHeight: Math.max(160, (up ? r.top : window.innerHeight - r.bottom) - 8), overflowY: 'auto' });
        }
        setOpen(!open);
      }} aria-expanded={open} data-testid="tl-duration" title="Timeline length — click to change it (or drag the end of the ruler)" className="flex items-center gap-1 rounded px-1.5 py-1 font-mono tabular-nums text-ink-300 hover:bg-ink-700">
        {Math.round(frame)} / {tl.durationFrames} @ {tl.fps}
        <span className="rounded bg-ink-800 px-1 text-[10px] text-ink-200">{secs.toFixed(secs % 1 ? 2 : 0)} s</span>
      </button>
      {open && (
        <div style={fixed ? box : undefined} className={cx('z-50 w-64 space-y-2 rounded-lg border border-ink-600 bg-ink-850 p-2.5 text-[12px] shadow-2xl', !fixed && 'absolute left-0 top-full mt-1')} data-testid="tl-duration-panel">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-ink-400">Timeline length</div>
          <label className="flex items-center justify-between gap-2">
            <span className="text-ink-300">Seconds</span>
            <NumberField className="w-28" value={secs} min={1 / tl.fps} step={0.5} precision={2} unit="s" onChange={(v) => changeDuration(v * tl.fps)} />
          </label>
          <label className="flex items-center justify-between gap-2">
            <span className="text-ink-300">Frames</span>
            <NumberField className="w-28" value={tl.durationFrames} min={1} step={1} precision={0} unit="f" onChange={(v) => changeDuration(v)} />
          </label>
          <div className="text-[11px] text-ink-400">Ends at {frameToTimecode(tl.durationFrames, tl.fps)} · {tl.fps} fps</div>
          <div className="grid grid-cols-3 gap-1">
            {[-5, 5, 10].map((d) => (
              <button key={d} type="button" className="rounded border border-ink-600 py-1 hover:bg-ink-700" onClick={() => changeDuration(tl.durationFrames + d * tl.fps)}>
                {d > 0 ? '+' : '−'}
                {Math.abs(d)} s
              </button>
            ))}
          </div>
          <button type="button" disabled={end <= 0} data-testid="tl-fit" className="w-full rounded border border-ink-600 py-1 hover:bg-ink-700 disabled:opacity-40" title="Make the timeline end just after the last key, cut, marker or audio start" onClick={() => changeDuration(end + 1)}>
            Fit to animation ({((end + 1) / tl.fps).toFixed(2)} s)
          </button>
          {(past.keys > 0 || past.cuts > 0 || past.markers > 0) && (
            <p className="rounded bg-amber-400/10 px-2 py-1 text-[11px] text-amber-200" data-testid="tl-past-end">
              After the end: {[past.keys && `${past.keys} key(s)`, past.cuts && `${past.cuts} cut(s)`, past.markers && `${past.markers} marker(s)`].filter(Boolean).join(', ')} — kept, but not played or rendered. Lengthen the timeline to use them again.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** Options of one shot segment of the Cameras lane. */
function SegMenu({ at, cams, close }: { at: { x: number; y: number; z?: number; seg: CutSegment }; cams: ObjectOfKind<'camera'>[]; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && close();
    const t = window.setTimeout(() => window.addEventListener('pointerdown', down, true), 0);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('pointerdown', down, true);
    };
  }, [close]);
  const { seg } = at;
  const scene = S().scene();
  const fps = scene.timeline.fps;
  const run = (fn: () => void) => () => {
    fn();
    close();
  };
  const item = 'menu-item flex w-full items-center gap-2 px-3 py-1.5 text-left text-[12px] hover:bg-ink-700 disabled:opacity-40';
  const w = 240;
  const z = at.z ?? 1;
  const left = Math.max(8, Math.min(at.x - (w * z) / 2, window.innerWidth - w * z - 8)) / z;
  const H = Math.min(300, (window.innerHeight - 16) / z);
  const top = (at.y + 16 + H * z <= window.innerHeight - 8 ? at.y + 16 : Math.max(8, at.y - 16 - H * z)) / z;
  const name = seg.cameraId ? scene.objects[seg.cameraId]?.name : 'Active camera';
  return (
    <div ref={ref} role="menu" aria-label="Shot options" data-testid="seg-menu" className="fixed z-[90] overflow-y-auto rounded-xl border border-ink-600 bg-ink-850 py-1 shadow-2xl" style={{ left, top, width: w, maxHeight: H }}>
      <div className="px-3 pb-1 pt-1 text-[11px] text-ink-400">
        {name} · {frameToTimecode(seg.start, fps)} – {frameToTimecode(seg.end, fps)}
      </div>
      <button
        type="button"
        className={item}
        data-testid="seg-show"
        onClick={run(() => {
          S().setPlaying(false);
          S().setFrame(seg.start);
          if (seg.cameraId && S().scene().activeCameraId !== seg.cameraId) S().setActiveCamera(seg.cameraId);
          S().setViewMode('camera');
        })}
      >
        <Icon name="camera" size={13} /> Look through this shot
      </button>
      <div className="px-3 pb-0.5 pt-1.5 text-[10px] font-semibold uppercase tracking-wider text-ink-400">{seg.markerId ? 'Camera of this shot' : 'Pin this part to'}</div>
      {cams.map((c) => (
        <button
          key={c.id}
          type="button"
          className={item}
          data-testid={`seg-cam-${c.id}`}
          disabled={!!seg.markerId && c.id === seg.cameraId}
          onClick={run(() => S().mutateScene((s) => (seg.markerId ? setCutCamera(s, seg.markerId, c.id) : void addCut(s, 0, c.id, null))))}
        >
          <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: camColor(scene, c.id) }} />
          {c.name}
          {seg.markerId && c.id === seg.cameraId && <Icon name="check" size={12} className="ml-auto text-accent" />}
        </button>
      ))}
      {seg.markerId && (
        <button type="button" className={cx(item, 'text-red-300')} data-testid="seg-remove" onClick={run(() => S().mutateScene((s) => removeCut(s, seg.markerId!)))}>
          <Icon name="trash" size={13} /> Remove this cut (the shot before continues)
        </button>
      )}
    </div>
  );
}
