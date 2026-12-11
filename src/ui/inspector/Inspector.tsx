import { useMemo, useState } from "react";
import type { Draft } from "immer";
import { useEditor, useScene } from "@/app/store";
import { engine } from "@/app/engineRef";
import type {
  CameraData,
  CharacterData,
  LightData,
  ObjectOfKind,
  ObjectSnap,
  PhysicsBody,
  PhysicsMode,
  PhysicsShape,
  SceneObject,
  SnapContactKind,
  SnapSurfaceKind,
  TrackProperty,
  Transform,
  Vec3T,
} from "@/project/types";
import { CONTACT_LABELS, SURFACE_LABELS } from "@/engine/SurfaceSnap";
import { DEFAULT_BODY } from "@/engine/Physics";
import { SnapButtons } from "../viewport/ViewportToolbar";
import { AimSection } from "./AimSection";
import { CAMERA_DATABASE, getCamera } from "@/camera/CameraDatabase";
import {
  LENS_DATABASE,
  getLens,
  lensMaxAperture,
  lensMinAperture,
} from "@/camera/LensDatabase";
import { resolveOptics } from "@/camera/CameraOptics";
import {
  ANAMORPHIC_SQUEEZES,
  ASPECT_PRESETS,
  FPS_PRESETS,
  ISO_VALUES,
  KELVIN_PRESETS,
  SHUTTER_ANGLES,
  T_STOPS,
  angleFromShutter,
  formatDistance,
  formatShutter,
  kelvinToRgb,
  shutterFromAngle,
} from "@/camera/Optics";
import { RIG_LABELS } from "@/camera/CameraRig";
import { RIG_SPECS, rigState } from "@/camera/RigConstraints";
import { LOOK_PRESETS, applyLook, DEFAULT_POST } from "@/rendering/Looks";
import {
  ANIMATION_CLIPS,
  CHARACTER_PRESETS,
  JOINTS,
  JOINT_LABELS,
  getCharacterPreset,
} from "@/characters/CharacterLibrary";
import { FIXTURES, FIXTURE_CATEGORIES, getFixture } from "@/lighting/Fixtures";
import {
  LedColourControls,
  LedEffectSection,
  LedStripSection,
} from "./LedSection";
import { characterData } from "@/project/Builders";
import { SKIN_TONES, defaultLightData } from "@/project/defaults";
import {
  applyBody,
  applyLens,
  focusOnObject,
  keyProperty,
  keySelection,
  lookThrough,
} from "@/app/actions";
import {
  Badge,
  Button,
  ColorField,
  Empty,
  KeyButton,
  NumberField,
  Row,
  Section,
  Select,
  Slider,
  TextField,
  Toggle,
  Vec3Field,
  cx,
} from "../components/ui";
import { Icon } from "../components/Icon";
import { MaterialEditor } from "./MaterialEditor";
import { ObjectPicker } from "../components/ObjectPicker";
import { FocusPanel, FocusPullPanel } from "../camera/CameraControls";
import { EnvironmentEditor } from "./EnvironmentEditor";
import { VerificationBadge } from "../panels/CameraDbPanels";

const S = () => useEditor.getState();

function useHasKey(targetId: string, property: TrackProperty) {
  const frame = useEditor((s) => Math.round(s.playback.frame));
  const scene = useScene();
  const t = scene.timeline.tracks.find(
    (x) => x.targetId === targetId && x.property === property,
  );
  return { tracked: !!t, onFrame: !!t?.keys.some((k) => k.frame === frame) };
}

function upd<K extends SceneObject["kind"]>(
  id: string,
  recipe: (d: Draft<ObjectOfKind<K>["data"]>) => void,
  key?: string,
) {
  S().updateObject(
    id,
    (o) => recipe(o.data as Draft<ObjectOfKind<K>["data"]>),
    key,
  );
}

// ─────────────────────────── common ───────────────────────────
function CommonSection({ obj }: { obj: SceneObject }) {
  const k = useHasKey(obj.id, "transform");
  const setT = (t: Partial<Transform>, key: string) =>
    S().updateObject(
      obj.id,
      (o) => {
        Object.assign(o.transform, t);
      },
      key,
    );
  return (
    <Section
      title="Object"
      actions={
        <>
          <KeyButton
            active={k.onFrame}
            title="Key transform at current frame (K)"
            onClick={() => keySelection()}
          />
        </>
      }
    >
      <Row label="Name">
        <TextField
          value={obj.name}
          onChange={(v) =>
            S().updateObject(obj.id, (o) => void (o.name = v), `name-${obj.id}`)
          }
        />
      </Row>
      <Row label="Position">
        <Vec3Field
          value={obj.transform.position}
          onChange={(v) => setT({ position: v }, `pos-${obj.id}`)}
        />
      </Row>
      <Row label="Rotation °">
        <Vec3Field
          value={obj.transform.rotation}
          step={0.5}
          precision={1}
          onChange={(v) => setT({ rotation: v }, `rot-${obj.id}`)}
        />
      </Row>
      {obj.kind !== "camera" && obj.kind !== "light" && (
        <Row label="Scale">
          <div className="flex gap-1">
            <Vec3Field
              value={obj.transform.scale}
              step={0.01}
              onChange={(v) => setT({ scale: v }, `scl-${obj.id}`)}
            />
          </div>
        </Row>
      )}
      <div className="flex flex-wrap gap-3 pt-1">
        <Toggle
          label="Visible"
          checked={obj.visible}
          onChange={(v) =>
            S().updateObject(obj.id, (o) => void (o.visible = v))
          }
        />
        <Toggle
          label="Locked"
          checked={obj.locked}
          onChange={(v) => S().updateObject(obj.id, (o) => void (o.locked = v))}
        />
      </div>
      <SnapSettingsRows obj={obj} />
      <SnapButtons />
      {k.tracked && (
        <div className="text-[10px] text-accent">
          Transform is animated — your edits hold at this frame until the
          playhead moves; key them with the key button (or turn on Auto key in
          Camera Controls → keyframes).
        </div>
      )}
    </Section>
  );
}

// ─────────────────────────── snap (per object) ───────────────────────────
const AXES: Array<{
  value: string;
  label: string;
  v: [number, number, number];
}> = [
  { value: "-y", label: "Rests on it (−Y)", v: [0, -1, 0] },
  { value: "+y", label: "Hangs from it (+Y)", v: [0, 1, 0] },
  { value: "-z", label: "Back (−Z)", v: [0, 0, -1] },
  { value: "+z", label: "Front (+Z)", v: [0, 0, 1] },
  { value: "-x", label: "Left (−X)", v: [-1, 0, 0] },
  { value: "+x", label: "Right (+X)", v: [1, 0, 0] },
];

function SnapSettingsRows({ obj }: { obj: SceneObject }) {
  const sn = obj.snap;
  const contact: SnapContactKind =
    sn?.contact ??
    (sn?.ref === "pivot" ? "pivot" : sn?.ref === "custom" ? "custom" : "auto");
  const point =
    sn?.point ?? (sn?.ref === "custom" ? [0, -(sn.offset ?? 0), 0] : [0, 0, 0]);
  const axis = sn?.axis ?? [0, -1, 0];
  const axisKey =
    AXES.find((a) => a.v.every((x, i) => x === axis[i]))?.value ?? "-y";
  const set = (patch: Partial<ObjectSnap>, key?: string) =>
    S().updateObject(
      obj.id,
      (o) => {
        const next: ObjectSnap = { ...(o.snap ?? {}), ...patch };
        delete next.ref;
        delete next.offset;
        o.snap = next;
      },
      key,
    );
  return (
    <>
      <Row
        label="Snap contact"
        hint="What touches the surface: Auto picks by surface (feet / stand base / tripod legs on floors and tables, back on walls, top or bracket on ceilings)"
      >
        <Select
          value={contact}
          onChange={(v) =>
            set({
              contact: v as SnapContactKind,
              ...(v === "custom" && !sn?.point
                ? {
                    point: point as [number, number, number],
                    axis: axis as [number, number, number],
                  }
                : {}),
            })
          }
          options={(Object.keys(CONTACT_LABELS) as SnapContactKind[]).map(
            (k) => ({ value: k, label: CONTACT_LABELS[k] }),
          )}
        />
      </Row>
      {contact === "custom" && (
        <>
          <Row
            label="Snap point"
            hint="Custom snap point / pivot in metres, in the object's own frame (X right, Y up, Z forward), relative to its pivot"
          >
            <div className="grid grid-cols-3 gap-1">
              {[0, 1, 2].map((i) => (
                <NumberField
                  key={i}
                  value={point[i]}
                  step={0.01}
                  unit="m"
                  onChange={(v) => {
                    const p = [...point] as [number, number, number];
                    p[i] = v;
                    set(
                      { point: p, axis: axis as [number, number, number] },
                      `snappt-${obj.id}-${i}`,
                    );
                  }}
                />
              ))}
            </div>
          </Row>
          <Row
            label="Point faces"
            hint="Which way the snap point's face points: it is turned into the surface"
          >
            <Select
              value={axisKey}
              onChange={(v) =>
                set({
                  point: point as [number, number, number],
                  axis: AXES.find((a) => a.value === v)!.v,
                })
              }
              options={AXES.map(({ value, label }) => ({ value, label }))}
            />
          </Row>
        </>
      )}
      <Row
        label="As a surface"
        hint="What other objects see when they snap onto this one (Auto reads it from the name / category); None = never a snap target"
      >
        <Select
          value={sn?.surface ?? "auto"}
          onChange={(v) => set({ surface: v as ObjectSnap["surface"] })}
          options={[
            { value: "auto", label: "Auto" },
            { value: "none", label: "None (not a snap target)" },
            ...(Object.keys(SURFACE_LABELS) as SnapSurfaceKind[]).map((k) => ({
              value: k,
              label: SURFACE_LABELS[k],
            })),
          ]}
        />
      </Row>
    </>
  );
}

