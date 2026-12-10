/**
 * Shared types for the camera body and lens catalogues.
 *
 * Every catalogue entry carries a `verification` record. Values were compiled from the
 * manufacturer's published specifications; `status` says whether they have been re-checked
 * against the linked official page. Fields that could not be confirmed are `null` and the UI
 * shows them as "—" rather than inventing a number.
 */

export type VerificationStatus = 'verified' | 'pending-verification';

export interface Verification {
  status: VerificationStatus;
  /** Official manufacturer product / specification page. */
  sourceUrl: string;
  /** ISO date the values were last checked against `sourceUrl`; null if never re-checked. */
  verifiedOn: string | null;
  notes?: string;
}

export type CameraCategory =
  | 'cinema'
  | 'digital-cinema'
  | 'dslr'
  | 'mirrorless'
  | 'broadcast'
  | 'vintage-film'
  | 'action'
  | 'virtual';

export type SensorFormat =
  | 'Super 16'
  | 'Micro Four Thirds'
  | 'APS-C'
  | 'Super 35'
  | 'Full Frame'
  | 'Large Format'
  | 'Medium Format'
  | '65mm';

/** One recording area of the sensor (a "sensor mode" / camera gate). */
export interface SensorMode {
  id: string;
  name: string;
  widthMm: number;
  heightMm: number;
  /** Photosites recorded in this mode [w, h]. */
  resolution: [number, number];
}

export interface CameraBody {
  id: string;
  manufacturer: string;
  model: string;
  category: CameraCategory;
  sensorManufacturer: string | null;
  sensorType: string | null;
  sensorFormat: SensorFormat;
  /** Full / open-gate sensor area. */
  sensorWidthMm: number;
  sensorHeightMm: number;
  /** Maximum recording resolution [w, h]. */
  maxResolution: [number, number];
  sensorModes: SensorMode[];
  supportedAspectRatios: string[];
  baseIso: number[] | null;
  isoRange: [number, number] | null;
  dynamicRangeStops: number | null;
  maxFrameRate: number | null;
  recordingFormats: string[];
  lensMount: string;
  shutterType: 'rolling' | 'global' | 'mechanical' | 'rotary' | null;
  shutterAngleSupport: boolean | null;
  internalNd: string | null;
  weightKg: number | null;
  /** Official product image URL (not bundled; loaded on demand). */
  productImageUrl: string | null;
  verification: Verification;
}

export type LensCategory = 'cinema-prime' | 'cinema-zoom' | 'anamorphic-prime' | 'anamorphic-zoom' | 'photo-prime' | 'photo-zoom';

export interface Lens {
  id: string;
  manufacturer: string;
  series: string;
  productName: string;
  category: LensCategory;
  /** For primes min === max. */
  focalMinMm: number;
  focalMaxMm: number;
  /** Widest T-stop (cinema) — null for photo lenses that publish f-stops only. */
  tStopMax: number | null;
  tStopMin: number | null;
  /** Widest f-stop — null for cinema lenses that publish only T-stops. */
  fStopMax: number | null;
  fStopMin: number | null;
  minFocusM: number | null;
  frontDiameterMm: number | null;
  mounts: string[];
  /** Image circle in mm the lens is designed to cover. */
  imageCircleMm: number | null;
  coverage: SensorFormat | 'Large Format (LF/VV)' | null;
  anamorphicSqueeze: number;
  focusRotationDeg: number | null;
  irisBlades: number | null;
  weightKg: number | null;
  distortion: string | null;
  vignetting: string | null;
  verification: Verification;
}

/** User-adjustable exposure / capture settings of a cine camera instance. */
export interface CaptureSettings {
  iso: number;
  shutterAngle: number;
  /** When true shutter is set in seconds instead of angle. */
  shutterBySpeed: boolean;
  shutterSpeed: number;
  fps: number;
  whiteBalanceK: number;
  tint: number;
  exposureCompensation: number;
  /** Selected aperture — T-stop for cinema lenses, f-stop for photo lenses. */
  aperture: number;
  focalLengthMm: number;
  focusDistanceM: number;
  aspectRatio: string;
  sensorModeId: string;
  /** Overrides the lens squeeze (1 = spherical). */
  anamorphicSqueeze: number;
  /** Neutral density in stops (internal or front ND). */
  ndStops: number;
  /** Manual = physical exposure from ISO/shutter/aperture/ND; auto = metered histogram adaptation. */
  exposureMode: 'manual' | 'auto';
}
