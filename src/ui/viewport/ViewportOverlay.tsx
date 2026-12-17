import { PerformanceMonitor } from './PerformanceMonitor';
import { PipLabel } from './PipControls';
import { ExposureMeterOverlay, MiniExposureMeter } from './ExposureMeter';
import { useEffect, useState } from 'react';
import { cx } from '@/ui/components/ui';
import type { EngineStats, GateRect } from '@/engine/Engine';
import { useEditor, useScene } from '@/app/store';
import { engine } from '@/app/engineRef';
import type { ResolvedOptics } from '@/camera/CameraOptics';
import { formatDistance, formatShutter } from '@/camera/Optics';
import { frameToTimecode } from '@/animation/Interpolation';
import { useCompactViewport } from './viewportSize';

/** Composition guides, safe areas, letterbox mattes, camera HUD and stats over the viewport. */
/** Banner while a light waits for its aim target; Esc cancels. */
function AimPickBanner() {
  const lightId = useEditor((s) => s.aimPick);
  const name = useEditor((s) => (s.aimPick ? s.scene().objects[s.aimPick]?.name : null));
  useEffect(() => {
    if (!lightId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') useEditor.setState({ aimPick: null });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lightId]);
  if (!lightId) return null;
  return (
    <div className="pointer-events-auto absolute left-1/2 top-14 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-accent/60 bg-ink-900/90 px-3 py-1.5 text-[12px] text-ink-100 shadow-lg" data-testid="aim-pick-banner">
      <span>Tap the object or surface to aim <b>{name}</b> at</span>
      <button type="button" className="min-h-[32px] rounded-full bg-ink-700 px-3 hover:bg-ink-600" onClick={() => useEditor.setState({ aimPick: null })}>
        Cancel
      </button>
    </div>
  );
}

/** Live surface-snap read-out while dragging: surface type, contact, valid / not applied. */
function SnapHint() {
  const h = useEditor((s) => s.snapHint);
  if (!h) return null;
  return (
    <div data-testid="snap-hint" className={cx('absolute bottom-10 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 font-mono text-[11px] shadow', h.valid ? 'bg-emerald-600/85 text-white' : 'bg-red-600/85 text-white')}>
      {h.valid ? `Snap → ${h.kind}${h.contact ? ` · ${h.contact}` : ''}` : `${h.kind === 'No surface' ? 'No surface under the pointer' : h.kind.startsWith('No headroom') ? `${h.kind} (would go through what is above)` : `${h.kind}: beyond snap distance`} — not snapped`}
    </div>
  );
}

export function ViewportOverlay({ stats, gate }: { stats: EngineStats | null; gate: GateRect | null }) {
  const overlays = useEditor((s) => s.overlays);
  const viewMode = useEditor((s) => s.viewMode);
  const frame = useEditor((s) => s.playback.frame);
  const multiView = useEditor((s) => s.multiView);
  const pip = useEditor((s) => s.pip);
  const joysticks = useEditor((s) => s.ui.joysticks);
  // small viewport: the plain "perspective" tag is dropped (top / front / side and multi-view still show)
  const compactVp = useCompactViewport();
  const scene = useScene();
  const playbackCam = useEditor((s) => s.playbackCameraId);
  const [optics, setOptics] = useState<ResolvedOptics | null>(null);

  useEffect(() => {
    const id = setInterval(() => setOptics(engine()?.currentOptics ?? null), 250);
    return () => clearInterval(id);
  }, []);

  const camMode = viewMode === 'camera';
  const camId = playbackCam ?? scene.activeCameraId;
  const camObj = camId ? scene.objects[camId] : null;
  const cam = camObj?.kind === 'camera' ? camObj : null;
  const liveFocus = useEditor((s) => (cam && s.focusUi?.cameraId === cam.id && (s.focusUi.mode !== 'manual' || s.focusUi.animated) ? s.focusUi.distance : null));
  const g = camMode && gate ? gate : null;
  const roll = cam?.transform.rotation[2] ?? 0;

  // the full meter panel already shows the scale: the small one then steps aside
  const mini = overlays.meterMini && !overlays.exposureMeter;
  const hudLine = camMode && cam && optics ? (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
      <span>{frameToTimecode(frame, scene.timeline.fps)} · HFOV {optics.fov.horizontal.toFixed(1)}° · DOF {formatDistance(optics.dof.nearM)}–{Number.isFinite(optics.dof.farM) ? formatDistance(optics.dof.farM) : '∞'}</span>
      {mini && <MiniExposureMeter cameraId={cam.id} />}
      </div>
      {optics.warnings.length > 0 && <div className="mt-0.5 text-amber-300">⚠ {optics.warnings[0]}</div>}
    </>
  ) : null;
  return (
    <div className="pointer-events-none absolute inset-0 select-none">
      <AimPickBanner />
      <SnapHint />
      {g && <Mattes gate={g} opaque={overlays.letterbox} />}
      {g && cam && <FocusIndicator gate={g} cameraId={cam.id} />}
      {g && (
        <svg className="absolute" style={{ left: `${g.x * 100}%`, top: `${g.y * 100}%`, width: `${g.w * 100}%`, height: `${g.h * 100}%` }} viewBox="0 0 1000 1000" preserveAspectRatio="none">
          <g stroke="rgba(255,255,255,0.55)" strokeWidth="1.2" fill="none" vectorEffect="non-scaling-stroke">
            {overlays.thirds && (
              <>
                <line x1="333.3" y1="0" x2="333.3" y2="1000" vectorEffect="non-scaling-stroke" />
                <line x1="666.6" y1="0" x2="666.6" y2="1000" vectorEffect="non-scaling-stroke" />
                <line x1="0" y1="333.3" x2="1000" y2="333.3" vectorEffect="non-scaling-stroke" />
                <line x1="0" y1="666.6" x2="1000" y2="666.6" vectorEffect="non-scaling-stroke" />
              </>
            )}
            {overlays.goldenRatio && (
              <g stroke="rgba(245,165,36,0.7)">
                {[381.97, 618.03].map((v) => (
                  <g key={v}>
                    <line x1={v} y1="0" x2={v} y2="1000" vectorEffect="non-scaling-stroke" />
                    <line x1="0" y1={v} x2="1000" y2={v} vectorEffect="non-scaling-stroke" />
                  </g>
                ))}
              </g>
            )}
            {overlays.symmetry && (
              <g stroke="rgba(76,201,240,0.6)">
                <line x1="500" y1="0" x2="500" y2="1000" vectorEffect="non-scaling-stroke" />
                <line x1="0" y1="500" x2="1000" y2="500" vectorEffect="non-scaling-stroke" />
                <line x1="0" y1="0" x2="1000" y2="1000" vectorEffect="non-scaling-stroke" />
                <line x1="1000" y1="0" x2="0" y2="1000" vectorEffect="non-scaling-stroke" />
              </g>
            )}
            {overlays.actionSafe && <rect x="35" y="35" width="930" height="930" stroke="rgba(120,255,140,0.6)" vectorEffect="non-scaling-stroke" />}
            {overlays.titleSafe && <rect x="50" y="50" width="900" height="900" stroke="rgba(255,120,120,0.6)" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
            {overlays.safeFrame && <rect x="1" y="1" width="998" height="998" stroke="rgba(245,165,36,0.9)" vectorEffect="non-scaling-stroke" />}
            {overlays.crosshair && (
              <g stroke="rgba(255,255,255,0.85)">
                <line x1="485" y1="500" x2="515" y2="500" vectorEffect="non-scaling-stroke" />
                <line x1="500" y1="485" x2="500" y2="515" vectorEffect="non-scaling-stroke" />
              </g>
            )}
            {overlays.horizon && (
              <g transform={`rotate(${-roll} 500 500)`} stroke="rgba(255,220,0,0.8)">
                <line x1="300" y1="500" x2="460" y2="500" vectorEffect="non-scaling-stroke" />
                <line x1="540" y1="500" x2="700" y2="500" vectorEffect="non-scaling-stroke" />
              </g>
            )}
          </g>
          {overlays.goldenSpiral && <GoldenSpiral />}
        </svg>
      )}

      {g && cam && (overlays.exposureMeter || overlays.histogram || overlays.falseColor) && <ExposureMeterOverlay gate={g} />}
      {/* HUD */}
      {camMode && cam && optics && (
        <div className="absolute left-0 right-0 top-[var(--vp-top,84px)] sm:top-[var(--vp-top,2.75rem)] flex flex-wrap justify-between gap-2 px-2 py-1 font-mono text-[11px] text-white/90 [text-shadow:0_1px_2px_#000]">
          <div className="flex flex-wrap gap-x-3 gap-y-0.5">
            <span className="font-semibold text-accent">{cam.name}</span>
            <span>{optics.bodyName}</span>
            <span>{optics.lensName}</span>
          </div>
          <div className="flex flex-wrap gap-x-3 gap-y-0.5">
            <span>{optics.focalMm.toFixed(1)}mm</span>
            <span>T{cam.data.settings.aperture}</span>
            <span>ISO {cam.data.settings.iso}</span>
            <span>{cam.data.settings.shutterBySpeed ? formatShutter(optics.shutterSeconds) : `${cam.data.settings.shutterAngle}°`}</span>
            <span>{cam.data.settings.whiteBalanceK}K</span>
            {cam.data.settings.ndStops > 0 && <span>ND {cam.data.settings.ndStops.toFixed(1)}</span>}
            <span>{cam.data.settings.fps} fps</span>
            <span>{cam.data.settings.aspectRatio}</span>
            <span title={liveFocus != null ? 'Autofocus distance' : 'Focus distance'}>⌀ {formatDistance(liveFocus ?? cam.data.settings.focusDistanceM)}{liveFocus != null ? ' AF' : ''}</span>
          </div>
          {joysticks && (
            // with the on-screen sticks the bottom edge belongs to them and the action bar: the timecode line joins the top HUD
            <div className="w-full" data-testid="hud-timecode">
              {hudLine}
            </div>
          )}
        </div>
      )}
      {camMode && cam && optics && !joysticks && (
        <div className="absolute bottom-2 left-2 font-mono text-[11px] text-white/90 [text-shadow:0_1px_2px_#000]" data-testid="hud-timecode">
          {hudLine}
        </div>
      )}
      {!camMode && (!compactVp || multiView || viewMode !== 'perspective') && (
        <div className="absolute left-2 top-[var(--vp-top,2.75rem)] hidden sm:block rounded bg-black/40 px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-white/70">
          {multiView ? 'Multi-view · Persp / Top / Front / Side' : viewMode}
        </div>
      )}
      {!camMode && pip && cam && !multiView && (
        <PipLabel camName={cam.name} top={joysticks} />
      )}
      {camMode && !cam && (
        <div className="absolute inset-0 grid place-items-center text-ink-300">No camera in scene — add one from the Cameras panel.</div>
      )}
      <PerformanceMonitor stats={stats} />
      {overlays.stats && stats && (
        <button
          type="button"
          title="Open the Performance Monitor"
          onClick={() => useEditor.getState().setUi({ perfMonitor: true })}
          className="pointer-events-auto absolute bottom-2 right-2 rounded bg-black/55 px-2 py-1 text-left font-mono text-[10px] leading-4 text-white/85 hover:bg-black/70"
        >
          <div>
            {stats.fps.toFixed(0)} fps · {stats.frameMs.toFixed(1)} ms frame{stats.fpsLimit ? ` · cap ${stats.fpsLimit}` : ''}
          </div>
          <div>
            CPU {stats.cpuUpdateMs.toFixed(1)} update + {stats.cpuRenderMs.toFixed(1)} render ms · GPU {stats.gpuMs != null ? `${stats.gpuMs.toFixed(1)} ms` : 'n/a'}
          </div>
          <div>
            {stats.drawCalls} draws · {(stats.triangles / 1000).toFixed(0)}k prims · {stats.meshes} meshes
          </div>
          <div>
            {stats.objects} objects · {stats.lights} lights
          </div>
          <div>
            VRAM ~{stats.vramMB.toFixed(0)} MB (textures {stats.textureMB.toFixed(0)} MB)
          </div>
          <div>
            {stats.backend.toUpperCase()} · scale {(stats.renderScale * 100).toFixed(0)}%{stats.adaptiveLevel ? ` · adaptive L${stats.adaptiveLevel}` : ''}
            {stats.idle ? ' · idle' : ''}
          </div>
        </button>
      )}
    </div>
  );
}

function Mattes({ gate, opaque }: { gate: GateRect; opaque: boolean }) {
  const c = opaque ? 'rgba(0,0,0,1)' : 'rgba(0,0,0,0.72)';
  return (
    <>
      <div className="absolute left-0 right-0 top-0" style={{ height: `${gate.y * 100}%`, background: c }} />
      <div className="absolute bottom-0 left-0 right-0" style={{ height: `${(1 - gate.y - gate.h) * 100}%`, background: c }} />
      <div className="absolute" style={{ left: 0, top: `${gate.y * 100}%`, width: `${gate.x * 100}%`, height: `${gate.h * 100}%`, background: c }} />
      <div className="absolute" style={{ right: 0, top: `${gate.y * 100}%`, width: `${(1 - gate.x - gate.w) * 100}%`, height: `${gate.h * 100}%`, background: c }} />
    </>
  );
}

/** Golden spiral drawn as quarter arcs through successive golden rectangles (normalized frame). */
function GoldenSpiral() {
  const phi = 1.61803398875;
  let x = 0;
  let y = 0;
  let w = 1000;
  let h = 1000;
  const arcs: string[] = [];
  for (let i = 0; i < 9; i++) {
    const dir = i % 4;
    if (dir === 0) {
      const s = w / phi;
      arcs.push(`M ${x + s} ${y + h} A ${s} ${h} 0 0 1 ${x} ${y}`);
      x += s;
      w -= s;
    } else if (dir === 1) {
      const s = h / phi;
      arcs.push(`M ${x} ${y} A ${w} ${s} 0 0 1 ${x + w} ${y + s}`);
      y += s;
      h -= s;
    } else if (dir === 2) {
      const s = w / phi;
      arcs.push(`M ${x + w} ${y} A ${s} ${h} 0 0 1 ${x + w - s} ${y + h}`);
      w -= s;
    } else {
      const s = h / phi;
      arcs.push(`M ${x + w} ${y + h} A ${w} ${s} 0 0 1 ${x} ${y + h - s}`);
      h -= s;
    }
  }
  return <path d={arcs.join(' ')} stroke="rgba(245,165,36,0.75)" strokeWidth="1.2" fill="none" vectorEffect="non-scaling-stroke" />;
}

const FOCUS_COLORS: Record<string, string> = { idle: 'rgba(255,255,255,0.55)', searching: 'rgba(229,231,235,0.9)', focusing: '#f5a524', locked: '#34d399', failed: '#f87171' };

/**
 * Autofocus indicator inside the gate: the focus area (box / circle), the subject marker,
 * the lock symbol and a pulsing frame while hunting. Colour = state: searching (white),
 * focusing (amber), locked (green), failed / target lost (red).
 */
function FocusIndicator({ gate, cameraId }: { gate: GateRect; cameraId: string }) {
  const ui = useEditor((s) => s.focusUi);
  if (!ui || ui.cameraId !== cameraId) return null;
  if (ui.animated) {
    // focus keys drive the lens: no AF area (autofocus is not measuring), the keyed state instead
    const an = ui.animated;
    return (
      <div className="absolute" style={{ left: `calc(${gate.x * 100}% + 8px)`, top: `calc(${(gate.y + gate.h) * 100}% - 64px)` }}>
        <span className="rounded bg-black/55 px-1.5 py-0.5 font-mono text-[11px] text-sky-300" data-testid="focus-hud" data-animated="true">
          ANIM {an.transitioning ? 'PULLING' : 'HOLD'} · {formatDistance(ui.distance)}
          {an.target ? ` · ${an.target}` : ''}
          {an.fallback ? ' · target missing (stored distance)' : ''}
        </span>
      </div>
    );
  }
  if (ui.mode === 'manual') return null;
  const state = ui.lost ? 'failed' : ui.state;
  const c = FOCUS_COLORS[state] ?? FOCUS_COLORS.idle;
  const X = (gx: number) => ((gx + 1) / 2) * 1000;
  const Y = (gy: number) => ((1 - gy) / 2) * 1000;
  const a = ui.area;
  const hunting = state === 'searching' || state === 'focusing';
  return (
    <>
    <svg className="absolute" style={{ left: `${gate.x * 100}%`, top: `${gate.y * 100}%`, width: `${gate.w * 100}%`, height: `${gate.h * 100}%` }} viewBox="0 0 1000 1000" preserveAspectRatio="none" data-testid="focus-indicator" data-state={state}>
      <g fill="none" stroke={c} strokeWidth="2" vectorEffect="non-scaling-stroke" className={hunting ? 'animate-pulse' : undefined}>
        {a && a.kind === 'box' && (
          <g>
            {/* corner brackets */}
            {[
              [-1, -1],
              [1, -1],
              [1, 1],
              [-1, 1]
            ].map(([sx, sy]) => {
              const x = X(a.cx + sx * a.hx);
              const y = Y(a.cy + sy * a.hy);
              const lx = Math.min(40, (a.hx * 1000) / 2) * -sx;
              const ly = Math.min(40, (a.hy * 1000) / 2) * sy;
              return <path key={`${sx}${sy}`} d={`M${x + lx} ${y} L${x} ${y} L${x} ${y + ly}`} vectorEffect="non-scaling-stroke" />;
            })}
          </g>
        )}
        {a && a.kind === 'circle' && <ellipse cx={X(a.cx)} cy={Y(a.cy)} rx={a.hx * 500} ry={a.hy * 500} vectorEffect="non-scaling-stroke" />}
        {ui.marker && (
          <g>
            <rect x={X(ui.marker[0]) - 14} y={Y(ui.marker[1]) - 14} width="28" height="28" vectorEffect="non-scaling-stroke" strokeWidth="2.5" data-testid="focus-marker" />
            {ui.tracking && <rect x={X(ui.marker[0]) - 22} y={Y(ui.marker[1]) - 22} width="44" height="44" strokeDasharray="6 5" vectorEffect="non-scaling-stroke" />}
          </g>
        )}
      </g>
    </svg>
    <div className="absolute" style={{ left: `calc(${gate.x * 100}% + 8px)`, top: `calc(${(gate.y + gate.h) * 100}% - 64px)` }}>
      <span className="rounded bg-black/55 px-1.5 py-0.5 font-mono text-[11px]" style={{ color: c }} data-testid="focus-hud" data-lost={ui.lost ? ui.lostReason ?? 'lost' : undefined} data-tracking={ui.tracking || undefined} data-preparing={ui.preparing || undefined}>
        {ui.mode.toUpperCase()} {ui.tracking ? 'TRACK ' : ''}{ui.locked ? 'LOCK ' : ''}
        {ui.lost ? (ui.lostReason === 'occluded' ? 'TARGET HIDDEN' : ui.lostReason === 'frame' ? 'TARGET OUT OF FRAME' : 'TARGET LOST') : ui.preparing ? 'PREPARING SURFACES' : state === 'searching' ? 'SEARCHING' : state === 'focusing' ? 'FOCUSING' : state === 'failed' ? 'NO FOCUS' : 'FOCUSED'} · {formatDistance(ui.distance)}
        {ui.subject ? ` · ${ui.subject}` : ''}
      </span>
    </div>
    </>
  );
}
