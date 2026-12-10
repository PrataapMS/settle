import { fileURLToPath, URL } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { VitePWA } from 'vite-plugin-pwa'
import { licenceNotices } from './tools/licence-notices.ts'

// Cloudflare's always-pass Turnstile test site key; real keys are per environment (docs/12).
const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA'
const isMock = process.env.LLM_MODE === 'mock'
// Mock calls cost nothing, so the e2e flows get more calls than the deployed per-session cap.
const MOCK_LIMITS = {
  session_daily_calls: 40,
  session_daily_aux_calls: 100,
  session_daily_usd: 0.75,
  ip_daily_usd: 2,
  ip_daily_share: 0.7,
  global_daily_usd: 5,
  global_monthly_usd: 25,
}

export default defineConfig(({ command }) => ({
  plugins: [
    react(),
    tailwindcss(),
    cloudflare({
      // Local dev only: the build must keep wrangler.jsonc's production vars untouched.
      // The plugin deep-merges this into wrangler.jsonc, so list only the overrides.
      config:
        command === 'serve'
          ? {
              vars: {
                ENVIRONMENT: 'development',
                LLM_MODE: isMock ? 'mock' : 'live',
                TURNSTILE_SITE_KEY: TURNSTILE_TEST_SITE_KEY,
                ...(isMock ? { LIMITS: MOCK_LIMITS } : {}),
              },
            }
          : undefined,
    }),
    // docs/10, PWA: precache the app shell only; /api is never cached or served from the shell.
    VitePWA({
      // src/app/pwa.ts registers the worker through the Trusted Types policy and owns the prompt.
      injectRegister: false,
      registerType: 'prompt',
      filename: 'sw.js',
      // The glob below already precaches every icon.
      includeManifestIcons: false,
      manifest: {
        name: 'Settle',
        short_name: 'Settle',
        description: 'A local-first decision helper.',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        background_color: '#0b0f12',
        theme_color: '#0b0f12',
        icons: [
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Cloudflare answers /index.html with a redirect to /, which would fail the install, so
        // the shell is precached and served as /.
        manifestTransforms: [
          (entries) =>
            Promise.resolve({
              manifest: entries.map((entry) =>
                entry.url === 'index.html' ? { ...entry, url: '/' } : entry,
              ),
              warnings: [],
            }),
        ],
        navigateFallback: '/',
        // The licence notices are a plain file, not an app route.
        navigateFallbackDenylist: [/^\/api(\/|$)/, /^\/third-party-licenses\.txt$/],
        runtimeCaching: [],
        cleanupOutdatedCaches: true,
        // One self-contained sw.js: importScripts is a Trusted Types sink under the CSP.
        inlineWorkboxRuntime: true,
      },
    }),
    licenceNotices(),
  ],
  build: {
    // Inlined fonts become data: URIs, which the CSP's font-src 'self' blocks.
    assetsInlineLimit: (filePath: string) => (/\.woff2?$/.test(filePath) ? false : undefined),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
}))
