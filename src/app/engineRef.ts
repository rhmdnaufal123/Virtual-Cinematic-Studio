import type { Engine } from '@/engine/Engine';

/** The single Engine instance, owned by <Viewport>. UI code reads it through this ref. */
export const engineRef: { current: Engine | null } = { current: null };

export function engine(): Engine | null {
  return engineRef.current;
}
