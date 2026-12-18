/**
 * Camera / lens optics maths (pure functions, unit-tested in tests/optics.test.ts).
 *
 * Conventions: lengths in millimetres unless suffixed `M` (metres); angles in degrees.
 */

export const FULL_FRAME_DIAGONAL_MM = Math.hypot(36, 24); // 43.27 mm

const RAD = 180 / Math.PI;

export function parseAspect(aspect: string): number {
  const m = aspect.trim().match(/^([\d.]+)\s*[:x/]\s*([\d.]+)$/);
  if (m) return parseFloat(m[1]) / parseFloat(m[2]);
  const n = parseFloat(aspect);
  return Number.isFinite(n) && n > 0 ? n : 16 / 9;
}

export interface Gate {
  /** Area of the sensor used for the delivery aspect (mm, squeezed / on-sensor). */
  widthMm: number;
  heightMm: number;
  /** Desqueezed delivery aspect ratio. */
  aspect: number;
  squeeze: number;
}

/**
 * Computes the recorded gate for a delivery aspect ratio on a sensor area, cropping either
 * width or height (camera "frame lines"). With an anamorphic squeeze the on-sensor image is
 * desqueezed horizontally by `squeeze`.
 */
export function computeGate(sensorW: number, sensorH: number, deliveryAspect: number, squeeze = 1): Gate {
  const desqueezedSensorAspect = (sensorW * squeeze) / sensorH;
  let w = sensorW;
  let h = sensorH;
  if (desqueezedSensorAspect > deliveryAspect) {
    // sensor wider than delivery → crop sides
    w = (deliveryAspect * sensorH) / squeeze;
  } else {
    // sensor taller → crop top/bottom
    h = (sensorW * squeeze) / deliveryAspect;
  }
  return { widthMm: w, heightMm: h, aspect: deliveryAspect, squeeze };
}

/**
 * Effective focal length after focusing (unit-focus thin-lens model) mixed with the nominal
 * focal by `breathing` (0 = fully compensated / no breathing, 1 = full thin-lens extension).
 */
export function effectiveFocalLength(focalMm: number, focusDistanceM: number, breathing: number): number {
  const s = Math.max(focusDistanceM * 1000, focalMm * 1.05);
  const v = 1 / (1 / focalMm - 1 / s); // image distance
  return focalMm + Math.max(0, Math.min(1, breathing)) * (v - focalMm);
}

export interface FieldOfView {
  horizontal: number;
  vertical: number;
  diagonal: number;
}

export function fieldOfView(gate: Gate, focalMm: number): FieldOfView {
  const w = gate.widthMm * gate.squeeze; // anamorphic: lens captures `squeeze` × wider field
  const h = gate.heightMm;
  return {
    horizontal: 2 * Math.atan(w / (2 * focalMm)) * RAD,
    vertical: 2 * Math.atan(h / (2 * focalMm)) * RAD,
    diagonal: 2 * Math.atan(Math.hypot(w, h) / (2 * focalMm)) * RAD
  };
}

export function cropFactor(sensorW: number, sensorH: number): number {
  return FULL_FRAME_DIAGONAL_MM / Math.hypot(sensorW, sensorH);
}

/** Circle of confusion (mm) using the common d/1500 convention for the gate diagonal. */
export function circleOfConfusion(gate: Gate): number {
  return Math.hypot(gate.widthMm, gate.heightMm) / 1500;
}

export interface DepthOfField {
  hyperfocalM: number;
  nearM: number;
  farM: number; // Infinity when beyond hyperfocal
  totalM: number;
}

/**
 * Thin-lens depth of field. `aperture` is the f-number; T-stops are used as an approximation
 * (a T-stop is the f-stop corrected for transmission, usually within ~1/3 stop).
 */
export function depthOfField(focalMm: number, aperture: number, focusDistanceM: number, cocMm: number): DepthOfField {
  const f = focalMm;
  const s = Math.max(focusDistanceM * 1000, f * 1.01);
  const H = (f * f) / (aperture * cocMm) + f;
  const near = (s * (H - f)) / (H + s - 2 * f);
  const far = s >= H ? Infinity : (s * (H - f)) / (H - s);
  return {
    hyperfocalM: H / 1000,
    nearM: near / 1000,
    farM: far / 1000,
    totalM: (far - near) / 1000
  };
}

/** Diameter (mm, on sensor) of the blur disc of a point at distance d when focused at s. */
export function blurDiscMm(focalMm: number, aperture: number, focusDistanceM: number, subjectDistanceM: number): number {
  const f = focalMm;
  const s = Math.max(focusDistanceM * 1000, f * 1.01);
  const d = Math.max(subjectDistanceM * 1000, f * 1.01);
  return ((f * f) / (aperture * (s - f))) * (Math.abs(d - s) / d);
}

/** Shutter time in seconds from shutter angle and frame rate. */
export function shutterFromAngle(angleDeg: number, fps: number): number {
  return angleDeg / 360 / fps;
}
export function angleFromShutter(seconds: number, fps: number): number {
  return seconds * fps * 360;
}

/** Exposure value normalised to ISO 100. */
export function ev100(aperture: number, shutterSeconds: number, iso: number): number {
  return Math.log2((aperture * aperture) / shutterSeconds) - Math.log2(iso / 100);
}

/**
 * Scene units → lux scale. A directional light of intensity 1 represents 50 000 lux, so a
 * sun of 2 units ≈ 100 000 lux (bright sunlight), matching the engine's dynamic sky which is
 * designed for "a sunny day at exposure 1".
 */
export const LUX_PER_UNIT = 50000;

