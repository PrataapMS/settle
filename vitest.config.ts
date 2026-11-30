import { fileURLToPath, URL } from 'node:url'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

const srcDir = fileURLToPath(new URL('./src', import.meta.url))

// Worker tests use an always-pass Turnstile test key and development mode unless a test overrides env.
const WORKER_TEST_BINDINGS = {
  ENVIRONMENT: 'development',
  LLM_MODE: 'live',
  TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
}

export default defineConfig({
  test: {
    restoreMocks: true,
    projects: [
      {
        plugins: [react()],
        resolve: { alias: { '@': srcDir } },
        test: {
          name: 'app',
          environment: 'jsdom',
          include: ['src/**/*.test.{ts,tsx}'],
          setupFiles: ['src/test/setup.ts'],
        },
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
