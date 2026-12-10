import type { Lens, LensCategory, SensorFormat, Verification } from './types';

/**
 * Lens catalogue.
 *
 * Series data (focal lengths, maximum T-/f-stop, mounts, coverage) was compiled from the
 * manufacturers' published line-ups and is marked `pending-verification` until re-checked
 * against the linked page. Per-lens values that were not confirmed (minimum focus, weight,
 * front diameter…) are `null` rather than estimated.
 */

const pending = (sourceUrl: string, notes?: string): Verification => ({
  status: 'pending-verification',
  sourceUrl,
  verifiedOn: null,
  notes
});

interface SeriesSpec {
  idPrefix: string;
  manufacturer: string;
  series: string;
  category: LensCategory;
  /** [focal, maxStop] pairs; zooms use [min, max, maxStop]. */
  members: Array<[number, number] | [number, number, number]>;
  stopKind: 'T' | 'f';
  minStop: number;
  mounts: string[];
  imageCircleMm: number | null;
  coverage: SensorFormat | 'Large Format (LF/VV)' | null;
  squeeze?: number;
  focusRotationDeg?: number | null;
  irisBlades?: number | null;
  frontDiameterMm?: number | null;
  sourceUrl: string;
  notes?: string;
  /** Optional per-focal minimum focus (m) where confirmed. */
  minFocus?: Record<number, number>;
}

function expandSeries(s: SeriesSpec): Lens[] {
  return s.members.map((m) => {
    const isZoom = m.length === 3;
    const fMin = m[0];
    const fMax = isZoom ? (m as [number, number, number])[1] : m[0];
    const stop = isZoom ? (m as [number, number, number])[2] : (m as [number, number])[1];
    const label = isZoom ? `${fMin}-${fMax}mm` : `${fMin}mm`;
    const stopLabel = `${s.stopKind}${stop}`;
    return {
      id: `${s.idPrefix}-${isZoom ? `${fMin}-${fMax}` : fMin}`,
      manufacturer: s.manufacturer,
      series: s.series,
      productName: `${s.series} ${label} ${stopLabel}`,
      category: s.category,
      focalMinMm: fMin,
      focalMaxMm: fMax,
      tStopMax: s.stopKind === 'T' ? stop : null,
      tStopMin: s.stopKind === 'T' ? s.minStop : null,
      fStopMax: s.stopKind === 'f' ? stop : null,
      fStopMin: s.stopKind === 'f' ? s.minStop : null,
      minFocusM: s.minFocus?.[fMin] ?? null,
      frontDiameterMm: s.frontDiameterMm ?? null,
      mounts: s.mounts,
      imageCircleMm: s.imageCircleMm,
      coverage: s.coverage,
      anamorphicSqueeze: s.squeeze ?? 1,
      focusRotationDeg: s.focusRotationDeg ?? null,
      irisBlades: s.irisBlades ?? null,
      weightKg: null,
      distortion: null,
      vignetting: null,
      verification: pending(s.sourceUrl, s.notes)
    } satisfies Lens;
  });
}

