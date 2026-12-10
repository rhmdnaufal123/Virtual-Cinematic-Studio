import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath, URL } from 'node:url';
import { serviceWorker } from './pwa/serviceWorkerPlugin';

export default defineConfig({
  // Relative base: the same build runs at a domain root (backend STATIC_DIR) or under a
  // sub-path such as GitHub Pages (https://<user>.github.io/<repo>/).
  base: './',
  plugins: [react(), tailwindcss(), serviceWorker()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: true,
    proxy: { '/api': 'http://localhost:8787' }
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      output: {
        // Rolldown (Vite 8) takes a function: split large vendors into cacheable chunks
        manualChunks(id: string) {
          if (id.includes('node_modules/playcanvas')) return 'playcanvas';
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (/node_modules\/(jspdf|mediabunny|fflate)/.test(id)) return 'export';
          return undefined;
        }
      }
    }
  },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] }
} as any);
