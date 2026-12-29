import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/reader/',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      // The manifest link carries crossorigin="use-credentials", so the request sends the
      // Cloudflare Access cookie and is not redirected to the sign-in page.
      useCredentials: true,
      manifest: {
        name: 'Read · myargus',
        short_name: 'Read',
        start_url: '/reader/',
        scope: '/reader/',
        display: 'standalone',
        theme_color: '#f5f7f8',
        background_color: '#f5f7f8',
        icons: [
          { src: '/reader/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/reader/icon-512.png', sizes: '512x512', type: 'image/png' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
        // The optional DS fonts are fetched when a visitor chooses them, not precached for everyone.
        globIgnores: ['fonts/ds/**'],
        runtimeCaching: [
          {
            urlPattern: /\/fonts\/ds\/.*\.woff2$/,
            handler: 'CacheFirst',
            options: {
              cacheName: 'ds-fonts',
              cacheableResponse: { statuses: [200] },
              expiration: { maxEntries: 8 },
            },
          },
          {
            // The offline prefetch's body request: IndexedDB holds those rows, and its URL varies
            // with the missing ids, so caching it would pile up article bodies. Must stay first.
            urlPattern:
              /^https:\/\/[^/]*\.supabase\.co\/rest\/v1\/articles\?select=[^&]*content_html[^&]*&id=in\.\(/,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/.*\.supabase\.co\//,
            handler: 'NetworkFirst',
            options: {
              cacheName: 'supabase-api',
              networkTimeoutSeconds: 5,
              cacheableResponse: { statuses: [0, 200] },
            },
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@myargus/db': path.resolve(import.meta.dirname, '../../packages/db/src/index.ts'),
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
