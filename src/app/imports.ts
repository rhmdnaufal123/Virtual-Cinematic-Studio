import { ImportManager, concurrencyFor } from '@/assets/ImportManager';

/** Same split as Engine.deviceClass (kept local so asset modules do not load the engine). */
function device(): 'phone' | 'tablet' | 'desktop' {
  if (typeof window === 'undefined' || typeof matchMedia === 'undefined') return 'desktop';
  const touch = matchMedia('(pointer: coarse)').matches || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
  if (!touch) return 'desktop';
  return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
}

/** The app's import queue (online downloads). */
export const imports = new ImportManager(concurrencyFor(device()));
