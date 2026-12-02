import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig, loadEnv} from 'vite';

export default defineConfig(({mode}) => {
  const env = loadEnv(mode, '.', '');
  return {
    plugins: [react(), tailwindcss()],
    define: {
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâ€”file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
    },
    build: {
      chunkSizeWarningLimit: 600,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules')) {
              if (id.includes('@vladmandic/human') || id.includes('@tensorflow')) {
                return 'vendor-vision';
              }
              if (id.includes('qrcode') || id.includes('jsqr')) {
                return 'vendor-qr';
              }
              if (
                id.includes('@react-pdf') ||
                id.includes('pdfkit') ||
                id.includes('fontkit') ||
                id.includes('yoga-layout') ||
                id.includes('unicode-trie') ||
                id.includes('unicode-properties') ||
                id.includes('dfa') ||
                id.includes('brotli') ||
                id.includes('pako')
              ) {
                return 'vendor-pdf';
              }
              if (id.includes('firebase')) {
                return 'vendor-firebase';
              }
              if (id.includes('leaflet')) {
                return 'vendor-leaflet';
              }
              if (id.includes('motion')) {
                return 'vendor-motion';
              }
              if (id.includes('lucide-react')) {
                return 'vendor-icons';
              }
              if (id.includes('react') || id.includes('react-dom') || id.includes('react-router')) {
                return 'vendor-react';
              }
            }
          }
        }
      }
    }
  };
});
