import { defineConfig, devices } from '@playwright/test'

// Two servers: the flows run against `pnpm dev:mock` (the Worker with the scripted model), and
// the CSP, header and theme checks run against the production build, which serves `_headers`.
const PREVIEW_PORT = 4173
const MOCK_PORT = 5181
const isCI = Boolean(process.env.CI)

const desktop = devices['Desktop Chrome']
const phone = { ...devices['Desktop Chrome'], viewport: { width: 390, height: 844 } }
const preview = `http://localhost:${PREVIEW_PORT}`
const mock = `http://localhost:${MOCK_PORT}`
const flows = /flows\.spec\.ts/

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
    // Colour transitions would otherwise let axe sample mid-animation contrast.
    reducedMotion: 'reduce',
  },
  projects: [
    { name: 'desktop', testIgnore: flows, use: { ...desktop, baseURL: preview } },
    { name: 'phone', testIgnore: flows, use: { ...phone, baseURL: preview } },
    { name: 'flows-desktop', testMatch: flows, use: { ...desktop, baseURL: mock } },
    { name: 'flows-phone', testMatch: flows, use: { ...phone, baseURL: mock } },
  ],
  webServer: [
    {
      command: `pnpm build && pnpm preview --port ${PREVIEW_PORT} --strictPort`,
      url: preview,
      reuseExistingServer: !isCI,
      timeout: 120_000,
    },
    {
      // Never reused: a dev server already on this port could be running live models.
      command: `pnpm dev:mock --port ${MOCK_PORT} --strictPort`,
      url: mock,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