// ─────────────────────────── camera ───────────────────────────
function Readout({
  label,
  value,
  warn,
}: {
  label: string;
  value: string;
  warn?: boolean;
}) {
  return (
    <div className="rounded bg-ink-900 px-1.5 py-1">
      <div className="text-[9px] uppercase tracking-wide text-ink-400">
        {label}
      </div>
      <div
        className={cx(
          "text-[12px] tabular-nums",
          warn ? "text-amber-300" : "text-ink-100",
        )}
      >
        {value}
      </div>
    </div>
  );
}

/** Rig constraint settings: what piloting may move, track / arm size, roll lock, pilot + reset. */
function RigSettings({
  obj,
  set,
}: {
  obj: ObjectOfKind<"camera">;
  set: (recipe: (d: Draft<CameraData>) => void, key?: string) => void;
}) {
  const d = obj.data;
  const spec = RIG_SPECS[d.rig];
  const rs = rigState(d.rig, d.rigState);
  const piloting = useEditor(
    (s) =>
      s.viewMode === "camera" &&
      s.nav.pilotCamera &&
      s.scene().activeCameraId === obj.id,
  );
  const setRs = (p: Partial<typeof rs>, key?: string) =>
    set(
      (x) => void (x.rigState = { ...rigState(x.rig, x.rigState), ...p }),
      key,
    );
  return (
    <div
      className="space-y-1.5 rounded border border-ink-800 p-2"
      data-testid="rig-settings"
    >
      <p className="text-[10px] leading-4 text-ink-400">{spec.help}</p>
      {(d.rig === "slider" || d.rig === "dolly") && (
        <>
          <Row label={d.rig === "slider" ? "Rail length" : "Track length"}>
            <NumberField
              value={rs.length}
              min={0.3}
              max={30}
              step={0.1}
              unit="m"
              onChange={(v) =>
                setRs(
                  {
                    length: Math.max(0.3, v),
                    travel: Math.max(-v / 2, Math.min(v / 2, rs.travel)),
                  },
                  `rlen-${obj.id}`,
                )
              }
            />
          </Row>
          <Row label="Carriage" hint="Position along the track (0 = centre)">
            <span className="flex-1 text-[12px] tabular-nums">
              {rs.travel.toFixed(2)} m
              {d.rig === "dolly" ? ` · truck ${rs.truck.toFixed(2)} m` : ""}
            </span>
            <Button
              size="sm"
              variant="ghost"
              title="Lay the track again under the camera, along its current heading"
              onClick={() => setRs({ axis: null, travel: 0, truck: 0 })}
            >
              Re-lay
            </Button>
          </Row>
        </>
      )}
      {(d.rig === "jib" || d.rig === "crane") && (
        <>
          <Row label="Arm length" hint="Pivot to camera">
            <NumberField
              value={rs.arm}
              min={0.8}
              max={15}
              step={0.1}
              unit="m"
              onChange={(v) =>
                setRs({ arm: Math.max(0.8, v) }, `rarm-${obj.id}`)
              }
            />
          </Row>
          <Row label="Arm">
            <span className="flex-1 text-[12px] tabular-nums">
              boom {rs.boom.toFixed(1)}°
              {rs.swing != null ? ` · swing ${rs.swing.toFixed(0)}°` : ""}
            </span>
          </Row>
        </>
      )}
      {spec.roll > 0 && (
        <Toggle
          label="Lock roll (level horizon)"
          checked={rs.rollLock}
          onChange={(v) => setRs({ rollLock: v })}
        />
      )}
      <div className="flex flex-wrap gap-1">
        <Button
          size="sm"
          variant={piloting ? "primary" : "default"}
          title="Look through this camera and drive it with the joysticks, mouse, keyboard or a gamepad, limited to what its support can do"
          onClick={() => {
            const S = useEditor.getState();
            if (piloting) return S.setNav({ pilotCamera: false });
            S.setActiveCamera(obj.id);
            S.setViewMode("camera");
            S.setNav({ pilotCamera: true });
          }}
        >
          {piloting ? "Stop piloting" : "Pilot this camera"}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          title="Level the head (pan kept), roll 0, centre the carriage / level the arm"
          onClick={() => {
            useEditor.getState().setActiveCamera(obj.id);
            requestAnimationFrame(() => engine()?.resetActiveCameraRig());
          }}
        >
          Reset head & rig
        </Button>
      </div>
    </div>
  );
}

