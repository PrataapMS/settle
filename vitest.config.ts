import { fileURLToPath, URL } from 'node:url'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const srcDir = fileURLToPath(new URL('./src', import.meta.url))

// Worker tests run in development mode with Cloudflare's always-pass Turnstile test keys,
// unless a test overrides env.
const WORKER_TEST_BINDINGS = {
  ENVIRONMENT: 'development',
  LLM_MODE: 'live',
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
  SESSION_SECRET: 'test-session-secret-aaaaaaaaaaaaaaaaaaaaaaaaaa',
  SESSION_SECRET_PREVIOUS: '',
  IP_HASH_SECRET: 'test-ip-hash-secret-bbbbbbbbbbbbbbbbbbbbbbbbbb',
  // Off unless a test turns it on, whatever wrangler.jsonc and .dev.vars say.
  JEV_TURN_CHECK: false,
  // Fixed test limits, so tuning the deployed limits in wrangler.jsonc doesn't move the tests.
  LIMITS: {
    session_daily_calls: 40,
    session_daily_aux_calls: 100,
    session_daily_usd: 0.75,
    ip_daily_usd: 2,
    ip_daily_share: 0.7,
    global_daily_usd: 5,
    global_monthly_usd: 25,
  },
}

export default defineConfig({
  test: {
    restoreMocks: true,
    // The Worker writes a log line per request; show logs only for failing tests.
    silent: 'passed-only',
    projects: [
      {
        plugins: [react()],
        resolve: { alias: { '@': srcDir } },
        test: {
          name: 'app',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}', 'evals/**/*.test.ts'],
          setupFiles: ['src/test/setup.ts'],
        },
      },
      {
        // Golden fixtures (docs/09): the engine against the reference engine's expected files.
        resolve: { alias: { '@/core': `${srcDir}/core` } },
        test: { name: 'golden', environment: 'node', include: ['tests/golden/**/*.test.ts'] },
      },
      {
        plugins: [
          cloudflareTest({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: { bindings: WORKER_TEST_BINDINGS },
          }),
        ],
        resolve: { alias: { '@/core': `${srcDir}/core` } },
        test: {
          name: 'worker',
          include: ['tests/worker/**/*.test.ts'],
          globalSetup: ['tests/worker/build-assets.ts'],
        },
      },
    ],
  },
})
