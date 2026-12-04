// @ts-check
import { defineConfig } from 'astro/config';
import { AstroPWAIntegration } from '@vite-pwa/astro';

const BASE = '/zs-informa';

// Published as a GitHub Pages project site: https://kodaxp.github.io/zs-informa/
export default defineConfig({
  site: 'https://kodaxp.github.io',
  base: BASE,
  trailingSlash: 'ignore',
  integrations: [
    AstroPWAIntegration({
      registerType: 'autoUpdate',
      injectRegister: false,
      manifest: {
        id: `${BASE}/`,
        name: 'ZS Informa',
        short_name: 'ZS Informa',
        description: 'Lo importante de la Región de Los Lagos en 3 o 4 líneas, con la fuente siempre a la vista.',
        lang: 'es-CL',
        start_url: `${BASE}/`,
        scope: `${BASE}/`,
        display: 'standalone',
        theme_color: '#0F3550',
        background_color: '#F6F6F4',
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        // Static assets are precached; pages and data are always fetched fresh
        // first and fall back to the last copy when offline.
        globPatterns: ['**/*.{js,css,svg,png,ico,woff2}'],
        // Manifest icons are added by the plugin itself.
        globIgnores: ['pwa-*.png', 'maskable-*.png'],
        navigateFallback: null,
        runtimeCaching: [
          {
            urlPattern: ({ request }) => request.mode === 'navigate',
            handler: 'NetworkFirst',
            options: { cacheName: 'pages', networkTimeoutSeconds: 4, expiration: { maxEntries: 60 } },
          },
          {
            urlPattern: /\/data\/activos\.json/,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'data',
              networkTimeoutSeconds: 4,
              matchOptions: { ignoreSearch: true },
              expiration: { maxEntries: 2 },
            },
          },
          {
            urlPattern: /^https:\/\/tile\.openstreetmap\.org\//,
            handler: 'CacheFirst',
            options: { cacheName: 'map-tiles', expiration: { maxEntries: 200, maxAgeSeconds: 7 * 24 * 3600 } },
          },
        ],
      },
    }),
  ],
});
