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

export interface DownloadOptions {
  resolution: '1k' | '2k' | '4k';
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
  search?: (query: string, kind: ProviderKind, cursor: string | null, signal?: AbortSignal) => Promise<SearchPage>;
  download?: (item: ProviderItem, opts: DownloadOptions) => Promise<DownloadResult>;
}
