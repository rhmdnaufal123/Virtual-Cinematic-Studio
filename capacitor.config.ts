import type { CapacitorConfig } from '@capacitor/cli';

/** Android app wrapper (see docs/ANDROID.md). The web build in dist/ is packed into the APK. */
const config: CapacitorConfig = {
  appId: 'app.vcstudio.previs',
  appName: 'Virtual Cinematic Studio',
  webDir: 'dist',
  android: {
    // projects and imported assets live in the WebView's IndexedDB: keep the default origin
    // (https://localhost) stable across updates or that storage would be orphaned
    allowMixedContent: false,
    backgroundColor: '#0b0c0e'
  }
};

export default config;