function CameraInspector({ obj }: { obj: ObjectOfKind<"camera"> }) {
  const d = obj.data;
  const st = d.settings;
  const body = getCamera(d.bodyId);
  const lens = getLens(d.lensId);
  const opt = useMemo(() => resolveOptics(d), [d]);
  const isActive = useScene().activeCameraId === obj.id;
  const kFocal = useHasKey(obj.id, "focalLength");
  const kFocus = useHasKey(obj.id, "focusDistance");
  const kAp = useHasKey(obj.id, "aperture");
  const [meter, setMeter] = useState<{
    lux: number;
    ev: number;
    ndStops: number;
  } | null>(null);
  const allAssets = useEditor((s) => s.project.assets);
  const luts = useMemo(
    () => allAssets.filter((a) => a.type === "lut"),
    [allAssets],
  );
  const set = (recipe: (d: Draft<CameraData>) => void, key?: string) =>
    upd<"camera">(obj.id, recipe, key);
  const setS = (
    recipe: (s: Draft<CameraData["settings"]>) => void,
    key?: string,
  ) => set((x) => recipe(x.settings), key);
  const zoom = lens.focalMinMm !== lens.focalMaxMm;
  const apMin = lensMaxAperture(lens);
  const apMax = lensMinAperture(lens);
  const stops = T_STOPS.filter((t) => t >= apMin - 0.001 && t <= apMax + 0.001);
  const usesT = lens.tStopMax !== null;

  const bodyOptions = CAMERA_DATABASE.map((c) => ({
    value: c.id,
    label: c.model,
    group: c.manufacturer,
  }));
  const lensOptions = LENS_DATABASE.map((l) => ({
    value: l.id,
    label: l.productName.replace(`${l.manufacturer} `, ""),
    group: `${l.manufacturer} ${l.series}`,
  }));

  return (
    <>
      <Section
        title="Camera"
        actions={
          <>
            {!isActive && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => S().setActiveCamera(obj.id)}
              >
                Set active
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              onClick={() => lookThrough(obj.id)}
            >
              <Icon name="eye" size={12} /> View
            </Button>
          </>
        }
      >
        <Row label="Body">
          <Select
            value={d.bodyId}
            onChange={(v) => applyBody(obj.id, v)}
            options={bodyOptions}
          />
        </Row>
        <div className="flex flex-wrap items-center gap-1 pl-[104px]">
          <VerificationBadge v={body.verification} />
          <a
            className="text-[10px] text-cyan hover:underline"
            href={body.verification.sourceUrl}
            target="_blank"
            rel="noreferrer noopener"
          >
            Official specs
          </a>
        </div>
        <Row label="Sensor mode">
          <Select
            value={st.sensorModeId}
            onChange={(v) => setS((s) => void (s.sensorModeId = v))}
            options={body.sensorModes.map((m) => ({
              value: m.id,
              label: `${m.name} (${m.widthMm}×${m.heightMm})`,
            }))}
          />
        </Row>
        <Row label="Aspect ratio">
          <Select
            value={st.aspectRatio}
            onChange={(v) => setS((s) => void (s.aspectRatio = v))}
            options={Array.from(
              new Set([...body.supportedAspectRatios, ...ASPECT_PRESETS]),
            ).map((a) => ({
              value: a,
              label: body.supportedAspectRatios.includes(a) ? a : `${a} (crop)`,
            }))}
          />
        </Row>
        <Row label="Lens">
          <Select
            value={d.lensId}
            onChange={(v) => applyLens(obj.id, v)}
            options={lensOptions}
          />
        </Row>
        <Row label="Squeeze">
          <Select
            value={st.anamorphicSqueeze}
            onChange={(v) =>
              setS((s) => void (s.anamorphicSqueeze = Number(v)))
            }
            options={Array.from(
              new Set([...ANAMORPHIC_SQUEEZES, lens.anamorphicSqueeze]),
            ).map((q) => ({
              value: q,
              label: q === 1 ? "Spherical" : `${q}× anamorphic`,
            }))}
          />
        </Row>
      </Section>

      <Section title="Lens">
        <Row label="Focal length">
          <div className="flex items-center gap-1">
            {zoom ? (
              <Slider
                value={st.focalLengthMm}
                min={lens.focalMinMm}
                max={lens.focalMaxMm}
                step={0.5}
                precision={1}
                unit="mm"
                onChange={(v) =>
                  setS((s) => void (s.focalLengthMm = v), `focal-${obj.id}`)
                }
              />
            ) : (
              <span className="flex-1 text-[12px]">
                {st.focalLengthMm} mm (prime)
              </span>
            )}
            <KeyButton
              active={kFocal.onFrame}
              onClick={() =>
                keyProperty(obj.id, "focalLength", st.focalLengthMm)
              }
            />
          </div>
        </Row>
        <Row label={usesT ? "T-stop" : "f-stop"}>
          <div className="flex items-center gap-1">
            <Select
              value={st.aperture}
              onChange={(v) => setS((s) => void (s.aperture = Number(v)))}
              options={(stops.length ? stops : T_STOPS).map((t) => ({
                value: t,
                label: `${usesT ? "T" : "f/"}${t}`,
              }))}
            />
            <KeyButton
              active={kAp.onFrame}
              onClick={() => keyProperty(obj.id, "aperture", st.aperture)}
            />
          </div>
        </Row>
        <Row label="Focus distance">
          <div className="flex items-center gap-1">
            <NumberField
              value={st.focusDistanceM}
              min={lens.minFocusM ?? 0.1}
              step={0.05}
              unit="m"
              onChange={(v) =>
                setS(
                  (s) => void (s.focusDistanceM = Math.max(0.05, v)),
                  `focus-${obj.id}`,
                )
              }
            />
            <KeyButton
              active={kFocus.onFrame}
              onClick={() =>
                keyProperty(obj.id, "focusDistance", st.focusDistanceM)
              }
            />
          </div>
        </Row>
        <Row label="Focus on">
          <ObjectPicker
            value={null}
            exclude={obj.id}
            placeholder="Pick object to focus…"
            onChange={(v) => v && focusOnObject(obj.id, v)}
          />
        </Row>
        <div className="grid grid-cols-3 gap-1 pt-1">
          <Readout label="HFOV" value={`${opt.fov.horizontal.toFixed(1)}°`} />
          <Readout label="VFOV" value={`${opt.fov.vertical.toFixed(1)}°`} />
          <Readout label="Diag" value={`${opt.fov.diagonal.toFixed(1)}°`} />
          <Readout label="Crop" value={`${opt.crop.toFixed(2)}×`} />
          <Readout label="Eff. focal" value={`${opt.focalMm.toFixed(1)} mm`} />
          <Readout
            label="Gate"
            value={`${opt.gate.widthMm.toFixed(1)}×${opt.gate.heightMm.toFixed(1)}`}
          />
          <Readout label="DOF near" value={formatDistance(opt.dof.nearM)} />
          <Readout label="DOF far" value={formatDistance(opt.dof.farM)} />
          <Readout label="Total" value={formatDistance(opt.dof.totalM)} />
          <Readout
            label="Hyperfocal"
            value={formatDistance(opt.dof.hyperfocalM)}
          />
          <Readout label="CoC" value={`${(opt.coc * 1000).toFixed(0)} µm`} />
          <Readout
            label="35mm eq."
            value={`${(st.focalLengthMm * opt.crop).toFixed(0)} mm`}
          />
        </div>
      </Section>

      <Section title="Focus & autofocus" defaultOpen={false}>
        <FocusPanel cam={obj} />
        <div className="border-t border-ink-700 pt-2">
          <FocusPullPanel camId={obj.id} />
        </div>
      </Section>

      <Section title="Exposure">
        <Row label="Mode">
          <Select
            value={st.exposureMode}
            onChange={(v) => setS((s) => void (s.exposureMode = v))}
            options={[
              { value: "manual", label: "Manual (physical)" },
              { value: "auto", label: "Auto (histogram)" },
            ]}
          />
        </Row>
        <Row label="ISO">
          <Select
            value={st.iso}
            onChange={(v) => setS((s) => void (s.iso = Number(v)))}
            options={ISO_VALUES.filter(
              (i) =>
                !body.isoRange ||
                (i >= body.isoRange[0] && i <= body.isoRange[1]),
            ).map((i) => ({
              value: i,
              label: `${i}${body.baseIso?.includes(i) ? " (base)" : ""}`,
            }))}
          />
        </Row>
        <Row label="Shutter">
          <div className="flex gap-1">
            <Select
              value={st.shutterBySpeed ? "speed" : "angle"}
              className="w-20"
              onChange={(v) =>
                setS((s) => {
                  s.shutterBySpeed = v === "speed";
                  if (s.shutterBySpeed)
                    s.shutterSpeed = shutterFromAngle(s.shutterAngle, s.fps);
                  else
                    s.shutterAngle =
                      Math.round(angleFromShutter(s.shutterSpeed, s.fps) * 10) /
                      10;
                })
              }
              options={[
                { value: "angle", label: "Angle" },
                { value: "speed", label: "Speed" },
              ]}
            />
            {st.shutterBySpeed ? (
              <Select
                value={Math.round(1 / st.shutterSpeed)}
                onChange={(v) =>
                  setS((s) => void (s.shutterSpeed = 1 / Number(v)))
                }
                options={[
                  24, 25, 30, 48, 50, 60, 96, 100, 120, 125, 250, 500, 1000,
                  2000,
                ].map((n) => ({ value: n, label: `1/${n}` }))}
              />
            ) : (
              <Select
                value={st.shutterAngle}
                onChange={(v) => setS((s) => void (s.shutterAngle = Number(v)))}
                options={SHUTTER_ANGLES.map((a) => ({
                  value: a,
                  label: `${a}°`,
                }))}
              />
            )}
          </div>
        </Row>
        <Row label="Frame rate">
          <Select
            value={st.fps}
            onChange={(v) => setS((s) => void (s.fps = Number(v)))}
            options={FPS_PRESETS.map((f) => ({
              value: f.fps,
              label:
                f.label +
                (body.maxFrameRate && f.fps > body.maxFrameRate
                  ? " (exceeds body max)"
                  : ""),
            }))}
          />
        </Row>
        <Row
          label="ND filter"
          hint={
            body.internalNd
              ? `Body internal ND: ${body.internalNd}`
              : "Front-of-lens ND"
          }
        >
          <Slider
            value={st.ndStops}
            min={0}
            max={10}
            step={1 / 3}
            precision={1}
            unit=" st"
            onChange={(v) => setS((s) => void (s.ndStops = v), `nd-${obj.id}`)}
          />
        </Row>
        <Row label="Exp. comp.">
          <Slider
            value={st.exposureCompensation}
            min={-5}
            max={5}
            step={1 / 3}
            precision={1}
            unit=" EV"
            onChange={(v) =>
              setS((s) => void (s.exposureCompensation = v), `ec-${obj.id}`)
            }
          />
        </Row>
        <Row label="White balance">
          <div className="flex items-center gap-1">
            <Slider
              value={st.whiteBalanceK}
              min={1800}
              max={10000}
              step={50}
              precision={0}
              unit="K"
              onChange={(v) =>
                setS((s) => void (s.whiteBalanceK = v), `wb-${obj.id}`)
              }
            />
          </div>
        </Row>
        <div className="flex flex-wrap gap-1 pl-[104px]">
          {KELVIN_PRESETS.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setS((s) => void (s.whiteBalanceK = k))}
              className={cx(
                "rounded px-1.5 py-0.5 text-[10px]",
                st.whiteBalanceK === k
                  ? "bg-accent text-ink-950"
                  : "bg-ink-800 text-ink-300 hover:bg-ink-700",
              )}
            >
              {k}
            </button>
          ))}
        </div>
        <Row label="Tint (G/M)">
          <Slider
            value={st.tint}
            min={-1}
            max={1}
            step={0.01}
            onChange={(v) => setS((s) => void (s.tint = v), `tint-${obj.id}`)}
          />
        </Row>
        <div className="grid grid-cols-3 gap-1 pt-1">
          <Readout label="Shutter" value={formatShutter(opt.shutterSeconds)} />
          <Readout label="EV100 (scene)" value={opt.ev100.toFixed(1)} />
          <Readout
            label="Meter"
            value={meter ? `${Math.round(meter.lux)} lx` : "—"}
          />
        </div>
        <div className="flex gap-1">
          <Button
            size="sm"
            onClick={() => setMeter(engine()?.meterCamera(obj.id) ?? null)}
          >
            <Icon name="meter" size={12} /> Meter subject
          </Button>
          <Button
            size="sm"
            onClick={() => {
              engine()?.autoExposeCameras([obj.id], true);
              setMeter(engine()?.meterCamera(obj.id) ?? null);
            }}
            title="Meter the focus point and set ND / ISO / compensation for a normal exposure"
          >
            Auto ND / ISO
          </Button>
        </div>
        {opt.warnings.map((w) => (
          <div
            key={w}
            className="rounded bg-amber-500/10 px-2 py-1 text-[10px] text-amber-300"
          >
            {w}
          </div>
        ))}
      </Section>

      <Section title="Lens effects" defaultOpen={false}>
        <Toggle
          label="Depth of field"
          checked={d.optics.dof}
          onChange={(v) => set((x) => void (x.optics.dof = v))}
        />
        <Row label="Bokeh quality">
          <Select
            value={d.optics.bokehQuality}
            onChange={(v) => set((x) => void (x.optics.bokehQuality = v))}
            options={[
              { value: "low", label: "Fast" },
              { value: "high", label: "High (more rings)" },
            ]}
          />
        </Row>
        <Row
          label="Focus breathing"
          hint="Change of effective focal length when focusing close (0 = none)"
        >
          <Slider
            value={d.optics.breathing}
            min={0}
            max={1}
            onChange={(v) =>
              set((x) => void (x.optics.breathing = v), `br-${obj.id}`)
            }
          />
        </Row>
        <Row
          label="Distortion"
          hint="Barrel (+) / pincushion (−), screen-space approximation"
        >
          <Slider
            value={d.optics.distortion}
            min={-1}
            max={1}
            onChange={(v) =>
              set((x) => void (x.optics.distortion = v), `dist-${obj.id}`)
            }
          />
        </Row>
        <Row label="Vignetting">
          <Slider
            value={d.optics.vignetting}
            min={0}
            max={1}
            onChange={(v) =>
              set((x) => void (x.optics.vignetting = v), `vig-${obj.id}`)
            }
          />
        </Row>
        <Row label="Chromatic ab.">
          <Slider
            value={d.optics.chromaticAberration}
            min={0}
            max={1}
            onChange={(v) =>
              set(
                (x) => void (x.optics.chromaticAberration = v),
                `ca-${obj.id}`,
              )
            }
          />
        </Row>
        <Toggle
          label="Lens flare (sun & bright lights)"
          checked={d.optics.lensFlare}
          onChange={(v) => set((x) => void (x.optics.lensFlare = v))}
        />
        <Row label="Anamorphic streak">
          <Slider
            value={d.optics.anamorphicStreaks}
            min={0}
            max={1}
            onChange={(v) =>
              set((x) => void (x.optics.anamorphicStreaks = v), `ana-${obj.id}`)
            }
          />
        </Row>
        <p className="text-[10px] leading-4 text-ink-400">
          Anamorphic simulation covers the squeezed gate, desqueeze, horizontal
          streaks and FOV. Oval bokeh and squeeze-specific distortion are not
          simulated.
        </p>
      </Section>

      <Section
        title="Post / look"
        defaultOpen={false}
        actions={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => set((x) => void (x.post = { ...DEFAULT_POST }))}
          >
            Reset
          </Button>
        }
      >
        <Row label="Look">
          <Select
            value={d.post.lookId}
            onChange={(v) =>
              set(
                (x) =>
                  void (x.post = applyLook(x.post as CameraData["post"], v)),
              )
            }
            options={[
              { value: "custom", label: "Custom" },
              ...LOOK_PRESETS.map((l) => ({ value: l.id, label: l.name })),
            ]}
          />
        </Row>
        <Row label="Tone mapping">
          <Select
            value={d.post.toneMapping}
            onChange={(v) => set((x) => void (x.post.toneMapping = v))}
            options={[
              { value: "aces2", label: "ACES 2" },
              { value: "aces", label: "ACES" },
              { value: "agx", label: "AgX" },
              { value: "filmic", label: "Filmic" },
              { value: "neutral", label: "Neutral" },
              { value: "linear", label: "Linear" },
            ]}
          />
        </Row>
        {(
          [
            ["bloom", "Bloom", 0, 0.5],
            ["bloomThreshold", "Bloom threshold", 0, 4],
            ["vignette", "Vignette", 0, 1],
            ["grain", "Grain", 0, 1],
            ["sharpen", "Sharpen", 0, 1],
            ["saturation", "Saturation", 0, 2],
            ["contrast", "Contrast", 0.5, 1.5],
            ["brightness", "Brightness", -1, 1],
            ["shadows", "Shadows", -1, 1],
            ["highlights", "Highlights", -1, 1],
            ["vibrance", "Vibrance", -1, 1],
          ] as const
        ).map(([k, label, min, max]) => (
          <Row key={k} label={label}>
            <Slider
              value={d.post[k]}
              min={min}
              max={max}
              onChange={(v) =>
                set((x) => {
                  x.post[k] = v;
                  x.post.lookId = "custom";
                }, `post-${k}-${obj.id}`)
              }
            />
          </Row>
        ))}
        <Row label="Tint">
          <ColorField
            value={d.post.tint}
            onChange={(v) =>
              set(
                (x) => void ((x.post.tint = v), (x.post.lookId = "custom")),
                `post-tint-${obj.id}`,
              )
            }
          />
        </Row>
        <Row label="LUT (.cube)">
          <Select
            value={d.post.lutAssetId ?? ""}
            onChange={(v) => set((x) => void (x.post.lutAssetId = v || null))}
            options={[
              {
                value: "",
                label: luts.length ? "None" : "None — import a .cube file",
              },
              ...luts.map((a) => ({ value: a.id, label: a.name })),
            ]}
          />
        </Row>
        {d.post.lutAssetId && (
          <Row label="LUT amount">
            <Slider
              value={d.post.lutIntensity ?? 1}
              min={0}
              max={1}
              onChange={(v) =>
                set((x) => void (x.post.lutIntensity = v), `post-lut-${obj.id}`)
              }
            />
          </Row>
        )}
        <p className="text-[10px] leading-4 text-ink-400">
          LUTs are applied after tone mapping, resampled to 16³: use
          display-referred (Rec.709 / sRGB in → out) LUTs. Log-to-display LUTs
          expect log footage and will look wrong here. Motion blur is not shown
          in real time; Render → Motion blur renders it from this camera's
          shutter.
        </p>
      </Section>

      <Section title="Rig & body" defaultOpen={false}>
        <Row label="Support">
          <Select
            value={d.rig}
            onChange={(v) =>
              set((x) => {
                x.rig = v;
                x.rigState = undefined; // a new support starts centred / at its default arm angle
              })
            }
            options={Object.entries(RIG_LABELS).map(([value, label]) => ({
              value: value as CameraData["rig"],
              label,
            }))}
          />
        </Row>
        <RigSettings obj={obj} set={set} />
        <Row
          label="Track target"
          hint="Camera keeps this object framed (operator follow)"
        >
          <ObjectPicker
            value={d.targetId}
            exclude={obj.id}
            onChange={(v) => set((x) => void (x.targetId = v))}
          />
        </Row>
        <Row label="Shake">
          <Slider
            value={d.shake}
            min={0}
            max={1}
            onChange={(v) => set((x) => void (x.shake = v), `shake-${obj.id}`)}
          />
        </Row>
        <Toggle
          label="Show camera model"
          checked={d.showBody}
          onChange={(v) => set((x) => void (x.showBody = v))}
        />
        <div className="grid grid-cols-2 gap-1 pt-1">
          {(
            Object.keys(d.accessories) as Array<keyof CameraData["accessories"]>
          ).map((k) => (
            <Toggle
              key={k}
              label={k
                .replace(/([A-Z])/g, " $1")
                .replace(/^./, (c) => c.toUpperCase())}
              checked={d.accessories[k]}
              onChange={(v) => set((x) => void (x.accessories[k] = v))}
            />
          ))}
        </div>
        <Row label="Helper colour">
          <ColorField
            value={d.color}
            onChange={(v) => set((x) => void (x.color = v), `ccol-${obj.id}`)}
          />
        </Row>
      </Section>
    </>
  );
}

