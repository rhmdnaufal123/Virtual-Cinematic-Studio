import type { PostFxSettings } from '@/project/types';

/**
 * Visual "look" presets. Each preset only changes parameters the renderer actually implements
 * (tone mapping, grading, bloom, vignette, grain, colour enhance). They are creative grades, not
 * emulations of a specific film stock's or sensor's measured response.
 */
export interface LookPreset {
  id: string;
  name: string;
  description: string;
  values: Partial<PostFxSettings>;
}

export const DEFAULT_POST: PostFxSettings = {
  lookId: 'clean',
  toneMapping: 'aces2',
  bloom: 0.02,
  bloomThreshold: 1,
  vignette: 0.15,
  grain: 0,
  sharpen: 0,
  saturation: 1,
  contrast: 1,
  brightness: 0,
  tint: '#ffffff',
  shadows: 0,
  highlights: 0,
  vibrance: 0,
  motionBlur: 0,
  lutAssetId: null,
  lutIntensity: 1
};

export const LOOK_PRESETS: LookPreset[] = [
  { id: 'clean', name: 'Clean Digital', description: 'Neutral ACES-style tone curve, minimal grading.', values: { toneMapping: 'aces2', bloom: 0.02, vignette: 0.1, grain: 0, saturation: 1, contrast: 1, tint: '#ffffff', shadows: 0, highlights: 0, vibrance: 0 } },
  { id: 'hollywood', name: 'Hollywood Cinematic', description: 'Teal shadows / warm highlights split, gentle bloom, vignette.', values: { toneMapping: 'aces', bloom: 0.05, vignette: 0.35, grain: 0.06, saturation: 1.05, contrast: 1.12, tint: '#fff2e2', shadows: -0.1, highlights: -0.15, vibrance: 0.15 } },
  { id: 'kodak', name: 'Warm Film Print', description: 'Warm, dense contrast with soft highlight roll-off and grain (creative grade, not a stock emulation).', values: { toneMapping: 'filmic', bloom: 0.04, vignette: 0.3, grain: 0.18, saturation: 1.1, contrast: 1.15, tint: '#ffe9cf', shadows: -0.05, highlights: -0.2, vibrance: 0.1 } },
  { id: 'fuji', name: 'Cool Film Print', description: 'Cooler greens, lower saturation, fine grain (creative grade).', values: { toneMapping: 'filmic', bloom: 0.03, vignette: 0.25, grain: 0.14, saturation: 0.92, contrast: 1.08, tint: '#eef7f2', shadows: 0.05, highlights: -0.1, vibrance: -0.05 } },
  { id: 'log', name: 'Flat / Log-style Monitor', description: 'Flat low-contrast view, useful to judge highlights (not an actual log encoding).', values: { toneMapping: 'neutral', bloom: 0, vignette: 0, grain: 0, saturation: 0.75, contrast: 0.75, tint: '#ffffff', shadows: 0.25, highlights: -0.35, vibrance: 0 } },
  { id: 'vintage', name: 'Vintage Film', description: 'Faded blacks, warm cast, heavy grain and vignette.', values: { toneMapping: 'filmic', bloom: 0.08, vignette: 0.55, grain: 0.35, saturation: 0.8, contrast: 0.9, tint: '#ffe3b8', shadows: 0.2, highlights: -0.1, vibrance: -0.1 } },
  { id: 'horror', name: 'Horror', description: 'Desaturated green-cyan, crushed shadows, strong vignette.', values: { toneMapping: 'aces', bloom: 0.03, vignette: 0.65, grain: 0.22, saturation: 0.6, contrast: 1.25, tint: '#dcf2e6', shadows: -0.3, highlights: -0.1, vibrance: -0.2 } },
  { id: 'thriller', name: 'Thriller', description: 'Cool, contrasty, restrained saturation.', values: { toneMapping: 'aces', bloom: 0.03, vignette: 0.4, grain: 0.1, saturation: 0.85, contrast: 1.2, tint: '#e4eefc', shadows: -0.15, highlights: -0.1, vibrance: 0 } },
  { id: 'scifi', name: 'Sci-Fi', description: 'Cyan tint, punchy bloom on emissives.', values: { toneMapping: 'agx', bloom: 0.12, bloomThreshold: 0.9, vignette: 0.3, grain: 0.05, saturation: 1.05, contrast: 1.1, tint: '#dff6ff', shadows: -0.05, highlights: 0, vibrance: 0.2 } },
  { id: 'documentary', name: 'Documentary', description: 'Natural colour, moderate contrast, light grain.', values: { toneMapping: 'neutral', bloom: 0.01, vignette: 0.1, grain: 0.06, saturation: 1, contrast: 1.05, tint: '#ffffff', shadows: 0.05, highlights: -0.05, vibrance: 0.05 } },
  { id: 'commercial', name: 'Commercial', description: 'Bright, clean, saturated with lifted shadows.', values: { toneMapping: 'agx', bloom: 0.04, vignette: 0.05, grain: 0, saturation: 1.15, contrast: 1.05, tint: '#ffffff', shadows: 0.15, highlights: -0.05, vibrance: 0.3 } },
  { id: 'musicvideo', name: 'Music Video', description: 'Stylised magenta push, strong bloom.', values: { toneMapping: 'aces', bloom: 0.18, bloomThreshold: 0.8, vignette: 0.45, grain: 0.12, saturation: 1.25, contrast: 1.18, tint: '#ffe6f6', shadows: -0.1, highlights: 0, vibrance: 0.35 } }
];

export function applyLook(post: PostFxSettings, lookId: string): PostFxSettings {
  const look = LOOK_PRESETS.find((l) => l.id === lookId);
  if (!look) return post;
  return { ...post, ...DEFAULT_POST, lutAssetId: post.lutAssetId, lutIntensity: post.lutIntensity, ...look.values, lookId };
}
