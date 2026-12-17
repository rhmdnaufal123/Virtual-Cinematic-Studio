import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { App } from './app/App';
import { registerServiceWorker } from './app/pwa';
import { useEditor } from './app/store';
import { clearPendingFile, pendingFiles } from './project/FileSave';
import { initAndroidApp, isAndroidApp } from './platform/Android';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>
);

// the Android app ships its files inside the APK: no offline cache needed (and none in a WebView)
if (!isAndroidApp()) registerServiceWorker();

void initAndroidApp({
  closeTopmost: () => {
    const s = useEditor.getState();
    const ui = s.ui;
    // a running render keeps its dialog: closing it is the dialog's own Cancel
    if (ui.dialog && ui.dialog !== 'render') return s.setUi({ dialog: null }), true;
    if (ui.sheet) return s.setUi({ sheet: null }), true;
    if (pendingFiles.get()) return clearPendingFile(), true;
    if (ui.focusView) return s.setUi({ focusView: false }), true;
    return false;
  }
});
