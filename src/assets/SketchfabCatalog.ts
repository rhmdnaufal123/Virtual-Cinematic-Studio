/**
 * Sketchfab browsing: categories (locations, outdoor, architecture, film & photo sets, asset
 * types), filters → official Data API v3 search URLs, model details from search results, and the
 * licence / download checks run before an import. Pure (no network): SketchfabBrowser and the
 * provider fetch with the URLs built here.
 *
 * What the API filters server-side: category, downloadable, licence, animated, face count,
 * PBR type, sort order. What it does not (the parameters exist but are ignored, checked against
 * the live API): archive size and texture resolution — those are applied to each returned page
 * here, and the UI says so.
 */

export interface CatalogItem {
  id: string;
  label: string;
  /** search words added to the user's query */
  q: string;
  /** Sketchfab category slug (from /v3/categories) */
  category?: string;
  /** a full place (rooms, streets, sets) rather than a single asset */
  environment?: boolean;
}

export interface CatalogGroup {
  id: string;
  label: string;
  items: CatalogItem[];
}

const loc = (id: string, label: string, q: string, category = 'architecture'): CatalogItem => ({ id, label, q, category, environment: true });
const asset = (id: string, label: string, q: string, category?: string, environment = false): CatalogItem => ({ id, label, q, category, environment });

export const SKETCHFAB_CATALOG: CatalogGroup[] = [
  {
    id: 'locations',
    label: '3D Locations',
    items: [
      loc('modern-house', 'Modern House', 'modern house interior'),
      loc('apartment', 'Apartment', 'apartment interior'),
      loc('office', 'Office', 'office interior'),
      loc('studio-room', 'Studio', 'studio room interior'),
      loc('warehouse', 'Warehouse', 'warehouse interior'),
      loc('restaurant', 'Restaurant', 'restaurant interior'),
      loc('cafe', 'Cafe', 'cafe interior'),
      loc('hotel', 'Hotel', 'hotel room interior'),
      loc('hospital', 'Hospital', 'hospital room'),
      loc('school', 'School', 'school interior'),
      loc('classroom', 'Classroom', 'classroom'),
      loc('shop', 'Shop / Store', 'shop store interior'),
      loc('mall', 'Mall', 'shopping mall interior'),
      loc('factory', 'Factory', 'factory interior'),
      loc('garage', 'Garage', 'garage interior'),
      loc('parking', 'Parking Lot', 'parking lot'),
      loc('kitchen', 'Kitchen', 'kitchen interior'),
      loc('bedroom', 'Bedroom', 'bedroom interior'),
      loc('living-room', 'Living Room', 'living room interior'),
      loc('bathroom', 'Bathroom', 'bathroom interior')
    ]
  },
  {
    id: 'outdoor',
    label: 'Outdoor',
    items: [
      loc('city-street', 'City Street', 'city street', 'places-travel'),
      loc('alley', 'Alley', 'alley', 'places-travel'),
      loc('park', 'Park', 'park environment', 'places-travel'),
      loc('forest', 'Forest', 'forest environment', 'nature-plants'),
      loc('beach', 'Beach', 'beach environment', 'nature-plants'),
      loc('desert', 'Desert', 'desert environment', 'nature-plants'),
      loc('mountain', 'Mountain', 'mountain landscape', 'nature-plants'),
      loc('village', 'Village', 'village', 'places-travel'),
      loc('highway', 'Highway / Road', 'highway road', 'places-travel'),
      loc('bridge', 'Bridge', 'bridge', 'architecture'),
      loc('industrial', 'Industrial Area', 'industrial area', 'places-travel')
    ]
  },
  {
    id: 'architecture',
    label: 'Architectural',
    items: [
      loc('building-exterior', 'Building Exterior', 'building exterior'),
      loc('skyscraper', 'Skyscraper', 'skyscraper'),
      loc('house-exterior', 'House Exterior', 'house exterior'),
      loc('interior-arch', 'Interior Architecture', 'interior architecture'),
      loc('church', 'Church', 'church'),
      loc('castle', 'Castle', 'castle'),
      loc('stadium', 'Stadium', 'stadium'),
      loc('station', 'Train Station', 'train station'),
      loc('airport', 'Airport', 'airport terminal'),
      loc('rooftop', 'Rooftop', 'rooftop')
    ]
  },
  {
    id: 'film',
    label: 'Film & Photo Locations',
    items: [
      loc('green-screen', 'Green Screen', 'green screen studio'),
      loc('photo-studio', 'Photo Studio', 'photo studio'),
      loc('film-set', 'Film Set', 'film set'),
      loc('stage', 'Stage', 'stage'),
      loc('concert-stage', 'Concert Stage', 'concert stage'),
      loc('news-studio', 'News Studio', 'news studio'),
      loc('tv-studio', 'TV Studio', 'tv studio'),
      loc('theater', 'Theater', 'theater'),
      loc('podcast', 'Podcast Studio', 'podcast studio')
    ]
  },
  {
    id: 'assets',
    label: 'Asset types',
    items: [
      asset('props', 'Props', 'prop'),
      asset('furniture', 'Furniture', 'furniture', 'furniture-home'),
      asset('characters', 'Characters', 'character', 'characters-creatures'),
      asset('vehicles', 'Vehicles', 'vehicle', 'cars-vehicles'),
      asset('buildings', 'Buildings', 'building', 'architecture', true),
      asset('interiors', 'Interiors', 'interior', 'architecture', true),
      asset('exteriors', 'Exteriors', 'exterior', 'architecture', true),
      asset('environments', 'Full Environments', 'environment scene', undefined, true),
      asset('arch-models', 'Architectural Models', 'architectural model', 'architecture', true),
      asset('complete-locations', 'Complete Locations', 'location', 'places-travel', true)
    ]
  }
];

