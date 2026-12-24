import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [preact()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('/three/') || id.includes('\\three\\') || id.includes('/postprocessing/') || id.includes('\\postprocessing\\')) {
              return 'vendor-three';
            }
            if (
              id.includes('/preact/') ||
              id.includes('\\preact\\') ||
              id.includes('/@preact/') ||
              id.includes('\\@preact\\') ||
              id.includes('/lucide-preact/') ||
              id.includes('\\lucide-preact\\')
            ) {
              return 'vendor-ui';
            }
          }
          if (
            id.includes('/src/core/') ||
            id.includes('\\src\\core\\') ||
            id.includes('/src/content/') ||
            id.includes('\\src\\content\\') ||
            id.includes('/src/world/') ||
            id.includes('\\src\\world\\') ||
            id.includes('/src/sim/') ||
            id.includes('\\src\\sim\\') ||
            id.includes('/src/persistence/') ||
            id.includes('\\src\\persistence\\')
          ) {
            return 'sim-world';
          }
          if (
            id.includes('/src/render/') ||
            id.includes('\\src\\render\\') ||
            id.includes('/src/audio/') ||
            id.includes('\\src\\audio\\')
          ) {
            return 'render-audio';
          }
          return undefined;
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    allowedHosts: true,
  },
});
