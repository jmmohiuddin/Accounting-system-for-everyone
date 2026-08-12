/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    // Makes the app installable (home screen icon, standalone window) and
    // is the foundation for later wrapping it as a Play Store listing via
    // a Trusted Web Activity — same app, same UI, no separate codebase to
    // drift out of sync (founder decision, DECISIONS.md "PWA over native
    // app" 2026-08-12).
    //
    // Deliberately does NOT cache anything under /api/ — no runtimeCaching
    // rule is registered for it, so every API call always goes to the
    // network untouched. A financial app must never let a founder look at
    // a stale balance while offline and believe it's current; only the
    // static app shell (JS/CSS/icons) is precached for fast installed-app
    // loading.
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      workbox: {
        // Defense in depth: SPA routing (offline navigation) must never
        // fall back to index.html for an /api/ URL.
        navigateFallbackDenylist: [/^\/api\//],
      },
      manifest: {
        name: 'Nimikh — Founder Financial OS',
        short_name: 'Nimikh',
        description: 'Private founder financial operating system.',
        start_url: '/',
        display: 'standalone',
        theme_color: '#D85A30',
        background_color: '#F8F5F2',
        icons: [
          {
            src: '/brand/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/brand/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
        ],
      },
    }),
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      // Keeps the browser same-origin during dev; the real deployment will
      // sit behind its own reverse proxy per Architecture SEC-04.
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
  },
});