export function catalogItem(id: string | null | undefined): CatalogItem | null {
  if (!id) return null;
  for (const g of SKETCHFAB_CATALOG) for (const it of g.items) if (it.id === id) return it;
  return null;
}

export type SfLicenseFilter = 'any' | 'commercial' | 'cc0' | 'by' | 'by-sa' | 'by-nd' | 'by-nc' | 'by-nc-sa' | 'by-nc-nd';

export interface SfFilters {
  /** catalogue item id ('' = none) */
  category: string;
  /** 'yes' = downloadable only (importable); 'any' = also view-only models */
  downloadable: 'yes' | 'any';
  license: SfLicenseFilter;
  /** low ≤ 10k faces, medium 10k–100k, high ≥ 100k */
  poly: 'any' | 'low' | 'medium' | 'high';
  /** max texture resolution (px, 0 = any) — applied per page */
  maxTexture: number;
  /** max GLB download size (MB, 0 = any) — applied per page */
  maxSizeMB: number;
  motion: 'any' | 'animated' | 'static';
  pbr: 'any' | 'pbr' | 'non-pbr';
  sort: 'relevance' | 'likes' | 'views' | 'recent';
}

export const DEFAULT_SF_FILTERS: SfFilters = { category: '', downloadable: 'yes', license: 'any', poly: 'any', maxTexture: 0, maxSizeMB: 0, motion: 'any', pbr: 'any', sort: 'relevance' };

