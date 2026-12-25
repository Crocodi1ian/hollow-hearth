import fs from 'node:fs';
import path from 'node:path';
import preact from '@preact/preset-vite';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

const rawBase = process.env.VITE_BASE_PATH || '/';
const base = rawBase.endsWith('/') ? rawBase : `${rawBase}/`;

function githubPages404FallbackPlugin(): Plugin {
  return {
    name: 'hollow-hearth-gh-pages-404',
    closeBundle() {
      const indexPath = path.resolve('dist', 'index.html');
      const fallbackPath = path.resolve('dist', '404.html');
      if (fs.existsSync(indexPath)) {
        fs.copyFileSync(indexPath, fallbackPath);
      }
    },
  };
}

export default defineConfig({
  base,
  plugins: [
    preact(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: false,
      includeAssets: [
        'art/icon-192.png',
        'art/icon-512.png',
        'art/icon-maskable-192.png',
        'art/icon-maskable-512.png',
        'art/apple-touch-icon.png',
      ],
      manifest: {
        id: base,
        name: 'Hollow Hearth',
        short_name: 'Hollow Hearth',
        description:
          'Explore a living 3D autumn island of rolling hills, streams, and subterranean caverns, nurture an emergent cozy township, sculpt your world, and banish ancient miasma.',
        start_url: base,
        scope: base,
        display: 'standalone',
        display_override: ['window-controls-overlay', 'standalone'],
        orientation: 'any',
        theme_color: '#0b0916',
        background_color: '#0b0916',
        categories: ['games', 'entertainment'],
        icons: [
          {
            src: 'art/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'art/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: 'art/icon-maskable-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'maskable',
          },
          {
            src: 'art/icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
        shortcuts: [
          {
            name: 'Continue Island',
            short_name: 'Continue',
            description: 'Resume your saved Hollow Hearth island',
            url: base,
            icons: [{ src: 'art/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'New Island Studio',
            short_name: 'New Island',
            description: 'Sculpt a fresh autumn island seed',
            url: `${base}?studio=1`,
            icons: [{ src: 'art/icon-192.png', sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,png,svg,webmanifest,woff2}'],
        globIgnores: ['**/*-{cyrillic,greek,vietnamese,latin-ext}*.woff2'],
        navigateFallback: `${base}index.html`,
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
    githubPages404FallbackPlugin(),
  ],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    sourcemap: false,
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (
              id.includes('/three/') ||
              id.includes('\\three\\') ||
              id.includes('/postprocessing/') ||
              id.includes('\\postprocessing\\')
            ) {
              return 'vendor-three';
            }
            if (
              id.includes('/preact/') ||
              id.includes('\\preact\\') ||
              id.includes('/@preact/') ||
              id.includes('\\@preact\\') ||
              id.includes('/lucide-preact/') ||
              id.includes('\\lucide-preact\\') ||
              id.includes('/@floating-ui/') ||
              id.includes('\\@floating-ui\\') ||
              id.includes('/focus-trap/') ||
              id.includes('\\focus-trap\\') ||
              id.includes('/tabbable/') ||
              id.includes('\\tabbable\\') ||
              id.includes('/workbox-window/') ||
              id.includes('\\workbox-window\\')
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