// ─────────────────────────── light ───────────────────────────
function LightInspector({ obj }: { obj: ObjectOfKind<"light"> }) {
  const d = obj.data;
  const f = getFixture(d.fixtureId);
  const set = (recipe: (d: Draft<LightData>) => void, key?: string) =>
    upd<"light">(obj.id, recipe, key);
  const kOut = useHasKey(obj.id, "lightOutput");
  const kK = useHasKey(obj.id, "lightKelvin");
  const [r, g, b] = kelvinToRgb(d.kelvin);
  const directional = d.type === "directional";
  return (
    <>
      <Section title="Light">
        <Row label="Fixture">
          <Select
            value={d.fixtureId}
            onChange={(v) => {
              const nf = getFixture(v);
              const def = defaultLightData(v);
              set((x) => {
                x.fixtureId = v;
                x.type = nf.lightType;
                x.output = nf.classOutputCd;
                x.outerCone = def.outerCone;
                x.innerCone = def.innerCone;
                x.kelvin = nf.defaultKelvin;
                x.sizeM = nf.sizeM;
                x.softness = nf.softness;
                // shape and effect come with the fixture; a colour-only fixture starts in RGB
                x.led = def.led ?? null;
                if (nf.fx) x.fx = def.fx;
                else if (
                  x.fx &&
                  !nf.rgb &&
                  ["rainbow", "cycle", "flash", "gradient"].includes(x.fx.mode)
                )
                  x.fx = null;
                if (nf.color) {
                  x.useKelvin = false;
                  x.color = nf.color;
                } else if (!nf.rgb) x.useKelvin = true;
              });
            }}
            options={FIXTURES.map((x) => {
              const cat = FIXTURE_CATEGORIES.find(
                (c) => c.id === x.category,
              )!.label;
              return {
                value: x.id,
                label: x.name,
                group:
                  x.category === "studio"
                    ? `${cat} · ${x.manufacturer ?? "Generic"}`
                    : `LED & RGB · ${cat}`,
              };
            })}
          />
        </Row>
        {f.productUrl && (
          <div className="pl-[104px]">
            <a
              className="text-[10px] text-cyan hover:underline"
              href={f.productUrl}
              target="_blank"
              rel="noreferrer noopener"
            >
              Manufacturer product page
            </a>
          </div>
        )}
        <Row label="Type">
          <Select
            value={d.type}
            onChange={(v) => set((x) => void (x.type = v))}
            options={[
              { value: "spot", label: "Spot" },
              { value: "point", label: "Point / omni" },
              { value: "area", label: "Area (soft spot)" },
              { value: "directional", label: "Directional (sun)" },
            ]}
          />
        </Row>
        <Row
          label={directional ? "Illuminance" : "Intensity"}
          hint={
            directional
              ? "Lux on a surface facing the light"
              : "Candela on axis (generic class value, not manufacturer photometrics)"
          }
        >
          <div className="flex items-center gap-1">
            <NumberField
              value={d.output}
              min={0}
              step={directional ? 1000 : 100}
              precision={0}
              unit={directional ? "lx" : "cd"}
              onChange={(v) =>
                set((x) => void (x.output = Math.max(0, v)), `lout-${obj.id}`)
              }
            />
            <KeyButton
              active={kOut.onFrame}
              onClick={() =>
                keyProperty(obj.id, "lightOutput", d.output * d.dimmer)
              }
            />
          </div>
        </Row>
        <Row
          label="Dimmer"
          hint="Intensity / brightness of the light (I in HSI)"
        >
          <Slider
            value={d.dimmer}
            min={0}
            max={1}
            unit=""
            onChange={(v) => set((x) => void (x.dimmer = v), `dim-${obj.id}`)}
          />
        </Row>
        {!directional && (
          <div className="pl-[104px] text-[10px] text-ink-400">
            ≈ {Math.round((d.output * d.dimmer) / 4)} lx at 2 m ·{" "}
            {Math.round((d.output * d.dimmer) / 9)} lx at 3 m (inverse square)
          </div>
        )}
        <Row label="Colour mode">
          <Select
            value={d.useKelvin ? "k" : "rgb"}
            onChange={(v) => set((x) => void (x.useKelvin = v === "k"))}
            options={[
              { value: "k", label: "Kelvin" },
              { value: "rgb", label: f.rgb ? "RGB" : "RGB (gel)" },
            ]}
          />
        </Row>
        {d.useKelvin ? (
          <>
            <Row label="Temperature">
              <div className="flex items-center gap-1">
                <span
                  className="h-4 w-4 shrink-0 rounded"
                  style={{
                    background: `rgb(${r * 255},${g * 255},${b * 255})`,
                  }}
                />
                <Slider
                  value={d.kelvin}
                  min={f.kelvinRange?.[0] ?? 1800}
                  max={f.kelvinRange?.[1] ?? 10000}
                  step={50}
                  precision={0}
                  unit="K"
                  onChange={(v) =>
                    set((x) => void (x.kelvin = v), `lk-${obj.id}`)
                  }
                />
                <KeyButton
                  active={kK.onFrame}
                  onClick={() => keyProperty(obj.id, "lightKelvin", d.kelvin)}
                />
              </div>
            </Row>
            <div className="flex flex-wrap gap-1 pl-[104px]">
              {KELVIN_PRESETS.map((k) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => set((x) => void (x.kelvin = k))}
                  className={cx(
                    "rounded px-1.5 py-0.5 text-[10px]",
                    d.kelvin === k
                      ? "bg-accent text-ink-950"
                      : "bg-ink-800 text-ink-300 hover:bg-ink-700",
                  )}
                >
                  {k}
                </button>
              ))}
            </div>
          </>
        ) : (
          <LedColourControls obj={obj} set={set} />
        )}
        {(d.type === "spot" || d.type === "area") && (
          <>
            <Row label="Beam angle">
              <Slider
                value={d.outerCone}
                min={1}
                max={170}
                step={1}
                precision={0}
                unit="°"
                onChange={(v) =>
                  set(
                    (x) =>
                      void ((x.outerCone = v),
                      (x.innerCone = Math.min(x.innerCone, v))),
                    `lo-${obj.id}`,
                  )
                }
              />
            </Row>
            <Row label="Hot spot">
              <Slider
                value={d.innerCone}
                min={0}
                max={d.outerCone}
                step={1}
                precision={0}
                unit="°"
                onChange={(v) =>
                  set((x) => void (x.innerCone = v), `li-${obj.id}`)
                }
              />
            </Row>
          </>
        )}
        {!directional && (
          <Row label="Range">
            <Slider
              value={d.range}
              min={1}
              max={100}
              step={0.5}
              unit="m"
              onChange={(v) => set((x) => void (x.range = v), `lr-${obj.id}`)}
            />
          </Row>
        )}
      </Section>
      <LedStripSection obj={obj} set={set} />
      {!directional && <LedEffectSection obj={obj} set={set} />}
      <AimSection obj={obj} />
      <Section title="Shadows & softness" defaultOpen={false}>
        <Toggle
          label="Cast shadows"
          checked={d.castShadows}
          onChange={(v) => set((x) => void (x.castShadows = v))}
        />
        <Row label="Resolution">
          <Select
            value={d.shadowResolution}
            onChange={(v) => set((x) => void (x.shadowResolution = Number(v)))}
            options={[512, 1024, 2048, 4096].map((n) => ({
              value: n,
              label: String(n),
            }))}
          />
        </Row>
        <Row
          label="Softness"
          hint="Above ~0.55 uses soft (PCSS) shadows sized from the emitter"
        >
          <Slider
            value={d.softness}
            min={0}
            max={1}
            onChange={(v) => set((x) => void (x.softness = v), `ls-${obj.id}`)}
          />
        </Row>
        <Row label="Emitter size">
          <Slider
            value={d.sizeM}
            min={0.02}
            max={3}
            step={0.01}
            unit="m"
            onChange={(v) => set((x) => void (x.sizeM = v), `lsz-${obj.id}`)}
          />
        </Row>
        <Row label="Shadow bias">
          <Slider
            value={d.shadowBias}
            min={0}
            max={0.5}
            step={0.005}
            precision={3}
            onChange={(v) =>
              set((x) => void (x.shadowBias = v), `lsb-${obj.id}`)
            }
          />
        </Row>
        <Row label="Falloff">
          <Select
            value={d.falloff}
            onChange={(v) => set((x) => void (x.falloff = v))}
            options={[
              { value: "inverse-squared", label: "Inverse square (physical)" },
              { value: "linear", label: "Linear (stylised)" },
            ]}
          />
        </Row>
        <Toggle
          label="Show fixture model"
          checked={d.showFixture}
          onChange={(v) => set((x) => void (x.showFixture = v))}
        />
        <p className="text-[10px] leading-4 text-ink-400">
          Real-time direct lighting with shadows. Bounce light / global
          illumination is approximated by ambient and sky lighting only.
        </p>
      </Section>
    </>
  );
}

