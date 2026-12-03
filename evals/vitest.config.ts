import { fileURLToPath, URL } from 'node:url'
import { defineConfig } from 'vitest/config'

// Live evals (docs/09): real model calls with the key from .dev.vars, so they cost credits and
// never run in `pnpm test` or CI. Vite handles the Worker's `?raw` prompt imports.
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
  test: {
    name: 'evals',
    root: fileURLToPath(new URL('..', import.meta.url)),
    include: ['evals/**/*.eval.ts', 'evals/run.ts'],
    environment: 'node',
    testTimeout: 1_800_000,
    // One file at a time: the router eval, then the scenarios, so costs and output stay apart.
    fileParallelism: false,
  },
})
