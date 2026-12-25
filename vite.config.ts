import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import { localLibraryPlugin } from './scripts/local-library-plugin';

// GitHub Pages serves project sites from /<repo>/. The deploy workflow sets
// GITHUB_PAGES_BASE=/sona/ so the app, manifest and service worker all live on
// that subpath; local dev and preview stay at the domain root.
const rawBase = process.env.GITHUB_PAGES_BASE || '/';
const base = `/${rawBase.replace(/^\/+|\/+$/g, '')}/`.replace(/^\/\/$/, '/');

export default defineConfig({
  base,
  plugins: [
    react(),
    // Serves music straight from the PC folder on `vite` and `vite preview`.
    localLibraryPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeAssets: ['favicon.svg', 'favicon-32.png', 'apple-touch-icon.png'],
      manifest: {
        name: 'Sona — Music Player',
        short_name: 'Sona',
        description:
          'A calm, lossless music player for the web and your pocket. Import FLAC files and listen locally — nothing is uploaded.',
        id: base,
        start_url: base,
        scope: base,
        display: 'standalone',
        orientation: 'any',
        theme_color: '#eef1f6',
        background_color: '#f6f7fa',
        categories: ['music', 'entertainment'],
        icons: [
          { src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: `${base}icons/icon-512.png`, sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: `${base}icons/maskable-512.png`, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [
          {
            name: 'Your Library',
            short_name: 'Library',
            description: 'Open your albums and songs',
            url: `${base}#/library`,
            icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' }],
          },
          {
            name: 'Search',
            short_name: 'Search',
            description: 'Search your music',
            url: `${base}#/search`,
            icons: [{ src: `${base}icons/icon-192.png`, sizes: '192x192', type: 'image/png' }],
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,webmanifest,woff2}'],
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        runtimeCaching: [
          {
            urlPattern: /\/demo\/[^/]+\.flac$/i,
            handler: 'CacheFirst',
            options: {
              cacheName: 'sona-demo-audio',
              expiration: { maxEntries: 12, maxAgeSeconds: 60 * 60 * 24 * 60 },
              cacheableResponse: { statuses: [0, 200] },
              rangeRequests: true,
            },
          },
        ],
      },
    }),
  ],
  server: { host: true, port: 5173 },
  preview: { host: true, port: 4173 },
});