// ─────────────────────────── character ───────────────────────────
/** Character controller: drive the character with WASD / joystick / gamepad and record the walk. */
function DriveSection({ id }: { id: string }) {
  const drive = useEditor((s) => s.drive);
  const hasGait = useEditor((s) =>
    s
      .scene()
      .timeline.tracks.some((t) => t.targetId === id && t.property === "gait"),
  );
  const driving = drive?.id === id;
  const setDrive = (v: { id: string; recording: boolean } | null) =>
    useEditor.setState({ drive: v });
  return (
    <Section title="Drive (character controller)" defaultOpen={driving}>
      <div className="flex flex-wrap gap-1 px-3 pb-2" data-testid="drive">
        <Button
          size="sm"
          variant={driving && !drive?.recording ? "primary" : "default"}
          onClick={() => setDrive(driving ? null : { id, recording: false })}
        >
          {driving ? "Stop driving" : "Drive"}
        </Button>
        <Button
          size="sm"
          variant={driving && drive?.recording ? "danger" : "default"}
          onClick={() =>
            setDrive(
              driving && drive?.recording
                ? { id, recording: false }
                : { id, recording: true },
            )
          }
        >
          {driving && drive?.recording ? "Stop recording" : "Record walk"}
        </Button>
      </div>
      <p className="px-3 pb-2 text-[10px] leading-4 text-ink-400">
        WASD / arrows, the left joystick or a gamepad stick walk the character
        relative to the view; Shift runs, Ctrl creeps. It collides with walls,
        objects and other characters, steps up kerbs up to 35 cm, follows the
        terrain and falls off edges. The editor camera follows.{" "}
        <b>Record walk</b> plays the timeline from the playhead and writes
        transform and gait keys (idle / walk / run blended by speed) until you
        stop or playback ends.
        {hasGait &&
          " This character has a gait track: it overrides the clip below while the track has keys."}
      </p>
    </Section>
  );
}