/**
 * Engine exposure multiplier for a camera EV100 such that an 18% grey card lit at the incident
 * light-meter value (E = 2.5 · 2^EV100 lux, calibration constant C = 250) renders mid-grey.
 */
export function engineExposure(ev: number, compensationEv = 0): number {
  return (LUX_PER_UNIT / (2.5 * Math.pow(2, ev))) * Math.pow(2, compensationEv);
}

/** Illuminance (lux) a meter would want for correct exposure at this EV100. */
export function luxForEv(ev: number): number {
  return 2.5 * Math.pow(2, ev);
}

/** Lumens → candela for a cone of full beam angle θ (uniform intensity approximation). */
export function lumensToCandela(lumens: number, beamAngleDeg: number): number {
  const half = (beamAngleDeg / 2) * (Math.PI / 180);
  const solidAngle = 2 * Math.PI * (1 - Math.cos(half));
  return lumens / solidAngle;
}

/** Candela → engine intensity for punctual lights (inverse-square falloff). */
/**
 * Engine light intensity for a linear value in engine units. PlayCanvas treats an intensity
 * below 1 as gamma-encoded (it renders colour × intensity^2.2), above 1 as linear; photometric
 * values are linear, so values under 1 are encoded with the inverse curve. Without this every
 * light under 50 000 cd rendered too dark (a 300 cd LED strip ~460×, 40 000 cd ~25 %).
 */
export function toEngineIntensity(linear: number): number {
  const v = Math.max(0, linear);
  return v >= 1 ? v : Math.pow(v, 1 / 2.2);
}
/** Linear engine units from an engine light intensity (inverse of toEngineIntensity). */
export function fromEngineIntensity(intensity: number): number {
  const v = Math.max(0, intensity);
  return v >= 1 ? v : Math.pow(v, 2.2);
}
export function candelaToIntensity(cd: number): number {
  return toEngineIntensity(cd / LUX_PER_UNIT);
}
export function intensityToCandela(intensity: number): number {
  return fromEngineIntensity(intensity) * LUX_PER_UNIT;
}
export function luxToIntensity(lux: number): number {
  return toEngineIntensity(lux / LUX_PER_UNIT);
}

/**
 * Correlated colour temperature → linear-ish RGB (0..1), Tanner Helland's fit of the
 * Planckian locus (valid 1000K–40000K). Returned in sRGB space.
 */
export function kelvinToRgb(kelvin: number): [number, number, number] {
  const t = Math.min(40000, Math.max(1000, kelvin)) / 100;
  let r: number, g: number, b: number;
  if (t <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(t) - 161.1195681661;
    b = t <= 19 ? 0 : 138.5177312231 * Math.log(t - 10) - 305.0447927307;
  } else {
    r = 329.698727446 * Math.pow(t - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(t - 60, -0.0755148492);
    b = 255;
  }
  const c = (x: number) => Math.min(255, Math.max(0, x)) / 255;
  return [c(r), c(g), c(b)];
}

/**
 * White-balance multipliers that neutralise light of `cameraWbK` (a white surface lit by a
 * source of that temperature renders white). Normalised so the green channel is 1.
 * `tint` (−1..1) shifts green/magenta.
 */
export function whiteBalanceGains(cameraWbK: number, tint = 0): [number, number, number] {
  const [r, g, b] = kelvinToRgb(cameraWbK);
  const gr = g / r;
  const gb = g / b;
  const gg = 1 - tint * 0.15;
  const m = Math.max(gr, gg, gb);
  return [gr / m, gg / m, gb / m];
}

/** Standard full-stop / third-stop scales used for UI snapping. */
export const T_STOPS = [1, 1.1, 1.3, 1.4, 1.6, 1.8, 2, 2.2, 2.5, 2.8, 3.2, 3.5, 4, 4.5, 5, 5.6, 6.3, 7.1, 8, 9, 10, 11, 13, 14, 16, 18, 20, 22, 32];
export const ISO_VALUES = [50, 64, 80, 100, 125, 160, 200, 250, 320, 400, 500, 640, 800, 1000, 1280, 1600, 2000, 2500, 3200, 4000, 5000, 6400, 8000, 10000, 12800, 25600, 51200];
export const SHUTTER_ANGLES = [11.25, 22.5, 45, 90, 144, 172.8, 180, 270, 360];
export const KELVIN_PRESETS = [1800, 2700, 3200, 4300, 5600, 6500, 7500];
export const FPS_PRESETS: Array<{ label: string; fps: number }> = [
  { label: '23.976 FPS', fps: 23.976 },
  { label: '24 FPS Cinema', fps: 24 },
  { label: '25 FPS PAL', fps: 25 },
  { label: '30 FPS', fps: 30 },
  { label: '48 FPS', fps: 48 },
  { label: '50 FPS', fps: 50 },
  { label: '60 FPS', fps: 60 },
  { label: '120 FPS Slow Motion', fps: 120 }
];
export const ASPECT_PRESETS = ['2.39:1', '2.35:1', '2:1', '1.85:1', '16:9', '17:9', '3:2', '4:3', '1.33:1', '1:1', '9:16', '4:5'];
export const ANAMORPHIC_SQUEEZES = [1, 1.33, 1.5, 1.6, 1.8, 2];

export function nearestIn(list: number[], v: number): number {
  return list.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a), list[0]);
}

export function formatShutter(seconds: number): string {
  if (seconds >= 1) return `${seconds.toFixed(1)}s`;
  return `1/${Math.round(1 / seconds)}`;
}
export function formatDistance(m: number): string {
  if (!Number.isFinite(m)) return '∞';
  if (m < 1) return `${Math.round(m * 100)} cm`;
  return `${m.toFixed(m < 10 ? 2 : 1)} m`;
}
