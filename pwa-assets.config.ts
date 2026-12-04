import { defineConfig } from '@vite-pwa/assets-generator/config';

// Source: public/logo.svg (logo A, full-bleed square). Regenerate with `npm run icons`.
export default defineConfig({
  headLinkOptions: { preset: '2023' },
  preset: {
    transparent: { sizes: [64, 192, 512], favicons: [[48, 'favicon.ico']], padding: 0 },
    maskable: { sizes: [512], padding: 0, resizeOptions: { background: '#0F3550' } },
    apple: { sizes: [180], padding: 0, resizeOptions: { background: '#0F3550' } },
  },
  images: ['public/logo.svg'],
});
