import { PolyHaven } from './PolyHaven';
import { AmbientCG, LinkProviders, Sketchfab } from './OtherProviders';
import type { AssetProvider } from './types';

/** Registry of online asset sources. Add a provider by implementing AssetProvider and listing it here. */
export const PROVIDERS: AssetProvider[] = [PolyHaven, Sketchfab, AmbientCG, ...LinkProviders];

export * from './types';