/** Official search URL for a query + filters. */
export function sketchfabSearchUrl(query: string, f: SfFilters, count = 24): string {
  const u = new URL('https://api.sketchfab.com/v3/search');
  u.searchParams.set('type', 'models');
  if (f.downloadable === 'yes') u.searchParams.set('downloadable', 'true');
  u.searchParams.set('count', String(count));
  const cat = catalogItem(f.category);
  const q = [query.trim(), cat?.q ?? ''].filter(Boolean).join(' ');
  if (q) u.searchParams.set('q', q);
  if (cat?.category) u.searchParams.set('categories', cat.category);
  if (f.license !== 'any' && f.license !== 'commercial') u.searchParams.set('license', f.license);
  if (f.motion !== 'any') u.searchParams.set('animated', String(f.motion === 'animated'));
  if (f.poly === 'low') u.searchParams.set('max_face_count', '10000');
  if (f.poly === 'medium') {
    u.searchParams.set('min_face_count', '10000');
    u.searchParams.set('max_face_count', '100000');
  }
  if (f.poly === 'high') u.searchParams.set('min_face_count', '100000');
  if (f.pbr === 'pbr') u.searchParams.set('pbr_type', 'true');
  if (f.pbr === 'non-pbr') u.searchParams.set('pbr_type', 'false');
  const sort = { likes: '-likeCount', views: '-viewCount', recent: '-publishedAt' } as const;
  if (f.sort !== 'relevance') u.searchParams.set('sort_by', sort[f.sort]);
  return u.toString();
}

// ───────────────────────────── models ─────────────────────────────
export interface SfArchive {
  textureCount?: number | null;
  size?: number | null;
  type?: string;
  textureMaxResolution?: number | null;
  faceCount?: number | null;
  vertexCount?: number | null;
}

export interface SfModel {
  uid: string;
  name: string;
  viewerUrl: string;
  embedUrl?: string;
  isDownloadable?: boolean;
  faceCount?: number;
  vertexCount?: number;
  animationCount?: number;
  description?: string;
  publishedAt?: string;
  user?: { displayName?: string; username?: string; profileUrl?: string };
  thumbnails?: { images: Array<{ url: string; width: number; height?: number }> };
  license?: { label?: string } | null;
  archives?: Record<string, SfArchive | null> | null;
  categories?: Array<{ name?: string; slug?: string }>;
  tags?: Array<{ name?: string; slug?: string }>;
}

export interface SfDetails {
  faces: number | null;
  vertices: number | null;
  animated: boolean;
  /** GLB download size, bytes (null = unknown before download) */
  sizeBytes: number | null;
  textureCount: number | null;
  textureMaxRes: number | null;
  /** download formats the author provides (glb, gltf, usdz, source) */
  formats: string[];
  polyClass: 'low' | 'medium' | 'high' | null;
  embedUrl: string | null;
  thumbnailLarge: string | null;
  authorUrl: string | null;
  downloadableOnSite: boolean;
  categories: string[];
  tags: string[];
  description: string;
}

export function polyClass(faces: number | null | undefined): SfDetails['polyClass'] {
  if (faces == null) return null;
  return faces <= 10_000 ? 'low' : faces < 100_000 ? 'medium' : 'high';
}

export function modelDetails(m: SfModel): SfDetails {
  const a = m.archives ?? {};
  const glb = a.glb ?? a.gltf ?? null;
  const thumbs = [...(m.thumbnails?.images ?? [])].sort((x, y) => x.width - y.width);
  const faces = glb?.faceCount ?? m.faceCount ?? null;
  return {
    faces,
    vertices: glb?.vertexCount ?? m.vertexCount ?? null,
    animated: (m.animationCount ?? 0) > 0,
    sizeBytes: glb?.size ?? null,
    textureCount: glb?.textureCount ?? null,
    textureMaxRes: glb?.textureMaxResolution ?? null,
    formats: Object.entries(a)
      .filter(([, v]) => !!v)
      .map(([k]) => k),
    polyClass: polyClass(faces),
    embedUrl: m.embedUrl ?? (m.uid ? `https://sketchfab.com/models/${m.uid}/embed` : null),
    thumbnailLarge: thumbs.find((t) => t.width >= 640)?.url ?? thumbs.at(-1)?.url ?? null,
    authorUrl: m.user?.profileUrl ?? null,
    downloadableOnSite: m.isDownloadable !== false,
    categories: (m.categories ?? []).map((c) => c.name ?? c.slug ?? '').filter(Boolean),
    tags: (m.tags ?? []).map((t) => t.name ?? t.slug ?? '').filter(Boolean),
    description: (m.description ?? '').slice(0, 600)
  };
}