const SERIES: SeriesSpec[] = [
  // ── Cinema primes ──
  {
    idPrefix: 'zeiss-supreme',
    manufacturer: 'ZEISS',
    series: 'Supreme Prime',
    category: 'cinema-prime',
    members: [[15, 1.8], [18, 1.5], [21, 1.5], [25, 1.5], [29, 1.5], [35, 1.5], [50, 1.5], [65, 1.5], [85, 1.5], [100, 1.5], [135, 1.5], [150, 1.8], [200, 2.2]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['PL', 'LPL'],
    imageCircleMm: 46.2,
    coverage: 'Large Format (LF/VV)',
    frontDiameterMm: 95,
    sourceUrl: 'https://www.zeiss.com/consumer-products/int/cinematography/products/supreme-prime-lenses.html'
  },
  {
    idPrefix: 'zeiss-cp3',
    manufacturer: 'ZEISS',
    series: 'CP.3',
    category: 'cinema-prime',
    members: [[15, 2.9], [18, 2.9], [21, 2.9], [25, 2.1], [28, 2.1], [35, 2.1], [50, 2.1], [85, 2.1], [100, 2.1], [135, 2.1]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['PL', 'EF', 'E', 'F', 'MFT'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    frontDiameterMm: 95,
    sourceUrl: 'https://www.zeiss.com/consumer-products/int/cinematography/products/compact-prime-cp3-lenses.html'
  },
  {
    idPrefix: 'cooke-s7i',
    manufacturer: 'Cooke Optics',
    series: 'S7/i Full Frame Plus',
    category: 'cinema-prime',
    members: [[16, 2], [18, 2], [21, 2], [25, 2], [27, 2], [32, 2], [40, 2], [50, 2], [65, 2], [75, 2], [100, 2], [135, 2]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['PL', 'LPL'],
    imageCircleMm: 46.31,
    coverage: 'Large Format (LF/VV)',
    sourceUrl: 'https://cookeoptics.com/s7i-lenses/'
  },
  {
    idPrefix: 'cooke-panchro-classic',
    manufacturer: 'Cooke Optics',
    series: 'Panchro/i Classic',
    category: 'cinema-prime',
    members: [[18, 2.2], [21, 2.2], [25, 2.2], [32, 2.2], [40, 2.2], [50, 2.2], [75, 2.2], [100, 2.6], [152, 3]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['PL'],
    imageCircleMm: 31.1,
    coverage: 'Super 35',
    sourceUrl: 'https://cookeoptics.com/panchro-i-classic-lenses/',
    notes: 'Maximum T-stops of the 100mm and 152mm should be confirmed.'
  },
  {
    idPrefix: 'arri-signature-prime',
    manufacturer: 'ARRI',
    series: 'Signature Prime',
    category: 'cinema-prime',
    members: [[12, 1.8], [15, 1.8], [18, 1.8], [21, 1.8], [25, 1.8], [29, 1.8], [35, 1.8], [40, 1.8], [47, 1.8], [58, 1.8], [75, 1.8], [95, 1.8], [125, 1.8], [150, 1.8], [200, 2.5], [280, 2.8]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['LPL'],
    imageCircleMm: 46.31,
    coverage: 'Large Format (LF/VV)',
    sourceUrl: 'https://www.arri.com/en/camera-systems/cine-lenses/arri-signature-primes'
  },
  {
    idPrefix: 'canon-sumire',
    manufacturer: 'Canon',
    series: 'Sumire Prime',
    category: 'cinema-prime',
    members: [[14, 3.1], [20, 1.5], [24, 1.5], [35, 1.5], [50, 1.3], [85, 1.3], [135, 2.2]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['PL'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    irisBlades: 11,
    sourceUrl: 'https://www.usa.canon.com/shop/cinema-lenses/sumire-prime-lenses'
  },
  {
    idPrefix: 'leitz-prime',
    manufacturer: 'Leitz Cine',
    series: 'LEITZ PRIME',
    category: 'cinema-prime',
    members: [[18, 1.8], [21, 1.8], [25, 1.8], [29, 1.8], [35, 1.8], [40, 1.8], [50, 1.8], [65, 1.8], [75, 1.8], [100, 1.8], [135, 1.8], [180, 1.8]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['LPL', 'PL'],
    imageCircleMm: 46.5,
    coverage: 'Large Format (LF/VV)',
    sourceUrl: 'https://www.leitz-cine.com/product/leitz-primes',
    notes: 'Line-up and T1.8 across the range should be confirmed per focal length.'
  },
  // ── Cinema zooms ──
  {
    idPrefix: 'arri-signature-zoom',
    manufacturer: 'ARRI',
    series: 'Signature Zoom',
    category: 'cinema-zoom',
    members: [[16, 32, 2.8], [24, 75, 2.8], [45, 135, 2.8], [65, 300, 2.8]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['LPL'],
    imageCircleMm: 46.31,
    coverage: 'Large Format (LF/VV)',
    sourceUrl: 'https://www.arri.com/en/camera-systems/cine-lenses/arri-signature-zooms'
  },
  {
    idPrefix: 'angenieux-optimo',
    manufacturer: 'Angénieux',
    series: 'Optimo',
    category: 'cinema-zoom',
    members: [[15, 40, 2.6], [28, 76, 2.6], [45, 120, 2.8], [24, 290, 2.8]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['PL'],
    imageCircleMm: 31.4,
    coverage: 'Super 35',
    sourceUrl: 'https://www.angenieux.com/optimo/',
    notes: 'Optimo 24-290 T2.8 and the 15-40/28-76/45-120 lightweight zooms.'
  },
  {
    idPrefix: 'zeiss-cz2',
    manufacturer: 'ZEISS',
    series: 'Lightweight Zoom LWZ / Compact Zoom CZ.2',
    category: 'cinema-zoom',
    members: [[15, 30, 2.9], [28, 80, 2.9], [70, 200, 2.9]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['PL', 'EF', 'E', 'F', 'MFT'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    sourceUrl: 'https://www.zeiss.com/consumer-products/int/cinematography.html'
  },
  {
    idPrefix: 'cooke-anamorphic-zoom',
    manufacturer: 'Cooke Optics',
    series: 'Anamorphic/i Zoom',
    category: 'anamorphic-zoom',
    members: [[35, 140, 3.1]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['PL'],
    imageCircleMm: null,
    coverage: 'Super 35',
    squeeze: 2,
    sourceUrl: 'https://cookeoptics.com/anamorphic-i-zoom/'
  },
  {
    idPrefix: 'cooke-anamorphic-i',
    manufacturer: 'Cooke Optics',
    series: 'Anamorphic/i (2x)',
    category: 'anamorphic-prime',
    members: [[25, 2.3], [32, 2.3], [40, 2.3], [50, 2.3], [65, 2.6], [75, 2.3], [100, 2.3], [135, 2.3]],
    stopKind: 'T',
    minStop: 22,
    mounts: ['PL'],
    imageCircleMm: null,
    coverage: 'Super 35',
    squeeze: 2,
    sourceUrl: 'https://cookeoptics.com/anamorphic-i/'
  },
  // ── Photo lenses ──
  {
    idPrefix: 'sony-gm',
    manufacturer: 'Sony',
    series: 'G Master',
    category: 'photo-prime',
    members: [[24, 1.4], [35, 1.4], [50, 1.2], [85, 1.4], [135, 1.8]],
    stopKind: 'f',
    minStop: 16,
    mounts: ['Sony E'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    sourceUrl: 'https://electronics.sony.com/imaging/lenses/c/full-frame-lenses'
  },
  {
    idPrefix: 'sony-gm-zoom',
    manufacturer: 'Sony',
    series: 'G Master',
    category: 'photo-zoom',
    members: [[16, 35, 2.8], [24, 70, 2.8], [70, 200, 2.8]],
    stopKind: 'f',
    minStop: 22,
    mounts: ['Sony E'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    sourceUrl: 'https://electronics.sony.com/imaging/lenses/c/full-frame-lenses'
  },
  {
    idPrefix: 'canon-rf-l',
    manufacturer: 'Canon',
    series: 'RF L',
    category: 'photo-prime',
    members: [[50, 1.2], [85, 1.2]],
    stopKind: 'f',
    minStop: 16,
    mounts: ['Canon RF'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    sourceUrl: 'https://www.usa.canon.com/shop/lenses/mirrorless-lenses'
  },
  {
    idPrefix: 'canon-rf-l-zoom',
    manufacturer: 'Canon',
    series: 'RF L',
    category: 'photo-zoom',
    members: [[15, 35, 2.8], [24, 70, 2.8], [70, 200, 2.8]],
    stopKind: 'f',
    minStop: 22,
    mounts: ['Canon RF'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    sourceUrl: 'https://www.usa.canon.com/shop/lenses/mirrorless-lenses'
  },
  {
    idPrefix: 'nikon-z-s',
    manufacturer: 'Nikon',
    series: 'NIKKOR Z S-Line',
    category: 'photo-prime',
    members: [[50, 1.2], [85, 1.2]],
    stopKind: 'f',
    minStop: 16,
    mounts: ['Nikon Z'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    sourceUrl: 'https://www.nikonusa.com/c/lenses/mirrorless'
  },
  {
    idPrefix: 'nikon-z-s-zoom',
    manufacturer: 'Nikon',
    series: 'NIKKOR Z S-Line',
    category: 'photo-zoom',
    members: [[14, 24, 2.8], [24, 70, 2.8], [70, 200, 2.8]],
    stopKind: 'f',
    minStop: 22,
    mounts: ['Nikon Z'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    sourceUrl: 'https://www.nikonusa.com/c/lenses/mirrorless'
  },
  {
    idPrefix: 'sigma-art',
    manufacturer: 'Sigma',
    series: 'Art DG DN',
    category: 'photo-prime',
    members: [[14, 1.4], [24, 1.4], [35, 1.4], [50, 1.4], [85, 1.4], [135, 1.4]],
    stopKind: 'f',
    minStop: 16,
    mounts: ['Sony E', 'L-Mount'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    sourceUrl: 'https://www.sigma-global.com/en/lenses/',
    notes: 'Exact model generations of each focal length should be confirmed.'
  },
  {
    idPrefix: 'tamron-zoom',
    manufacturer: 'Tamron',
    series: 'Di III VXD',
    category: 'photo-zoom',
    members: [[28, 75, 2.8], [35, 150, 2]],
    stopKind: 'f',
    minStop: 22,
    mounts: ['Sony E', 'Nikon Z'],
    imageCircleMm: 43.3,
    coverage: 'Full Frame',
    sourceUrl: 'https://www.tamron.com/global/consumer/lens/',
    notes: '35-150mm is f/2-2.8 (variable).'
  }
];

/** A perfect spherical lens used when no catalogue lens is wanted. */
const VIRTUAL_LENS: Lens = {
  id: 'virtual-zoom',
  manufacturer: 'Virtual',
  series: 'Ideal Zoom',
  productName: 'Virtual Ideal Zoom 8-300mm T1.0',
  category: 'cinema-zoom',
  focalMinMm: 8,
  focalMaxMm: 300,
  tStopMax: 1,
  tStopMin: 32,
  fStopMax: null,
  fStopMin: null,
  minFocusM: 0.1,
  frontDiameterMm: null,
  mounts: ['Universal'],
  imageCircleMm: 60,
  coverage: 'Medium Format',
  anamorphicSqueeze: 1,
  focusRotationDeg: null,
  irisBlades: null,
  weightKg: null,
  distortion: 'None (ideal)',
  vignetting: 'None (ideal)',
  verification: { status: 'verified', sourceUrl: '', verifiedOn: null, notes: 'Not a real product.' }
};

export const LENS_DATABASE: Lens[] = [VIRTUAL_LENS, ...SERIES.flatMap(expandSeries)];

export function getLens(id: string): Lens {
  return LENS_DATABASE.find((l) => l.id === id) ?? VIRTUAL_LENS;
}

export const FOCAL_LENGTH_PRESETS = [8, 12, 14, 16, 18, 21, 24, 25, 28, 29, 32, 35, 40, 50, 65, 75, 85, 100, 135, 150, 200, 300];

export const LENS_CATEGORY_LABELS: Record<LensCategory, string> = {
  'cinema-prime': 'Cinema Prime',
  'cinema-zoom': 'Cinema Zoom',
  'anamorphic-prime': 'Anamorphic Prime',
  'anamorphic-zoom': 'Anamorphic Zoom',
  'photo-prime': 'Photo Prime',
  'photo-zoom': 'Photo Zoom'
};

/** Widest usable stop of a lens (T or f). */
export function lensMaxAperture(l: Lens): number {
  return l.tStopMax ?? l.fStopMax ?? 1.4;
}
export function lensMinAperture(l: Lens): number {
  return l.tStopMin ?? l.fStopMin ?? 22;
}