function CharacterInspector({ obj }: { obj: ObjectOfKind<"character"> }) {
  const d = obj.data;
  const set = (recipe: (d: Draft<CharacterData>) => void, key?: string) =>
    upd<"character">(obj.id, recipe, key);
  const [joint, setJoint] = useState<string>("head");
  const pose = d.pose[joint] ?? [0, 0, 0];
  return (
    <>
      <DriveSection id={obj.id} />
      <Section title="Character">
        <Row label="Preset">
          <Select
            value={d.preset}
            onChange={(v) =>
              set((x) => {
                const n = characterData(v, {
                  clip: x.clip,
                  lookAtId: x.lookAtId,
                });
                Object.assign(x, n);
              })
            }
            options={CHARACTER_PRESETS.map((c) => ({
              value: c.id,
              label: c.name,
            }))}
          />
        </Row>
        <Row label="Height">
          <Slider
            value={d.heightM}
            min={0.5}
            max={2.3}
            step={0.01}
            unit="m"
            onChange={(v) => set((x) => void (x.heightM = v), `ch-h-${obj.id}`)}
          />
        </Row>
        <Row label="Build">
          <Slider
            value={d.build}
            min={0.6}
            max={1.6}
            step={0.01}
            onChange={(v) => set((x) => void (x.build = v), `ch-b-${obj.id}`)}
          />
        </Row>
        <Row label="Skin">
          <div className="flex flex-wrap items-center gap-1">
            {SKIN_TONES.map((t) => (
              <button
                key={t}
                type="button"
                aria-label={`Skin tone ${t}`}
                onClick={() => set((x) => void (x.skinTone = t))}
                className={cx(
                  "h-5 w-5 rounded-full border",
                  d.skinTone === t ? "border-accent" : "border-ink-600",
                )}
                style={{ background: t }}
              />
            ))}
            <ColorField
              value={d.skinTone}
              onChange={(v) =>
                set((x) => void (x.skinTone = v), `ch-sk-${obj.id}`)
              }
            />
          </div>
        </Row>
        {(["top", "bottom", "shoes", "hair", "accent"] as const).map((k) => (
          <Row key={k} label={k[0].toUpperCase() + k.slice(1)}>
            <ColorField
              value={d.colors[k]}
              onChange={(v) =>
                set((x) => void (x.colors[k] = v), `ch-c-${k}-${obj.id}`)
              }
            />
          </Row>
        ))}
        <div className="text-[10px] text-ink-400">
          Preset: {getCharacterPreset(d.preset).name}
        </div>
      </Section>
      <Section title="Animation">
        <Row label="Clip">
          <Select
            value={d.clip}
            onChange={(v) =>
              set(
                (x) =>
                  void ((x.clip = v),
                  (x.rootMotion =
                    (ANIMATION_CLIPS.find((c) => c.id === v)?.speed ?? 0) > 0)),
              )
            }
            options={ANIMATION_CLIPS.map((c) => ({
              value: c.id,
              label: c.name,
            }))}
          />
        </Row>
        <Row label="Speed">
          <Slider
            value={d.clipSpeed}
            min={0}
            max={3}
            onChange={(v) =>
              set((x) => void (x.clipSpeed = v), `ch-sp-${obj.id}`)
            }
          />
        </Row>
        <Row label="Offset">
          <Slider
            value={d.clipOffset}
            min={0}
            max={5}
            step={0.01}
            unit="s"
            onChange={(v) =>
              set((x) => void (x.clipOffset = v), `ch-of-${obj.id}`)
            }
          />
        </Row>
        <Toggle
          label="Root motion (walk/run travel along facing on the timeline)"
          checked={d.rootMotion}
          onChange={(v) => set((x) => void (x.rootMotion = v))}
        />
        <p className="text-[10px] text-ink-400">
          Clips cross-fade (blend) when changed. Key the transform to block the
          character's path.
        </p>
      </Section>
      <Section title="Head, eyes & face">
        <Row label="Look at">
          <ObjectPicker
            value={d.lookAtId}
            exclude={obj.id}
            onChange={(v) => set((x) => void (x.lookAtId = v))}
          />
        </Row>
        <Row label="Head yaw">
          <Slider
            value={d.headYaw}
            min={-70}
            max={70}
            step={1}
            unit="°"
            onChange={(v) =>
              set((x) => void (x.headYaw = v), `ch-hy-${obj.id}`)
            }
          />
        </Row>
        <Row label="Head pitch">
          <Slider
            value={d.headPitch}
            min={-40}
            max={40}
            step={1}
            unit="°"
            onChange={(v) =>
              set((x) => void (x.headPitch = v), `ch-hp-${obj.id}`)
            }
          />
        </Row>
        <Row label="Expression">
          <Select
            value={d.expression}
            onChange={(v) => set((x) => void (x.expression = v))}
            options={(
              [
                "neutral",
                "happy",
                "sad",
                "angry",
                "surprised",
                "talking",
              ] as const
            ).map((e) => ({
              value: e,
              label: e[0].toUpperCase() + e.slice(1),
            }))}
          />
        </Row>
      </Section>
      <Section
        title="Pose (manual)"
        defaultOpen={false}
        actions={
          <Button
            size="sm"
            variant="ghost"
            onClick={() => set((x) => void (x.pose = {}))}
          >
            Reset
          </Button>
        }
      >
        <Row label="Joint">
          <Select
            value={joint}
            onChange={setJoint}
            options={JOINTS.map((j) => ({
              value: j,
              label: `${JOINT_LABELS[j]}${d.pose[j] ? " •" : ""}`,
            }))}
          />
        </Row>
        <Row label="Rotation °">
          <Vec3Field
            value={pose as Vec3T}
            step={1}
            precision={0}
            onChange={(v) =>
              set((x) => void (x.pose[joint] = v), `ch-pose-${joint}-${obj.id}`)
            }
          />
        </Row>
        <p className="text-[10px] text-ink-400">
          Offsets are added on top of the clip. Use the “Custom Pose” clip for a
          static pose.
        </p>
      </Section>
    </>
  );
}

// ─────────────────────────── others ───────────────────────────
function PropInspector({ obj }: { obj: ObjectOfKind<"prop"> }) {
  return (
    <>
      <Section title="Prop">
        <Row label="Tint">
          <div className="flex items-center gap-1">
            <Toggle
              checked={obj.data.color !== null}
              onChange={(v) =>
                upd<"prop">(
                  obj.id,
                  (d) => void (d.color = v ? "#8a8a8a" : null),
                )
              }
            />
            {obj.data.color && (
              <ColorField
                value={obj.data.color}
                onChange={(v) =>
                  upd<"prop">(
                    obj.id,
                    (d) => void (d.color = v),
                    `prop-col-${obj.id}`,
                  )
                }
              />
            )}
          </div>
        </Row>
        <PhysicsRow
          selfId={obj.id}
          value={obj.data.physics}
          body={obj.data.body}
          onChange={(v) => upd<"prop">(obj.id, (d) => void (d.physics = v))}
          onBody={(r, key) =>
            upd<"prop">(
              obj.id,
              (d) => r((d.body ??= {})),
              key ? `body-${key}-${obj.id}` : undefined,
            )
          }
        />
      </Section>
      <MaterialEditor
        value={obj.data.material}
        fallbackColor={obj.data.color ?? "#9a9a9a"}
        onChange={(m, key) =>
          upd<"prop">(
            obj.id,
            (d) => void (d.material = m),
            key ? `${key}-${obj.id}` : undefined,
          )
        }
      />
    </>
  );
}

