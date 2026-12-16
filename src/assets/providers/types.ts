import type { AssetLicense, AssetType } from '@/project/types';

export type ProviderKind = 'model' | 'hdri' | 'texture';

export interface ProviderItem {
  id: string;
  name: string;
  kind: ProviderKind;
  thumbnail: string | null;
  author: string | null;
  license: AssetLicense;
  sourceUrl: string;
  /** Extra info line (poly count, resolution…). */
  info?: string;
  /** Whether this item can be downloaded into the project from inside the app. */
  downloadable: boolean;
  raw?: unknown;
}

export interface SearchPage {
  items: ProviderItem[];
  next: string | null;
  total?: number;
}

/** Optional search filters (providers that support them set `filters: true`). */
export interface SearchFilters {
  /** commercial: hide non-commercial licences; cc0: public domain only */
  license: 'any' | 'commercial' | 'cc0';
  motion: 'any' | 'animated' | 'static';
  /** low: ≤ 10k faces, high: ≥ 100k faces */
  poly: 'any' | 'low' | 'high';
}

export const NO_FILTERS: SearchFilters = { license: 'any', motion: 'any', poly: 'any' };

export interface DownloadOptions {
  /** texture / HDRI resolution; 'max' = the highest the provider offers (full resolution) */
  resolution: '1k' | '2k' | '4k' | '8k' | 'max';
  /** models: open the environment import dialog instead of placing one object */
  asEnvironment?: boolean;
  /** Sketchfab: which archive to download (glb / gltf ZIP); default the GLB */
  archive?: 'glb' | 'gltf';
  onProgress?: (p: number, label: string) => void;
  signal?: AbortSignal;
}

export interface DownloadResult {
  assetIds: string[];
  type: AssetType;
  message: string;
}

export interface AssetProvider {
  id: string;
  name: string;
  homepage: string;
  kinds: ProviderKind[];
  /** Short legal / credit note shown in the browser. */
  credit: string;
  /** 'direct' = browser API; 'backend' = needs the companion server; 'link' = browse on the site, import manually. */
  access: 'direct' | 'backend' | 'link';
  /** Supports SearchFilters. */
  filters?: boolean;
  search?: (query: string, kind: ProviderKind, cursor: string | null, signal?: AbortSignal, filters?: SearchFilters) => Promise<SearchPage>;
  download?: (item: ProviderItem, opts: DownloadOptions) => Promise<DownloadResult>;
}
