/**
 * Installable-app support: service worker registration (production builds only), persistent
 * storage request and the iPad / iPhone "Add to Home Screen" hint. See docs/PWA_AND_IPAD.md.
 */

/** iPadOS 13+ reports itself as a Mac; touch points tell them apart. */
export function isIOS(): boolean {
  const ua = navigator.userAgent;
  return /iPad|iPhone|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

/** Running as an installed app (Home Screen / dock), not in a browser tab. */
export function isStandalone(): boolean {
  return window.matchMedia?.('(display-mode: standalone), (display-mode: fullscreen)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function registerServiceWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  // Sandboxed frames (e.g. an embedded preview) refuse registration: the app works without it.
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch((e: unknown) => console.info('Offline cache unavailable:', (e as Error).message));
  });
}

/** Ask the browser not to evict IndexedDB (projects and imported assets) under storage pressure. */
export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (!navigator.storage?.persist) return false;
    if (await navigator.storage.persisted()) return true;
    return await navigator.storage.persist();
  } catch {
    return false;
  }
}

const HINT_KEY = 'vcs.installHintShown';

/** One-time hint for iPad / iPhone Safari users. Returns the text, or null when not needed. */
export function installHint(): string | null {
  if (!import.meta.env.PROD || !isIOS() || isStandalone()) return null;
  try {
    if (localStorage.getItem(HINT_KEY)) return null;
    localStorage.setItem(HINT_KEY, '1');
  } catch {
    return null;
  }
  return 'Install as an app: tap Share, then “Add to Home Screen”. It then opens full screen and works offline.';
}