/** Client-side filters the API ignores (size, texture resolution), plus "commercial use". */
export function passesClientFilters(d: SfDetails, commercialUse: boolean | null, f: SfFilters): boolean {
  if (f.license === 'commercial' && commercialUse !== true) return false;
  if (f.maxSizeMB > 0 && d.sizeBytes != null && d.sizeBytes > f.maxSizeMB * 1024 * 1024) return false;
  if (f.maxTexture > 0 && d.textureMaxRes != null && d.textureMaxRes > f.maxTexture) return false;
  if (f.motion === 'animated' && !d.animated) return false;
  if (f.motion === 'static' && d.animated) return false;
  return true;
}

export interface ImportCheck {
  ok: boolean;
  /** why not (shown on the Import button / preview) */
  reason: string | null;
  /** caveats that don't block (attribution, NoDerivs, non-commercial, big download) */
  notes: string[];
}

/**
 * Checked before any download: the author allows downloads, the licence is one we know, and a
 * connected account exists. Never assumes a model is downloadable.
 */
export function importCheck(d: SfDetails, license: { name: string; attributionRequired: boolean; commercialUse: boolean | null }, connected: boolean): ImportCheck {
  const notes: string[] = [];
  if (!d.downloadableOnSite) return { ok: false, reason: 'The author has not made this model downloadable — view only.', notes };
  if (!connected) return { ok: false, reason: 'Connect your Sketchfab account (personal API token) to import.', notes };
  if (!license.name || license.name === 'See model page') return { ok: false, reason: 'Unknown licence — open the model page to check its terms.', notes };
  if (license.attributionRequired) notes.push('Attribution required: the credit is saved with the asset and exported in CREDITS.txt.');
  if (license.commercialUse === false) notes.push('Non-commercial licence: not for paid / commercial work.');
  if (/NoDerivs|-ND|by-nd/i.test(license.name)) notes.push('NoDerivs licence: you may use it as-is; sharing modified versions is not allowed.');
  if (d.sizeBytes != null && d.sizeBytes > 150 * 1024 * 1024) notes.push(`Large download (${formatBytes(d.sizeBytes)}): consider Reduce texture size on import.`);
  if (d.formats.length && !d.formats.includes('glb') && !d.formats.includes('gltf')) return { ok: false, reason: `No glTF / GLB download for this model (only ${d.formats.join(', ')}); convert it in Blender and import the file instead.`, notes };
  return { ok: true, reason: null, notes };
}

export function formatBytes(n: number | null | undefined): string {
  if (n == null) return '—';
  if (n < 1024 * 1024) return `${Math.max(1, Math.round(n / 1024))} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(n < 10 * 1024 * 1024 ? 1 : 0)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

// ───────────────────────────── favourites ─────────────────────────────
export interface SfFavourite {
  uid: string;
  name: string;
  thumbnail: string | null;
  author: string | null;
  license: string;
  viewerUrl: string;
  addedAt: number;
}

const FAV_KEY = 'vcs.sketchfab.favourites';

export function loadFavourites(storage: Pick<Storage, 'getItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): SfFavourite[] {
  try {
    const v = JSON.parse(storage?.getItem(FAV_KEY) ?? '[]');
    return Array.isArray(v) ? v.filter((x) => x && typeof x.uid === 'string') : [];
  } catch {
    return [];
  }
}

export function toggleFavourite(list: SfFavourite[], fav: Omit<SfFavourite, 'addedAt'>, storage: Pick<Storage, 'setItem'> | null = typeof localStorage !== 'undefined' ? localStorage : null): SfFavourite[] {
  const next = list.some((f) => f.uid === fav.uid) ? list.filter((f) => f.uid !== fav.uid) : [{ ...fav, addedAt: Date.now() }, ...list].slice(0, 200);
  try {
    storage?.setItem(FAV_KEY, JSON.stringify(next));
  } catch {
    /* storage full / private mode: favourites stay for this session */
  }
  return next;
}
