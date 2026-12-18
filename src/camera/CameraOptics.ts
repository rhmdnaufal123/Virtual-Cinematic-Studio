import type { CameraData } from '@/project/types';
import { getCamera } from './CameraDatabase';
import { getLens } from './LensDatabase';
import {
  blurDiscMm,
  circleOfConfusion,
  computeGate,
  cropFactor,
  depthOfField,
  effectiveFocalLength,
  engineExposure,
  ev100,
  fieldOfView,
  parseAspect,
  shutterFromAngle,
  whiteBalanceGains,
  type DepthOfField,
  type FieldOfView,
  type Gate
} from './Optics';

/**
 * Everything the renderer needs to reproduce a cine camera: gate, field of view, exposure,
 * white balance and the depth-of-field parameters of the engine's DOF effect. Pure function of
 * the camera data so it can be unit-tested and shown in the inspector.
 */
export interface ResolvedOptics {
  bodyName: string;
  lensName: string;
  sensorW: number;
  sensorH: number;
  modeName: string;
  gate: Gate;
  squeeze: number;
  /** Focal length after focus breathing. */
  focalMm: number;
  fov: FieldOfView;
  crop: number;
  coc: number;
  dof: DepthOfField;
  shutterSeconds: number;
  ev100: number;
  exposure: number;
  wbGains: [number, number, number];
  /** Depth of field parameters mapped to the engine DofEffect. */
  engineDof: { focusDistance: number; focusRange: number; blurRadiusPx: number; nearBlur: boolean };
  /**
   * Thin-lens blur of the physical DOF effect: focus distance (m) and the blur-disc radius of a
   * point at infinity as a fraction of the gate height. A point at depth d has a CoC radius of
   * cocInfinity · (1 − focusM / d): negative in front of the focus plane, positive behind it.
   */
  physicalDof: { focusM: number; cocInfinity: number };
  /** Lens supports the requested aperture / focal etc. */
  warnings: string[];
}

export function resolveOptics(data: CameraData, imageWidthPx = 1920): ResolvedOptics {
  const body = getCamera(data.bodyId);
  const lens = getLens(data.lensId);
  const s = data.settings;
  const mode = body.sensorModes.find((m) => m.id === s.sensorModeId) ?? body.sensorModes[0];
  const sensorW = mode?.widthMm ?? body.sensorWidthMm;
  const sensorH = mode?.heightMm ?? body.sensorHeightMm;
  const squeeze = s.anamorphicSqueeze > 0 ? s.anamorphicSqueeze : lens.anamorphicSqueeze || 1;
  const gate = computeGate(sensorW, sensorH, parseAspect(s.aspectRatio), squeeze);
  const nominal = Math.min(lens.focalMaxMm, Math.max(lens.focalMinMm, s.focalLengthMm));
  const focalMm = effectiveFocalLength(nominal, s.focusDistanceM, data.optics.breathing);
  const fov = fieldOfView(gate, focalMm);
  const coc = circleOfConfusion(gate);
  const dof = depthOfField(nominal, s.aperture, s.focusDistanceM, coc);
  const shutterSeconds = s.shutterBySpeed ? s.shutterSpeed : shutterFromAngle(s.shutterAngle, s.fps);
  const ev = ev100(s.aperture, shutterSeconds, s.iso) + (s.ndStops ?? 0);
  const exposure = engineExposure(ev, s.exposureCompensation);
  const wbGains = whiteBalanceGains(s.whiteBalanceK, s.tint);

  // DOF mapping. The engine keeps a sharp zone of focusDistance ± focusRange/2 and ramps to the
  // maximum blur over another focusRange. We centre that zone on the thin-lens near/far limits
  // and size the maximum blur from the blur disc of a point at infinity, scaled to pixels.
  const far = Number.isFinite(dof.farM) ? dof.farM : Math.max(dof.nearM * 4, 2000);
  const focusRange = Math.max(0.01, Math.min(2000, far - dof.nearM));
  const focusDistance = dof.nearM + focusRange / 2;
  const discInfMm = blurDiscMm(nominal, s.aperture, s.focusDistanceM, 1e5);
  const blurRadiusPx = Math.max(0, Math.min(40, ((discInfMm / (gate.widthMm * squeeze)) * imageWidthPx) / 2));
  // physical CoC: f² / (N (s − f)) is the disc diameter at infinity on the sensor; the gate height
  // is unaffected by an anamorphic squeeze
  const focusMm = Math.max(s.focusDistanceM * 1000, nominal * 1.01);
  const cocInfinity = (nominal * nominal) / (s.aperture * (focusMm - nominal)) / 2 / gate.heightMm;

  const warnings: string[] = [];
  const maxT = lens.tStopMax ?? lens.fStopMax ?? 1;
  const minT = lens.tStopMin ?? lens.fStopMin ?? 32;
  if (s.aperture < maxT - 1e-3) warnings.push(`Aperture wider than lens maximum (${maxT}).`);
  if (s.aperture > minT + 1e-3) warnings.push(`Aperture beyond lens minimum (${minT}).`);
  if (lens.minFocusM && s.focusDistanceM < lens.minFocusM) warnings.push(`Focus closer than lens MOD (${lens.minFocusM} m).`);
  if (lens.imageCircleMm && Math.hypot(sensorW, sensorH) > lens.imageCircleMm + 0.5)
    warnings.push(`Sensor mode diagonal ${Math.hypot(sensorW, sensorH).toFixed(1)} mm exceeds lens image circle ${lens.imageCircleMm} mm (vignetting).`);
  if (body.maxFrameRate && s.fps > body.maxFrameRate) warnings.push(`${s.fps} fps exceeds the listed maximum for this body (${body.maxFrameRate}).`);

  return {
    bodyName: `${body.manufacturer} ${body.model}`,
    lensName: lens.productName,
    sensorW,
    sensorH,
    modeName: mode?.name ?? 'Full sensor',
    gate,
    squeeze,
    focalMm,
    fov,
    crop: cropFactor(gate.widthMm, gate.heightMm),
    coc,
    dof,
    shutterSeconds,
    ev100: ev,
    exposure,
    wbGains,
    engineDof: { focusDistance, focusRange, blurRadiusPx, nearBlur: true },
    physicalDof: { focusM: focusMm / 1000, cocInfinity },
    warnings
  };
}