function PhysicsRow({
  value,
  onChange,
  body,
  onBody,
  selfId,
}: {
  value: PhysicsMode;
  onChange: (v: PhysicsMode) => void;
  body?: PhysicsBody;
  onBody: (recipe: (b: PhysicsBody) => void, key?: string) => void;
  selfId: string;
}) {
  const b = { ...DEFAULT_BODY, ...(body ?? {}) };
  const objects = useEditor((s) => s.scene().objects);
  const partners = useMemo(
    () =>
      Object.values(objects)
        .filter(
          (o) =>
            o.id !== selfId &&
            (o.kind === "prop" ||
              o.kind === "model" ||
              o.kind === "character" ||
              o.kind === "group"),
        )
        .map((o) => ({ value: o.id, label: o.name })),
    [objects, selfId],
  );
  return (
    <>
      <Row
        label="Physics"
        hint="Timeline menu → Simulate physics runs Bullet (Ammo.js) rigid bodies and bakes keyframes from the playhead. Static objects and characters are colliders."
      >
        <Select
          value={value}
          onChange={onChange}
          options={[
            { value: "none", label: "None" },
            { value: "static", label: "Static collider" },
            { value: "dynamic", label: "Dynamic rigid body" },
            { value: "trigger", label: "Trigger zone (marker)" },
          ]}
        />
      </Row>
      {value === "trigger" && (
        <p className="px-3 pb-2 text-[10px] leading-4 text-ink-400">
          Simulate physics drops a timeline marker the first time each dynamic
          body's centre enters this object's bounds (cue sound, a cut or an
          effect). It does not collide.
        </p>
      )}
      {(value === "dynamic" || value === "static") && (
        <Row
          label="Shape"
          hint="Collider fitted to the object's unrotated bounds. Convex hull wraps the mesh vertices (no hollows)."
        >
          <Select<PhysicsShape>
            value={b.shape}
            onChange={(v) => onBody((x) => void (x.shape = v))}
            options={[
              { value: "box", label: "Box" },
              { value: "sphere", label: "Sphere" },
              { value: "cylinder", label: "Cylinder (upright)" },
              { value: "capsule", label: "Capsule (upright)" },
              { value: "hull", label: "Convex hull of mesh" },
            ]}
          />
        </Row>
      )}
      {value === "dynamic" && (
        <>
          <Row
            label="Mass"
            hint="Empty / 0 = estimated from the bounding box (400 kg/m³)"
          >
            <NumberField
              value={b.mass ?? 0}
              min={0}
              step={0.5}
              precision={1}
              unit="kg"
              onChange={(v) =>
                onBody((x) => void (x.mass = v > 0 ? v : null), "mass")
              }
            />
          </Row>
          <Row label="Friction">
            <Slider
              value={b.friction}
              min={0}
              max={1.2}
              step={0.05}
              onChange={(v) => onBody((x) => void (x.friction = v), "friction")}
            />
          </Row>
          <Row label="Bounciness">
            <Slider
              value={b.bounciness}
              min={0}
              max={0.95}
              step={0.05}
              onChange={(v) => onBody((x) => void (x.bounciness = v), "bounce")}
            />
          </Row>
          <Row
            label="Launch velocity"
            hint="Initial velocity in metres per second (world X, Y, Z): throw, push or slide"
          >
            <Vec3Field
              value={b.velocity}
              step={0.1}
              precision={2}
              onChange={(v) => onBody((x) => void (x.velocity = v), "vel")}
            />
          </Row>
          <Row
            label="Spin"
            hint="Initial angular velocity, radians per second around world X, Y, Z"
          >
            <Vec3Field
              value={b.spin}
              step={0.1}
              precision={2}
              onChange={(v) => onBody((x) => void (x.spin = v), "spin")}
            />
          </Row>
          <Row
            label="Joint"
            hint="Hang: ball joint at the top centre (pendulum, hanging lamp). Hinge: vertical hinge on the object's left edge (door). Link: ball joint to another object, midway between their centres (chain, trailer). Weld: rigidly fixed to another object. Give it a launch velocity to start a swing."
          >
            <Select
              value={b.joint}
              onChange={(v) => onBody((x) => void (x.joint = v))}
              options={[
                { value: "none", label: "None (free body)" },
                { value: "hang", label: "Hang (ball joint at top)" },
                { value: "hinge", label: "Hinge (vertical, left edge)" },
                { value: "link", label: "Link to object (ball joint)" },
                { value: "weld", label: "Weld to object" },
              ]}
            />
          </Row>
          {(b.joint === "link" || b.joint === "weld") && (
            <Row label="Joined to">
              <Select
                value={b.jointTo ?? ""}
                onChange={(v) => onBody((x) => void (x.jointTo = v || null))}
                options={[{ value: "", label: "Choose object…" }, ...partners]}
              />
            </Row>
          )}
        </>
      )}
    </>
  );
}

function ModelInspector({ obj }: { obj: ObjectOfKind<"model"> }) {
  const asset = useEditor((s) =>
    s.project.assets.find((a) => a.id === obj.data.assetId),
  );
  return (
    <>
      <Section title="Imported model">
        {asset ? (
          <div className="space-y-1 text-[11px]">
            <div className="font-medium">{asset.name}</div>
            <div className="text-ink-400">
              {asset.fileName} · {(asset.size / 1048576).toFixed(1)} MB
            </div>
            {asset.stats && (
              <div className="text-ink-400">
                {asset.stats.triangles?.toLocaleString() ?? "?"} triangles ·{" "}
                {asset.stats.meshes ?? "?"} meshes ·{" "}
                {asset.stats.materials ?? "?"} materials
              </div>
            )}
            <LicenseInfo license={asset.license} />
          </div>
        ) : (
          <div className="text-[11px] text-amber-300">
            Asset missing from the project.
          </div>
        )}
        {!!asset?.stats?.animations?.length && (
          <Row label="Animation">
            <Select
              value={obj.data.clip ?? ""}
              onChange={(v) =>
                upd<"model">(obj.id, (d) => void (d.clip = v || null))
              }
              options={[
                { value: "", label: "None" },
                ...asset.stats.animations.map((a) => ({ value: a, label: a })),
              ]}
            />
          </Row>
        )}
        <PhysicsRow
          selfId={obj.id}
          value={obj.data.physics}
          body={obj.data.body}
          onChange={(v) => upd<"model">(obj.id, (d) => void (d.physics = v))}
          onBody={(r, key) =>
            upd<"model">(
              obj.id,
              (d) => r((d.body ??= {})),
              key ? `body-${key}-${obj.id}` : undefined,
            )
          }
        />
      </Section>
      <MaterialEditor
        value={obj.data.material}
        fallbackColor="#bfbfbf"
        onChange={(m, key) =>
          upd<"model">(
            obj.id,
            (d) => void (d.material = m),
            key ? `${key}-${obj.id}` : undefined,
          )
        }
      />
    </>
  );
}

export function LicenseInfo({
  license,
}: {
  license: {
    name: string;
    url: string | null;
    author: string | null;
    sourceUrl: string | null;
    attributionRequired: boolean;
    commercialUse: boolean | null;
  };
}) {
  return (
    <div className="rounded border border-ink-700 bg-ink-900 p-1.5 text-[10px] leading-4">
      <div>
        License:{" "}
        {license.url ? (
          <a
            className="text-cyan hover:underline"
            href={license.url}
            target="_blank"
            rel="noreferrer noopener"
          >
            {license.name}
          </a>
        ) : (
          license.name
        )}
      </div>
      {license.author && <div>Author: {license.author}</div>}
      {license.sourceUrl && (
        <a
          className="text-cyan hover:underline"
          href={license.sourceUrl}
          target="_blank"
          rel="noreferrer noopener"
        >
          Source page
        </a>
      )}
      <div className="flex gap-1 pt-0.5">
        {license.attributionRequired && (
          <Badge tone="warn">Attribution required</Badge>
        )}
        {license.commercialUse === true && (
          <Badge tone="ok">Commercial use OK</Badge>
        )}
        {license.commercialUse === false && (
          <Badge tone="warn">Non-commercial</Badge>
        )}
      </div>
    </div>
  );
}

function SplatInspector({ obj }: { obj: ObjectOfKind<"splat"> }) {
  const asset = useEditor((s) =>
    s.project.assets.find((a) => a.id === obj.data.assetId),
  );
  return (
    <Section title="Gaussian splat">
      <div className="text-[11px]">{asset?.name ?? "Missing asset"}</div>
      {asset && <LicenseInfo license={asset.license} />}
      <p className="text-[10px] text-ink-400">
        Splats are rendered by the engine's gsplat renderer; they are not lit by
        scene lights and do not cast shadows.
      </p>
    </Section>
  );
}

