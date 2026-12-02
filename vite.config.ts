import { fileURLToPath, URL } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// Cloudflare's always-pass Turnstile test site key; real keys are per environment (docs/12).
const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA'
const isMock = process.env.LLM_MODE === 'mock'
// Mock calls cost nothing, so the e2e flows get more calls than the deployed per-session cap.
const MOCK_LIMITS = {
  session_daily_calls: 40,
  session_daily_usd: 0.75,
  ip_daily_usd: 2,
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
