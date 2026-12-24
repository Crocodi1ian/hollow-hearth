import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          'sim-world': [
            './src/content/index.ts',
            './src/world/islandGen.ts',
            './src/world/worldState.ts',
            './src/sim/engine.ts',
          ],
          'render-audio': ['./src/render/renderer.ts', './src/audio/soundEngine.ts'],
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