const ENV_ROLE_LABELS: Record<string, string> = {
  floor: "Floors",
  wall: "Walls",
  ceiling: "Ceilings",
  door: "Doors",
  window: "Windows",
  stairs: "Stairs",
  architecture: "Structure",
  furniture: "Furniture",
  prop: "Props",
};

/** Imported environment (group with data.env): source, scale, ground, collision, locking, parts by role. */
function EnvironmentSection({ obj }: { obj: ObjectOfKind<"group"> }) {
  const env = obj.data.env!;
  const scene = useScene();
  const asset = useEditor((s) =>
    s.project.assets.find((a) => a.id === env.assetId),
  );
  const parts = useMemo(() => {
    const inEnv = (o: SceneObject) => {
      for (let p = o.parentId; p; p = scene.objects[p]?.parentId ?? null)
        if (p === obj.id) return true;
      return false;
    };
    return Object.values(scene.objects).filter(
      (o) => o.kind === "model" && inEnv(o),
    ) as Array<ObjectOfKind<"model">>;
  }, [scene.objects, obj.id]);
  const byRole = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const p of parts) {
      const r = p.data.role ?? "prop";
      m.set(r, [...(m.get(r) ?? []), p.id]);
    }
    return m;
  }, [parts]);
  const s = obj.transform.scale[0];
  // the glTF point (centre x/z, ground y) sits at this world point: rescaling keeps it in place
  const anchor: Vec3T = [
    obj.transform.position[0] + env.center[0] * s,
    obj.transform.position[1] + env.ground * s,
    obj.transform.position[2] + env.center[1] * s,
  ];
  const place = (scale: number, anchorY = anchor[1]) =>
    S().setTransform(obj.id, {
      ...obj.transform,
      scale: [scale, scale, scale],
      position: [
        anchor[0] - env.center[0] * scale,
        anchorY - env.ground * scale,
        anchor[2] - env.center[1] * scale,
      ],
    });
  const isArch = (p: ObjectOfKind<"model">) =>
    [
      "floor",
      "wall",
      "ceiling",
      "door",
      "window",
      "stairs",
      "architecture",
    ].includes(p.data.role ?? "");
  const archLocked =
    parts.some(isArch) && parts.filter(isArch).every((p) => p.locked);
  const nav = env.navBounds;
  return (
    <Section title="Environment">
      <div className="space-y-1 text-[11px]">
        <div className="font-medium">
          {asset?.name ?? "Source asset missing"}
        </div>
        <div className="text-ink-400">
          {parts.length} part(s) · imported as {env.preset}
          {nav
            ? ` · floor ${((nav.max[0] - nav.min[0]) * s).toFixed(1)} × ${((nav.max[1] - nav.min[1]) * s).toFixed(1)} m`
            : ""}
        </div>
        {asset && <LicenseInfo license={asset.license} />}
      </div>
      <Row
        label="Scale"
        hint={`glTF units → metres (imported at ${env.unitScale})`}
      >
        <NumberField
          value={s}
          step={0.01}
          min={0.0001}
          precision={4}
          onChange={(v) => v > 0 && place(v)}
        />
      </Row>
      <div className="flex flex-wrap gap-1">
        <Button
          size="sm"
          onClick={() => place(s, 0)}
          title="Move the environment so its floor is at 0 m"
        >
          Floor to 0 m
        </Button>
        <Button
          size="sm"
          onClick={() => place(env.unitScale)}
          title="Back to the scale detected on import"
        >
          Reset scale
        </Button>
        <Button
          size="sm"
          onClick={() => S().select([obj.id])}
          title="Select the whole environment (move it as one)"
        >
          Select all
        </Button>
      </div>
      <Row
        label="Collision"
        hint="Parts block walk / fly and physics (floors and wide walls stay snap-only surfaces)"
      >
        <Toggle
          checked={env.collision}
          onChange={(v) =>
            S().mutateScene((sc) => {
              const g = sc.objects[obj.id] as ObjectOfKind<"group">;
              if (g.data.env) g.data.env.collision = v;
              for (const p of parts)
                (sc.objects[p.id] as ObjectOfKind<"model">).data.physics = v
                  ? "static"
                  : "none";
            })
          }
        />
      </Row>
      <Row
        label="Lock structure"
        hint="Floors, walls, ceilings, doors, windows, stairs"
      >
        <Toggle
          checked={archLocked}
          onChange={(v) =>
            S().mutateScene((sc) => {
              for (const p of parts) if (isArch(p)) sc.objects[p.id].locked = v;
            })
          }
        />
      </Row>
      <div className="text-[10px] text-ink-400">Select parts by type</div>
      <div className="flex flex-wrap gap-1">
        {[...byRole].map(([role, ids]) => (
          <Button
            key={role}
            size="sm"
            onClick={() =>
              S().select(ids.filter((id) => !scene.objects[id]?.locked))
            }
            title={
              ids.some((id) => scene.objects[id]?.locked)
                ? "Locked parts are skipped — unlock the structure first"
                : undefined
            }
          >
            {ENV_ROLE_LABELS[role] ?? role} {ids.length}
          </Button>
        ))}
      </div>
    </Section>
  );
}

function GroupInspector({ obj }: { obj: ObjectOfKind<"group"> }) {
  const scene = useScene();
  const children = Object.values(scene.objects).filter(
    (o) => o.parentId === obj.id,
  );
  return (
    <>
      {obj.data.env && <EnvironmentSection obj={obj} />}
      <Section title="Group">
        <div className="text-[11px] text-ink-300">
          {children.length} children
        </div>
        <div className="flex gap-1">
          <Button
            size="sm"
            onClick={() => S().select(children.map((c) => c.id))}
          >
            Select children
          </Button>
          <Button size="sm" onClick={() => S().ungroup(obj.id)}>
            Ungroup
          </Button>
        </div>
      </Section>
    </>
  );
}

function SceneInspector() {
  const scene = useScene();
  const project = useEditor((s) => s.project);
  const tl = scene.timeline;
  const m = (recipe: (s: Draft<typeof scene>) => void, key?: string) =>
    S().mutateScene(recipe, { key });
  return (
    <>
      <Section title="Project & scene">
        <Row label="Project">
          <TextField
            value={project.name}
            onChange={(v) => S().renameProject(v)}
          />
        </Row>
        <Row label="Scene">
          <TextField
            value={scene.name}
            onChange={(v) => S().renameScene(scene.id, v)}
          />
        </Row>
        <Row label="Active camera">
          <ObjectPicker
            value={scene.activeCameraId}
            kinds={["camera"]}
            onChange={(v) => S().setActiveCamera(v)}
          />
        </Row>
        <Row label="Timeline fps">
          <Select
            value={tl.fps}
            onChange={(v) => m((s) => void (s.timeline.fps = Number(v)))}
            options={[23.976, 24, 25, 30, 48, 50, 60].map((f) => ({
              value: f,
              label: String(f),
            }))}
          />
        </Row>
        <Row label="Duration">
          <NumberField
            value={tl.durationFrames / tl.fps}
            step={0.5}
            unit="s"
            onChange={(v) =>
              m(
                (s) =>
                  void (s.timeline.durationFrames = Math.max(
                    1,
                    Math.round(v * s.timeline.fps),
                  )),
                "tl-dur",
              )
            }
          />
        </Row>
        <p className="text-[10px] text-ink-400">
          Nothing selected — click an object in the viewport or hierarchy to
          edit it.
        </p>
      </Section>
      <EnvironmentEditor />
    </>
  );
}

export function Inspector() {
  const sel = useEditor((s) => s.selection);
  const scene = useScene();
  const objs = sel.map((id) => scene.objects[id]).filter(Boolean);
  if (!objs.length) return <SceneInspector />;
  if (objs.length > 1)
    return (
      <Section title={`${objs.length} objects selected`}>
        <div className="flex flex-wrap gap-1">
          <Button size="sm" onClick={() => S().groupObjects(sel)}>
            Group (Ctrl+G)
          </Button>
          <Button size="sm" onClick={() => keySelection()}>
            Key transforms
          </Button>
        </div>
        <ul className="text-[11px] text-ink-300">
          {objs.map((o) => (
            <li key={o.id}>{o.name}</li>
          ))}
        </ul>
      </Section>
    );
  const obj = objs[0];
  return (
    <div>
      <CommonSection obj={obj} />
      {obj.kind === "camera" && <CameraInspector obj={obj} />}
      {obj.kind === "light" && <LightInspector obj={obj} />}
      {obj.kind === "character" && <CharacterInspector obj={obj} />}
      {obj.kind === "prop" && <PropInspector obj={obj} />}
      {obj.kind === "model" && <ModelInspector obj={obj} />}
      {obj.kind === "splat" && <SplatInspector obj={obj} />}
      {obj.kind === "group" && <GroupInspector obj={obj} />}
      {obj.kind !== "group" && <Empty>{null}</Empty>}
    </div>
  );
}
