import 'fake-indexeddb/auto'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { runScenario } from './lib/harness'
import { createHttpGateway } from './lib/http-gateway'
import {
  checkScenario,
  compact,
  markdown,
  passBar,
  reportName,
  summarize,
  type ScenarioResult,
} from './lib/report'
import { Scenario } from './lib/scenario'

// Scenario evals (docs/09, evals/scenarios.md), driving src/app/turn.ts against the real Worker.
//   pnpm eval                       router eval, then every scenario (live models, costs credits)
//   pnpm eval:scenarios             scenarios only; EVAL_SCENARIOS=S01,S03 picks some
//   LLM_MODE=mock pnpm eval:scenarios   a free run against the mock Worker (checks the harness)
// Starts a dev server in-process unless EVAL_BASE_URL points at one (`pnpm dev`). EVAL_MODEL
// picks a reasoning model from the allowlist. Writes evals/reports/<date>-<model>-<prompts>.*

const ROOT = join(import.meta.dirname, '..')
const DIR = join(ROOT, 'evals', 'scenarios')
const MOCK = process.env.LLM_MODE === 'mock'

function loadScenarios(): Scenario[] {
  const wanted = process.env.EVAL_SCENARIOS?.split(',').map((s) => s.trim())
  return readdirSync(DIR)
    .filter((file) => file.endsWith('.json'))
    .sort()
    .map((file) => Scenario.parse(JSON.parse(readFileSync(join(DIR, file), 'utf8'))))
    .filter((s) => !wanted || wanted.includes(s.id))
}

let baseUrl = process.env.EVAL_BASE_URL ?? ''
let close: () => Promise<void> = () => Promise.resolve()

beforeAll(async () => {
  if (baseUrl) return
  const { createServer } = await import('vite')
  const server = await createServer({
    configFile: join(ROOT, 'vite.config.ts'),
    root: ROOT,
    logLevel: 'warn',
    server: { port: 5199, strictPort: false },
  })
  await server.listen()
  baseUrl = server.resolvedUrls?.local[0] ?? 'http://localhost:5199/'
  close = () => server.close()
}, 120_000)

// Each scenario is its own test with its own timeout, so a slow one fails alone and the dev
// server stays up for the rest. Vitest runs them in order; the report is written last.
const SCENARIO_TIMEOUT_MS = 20 * 60_000
const scenarios = loadScenarios()
const results: ScenarioResult[] = []

afterAll(() => close())

for (const [i, scenario] of scenarios.entries()) {
  it(
    `${scenario.id} ${scenario.title}`,
    async () => {
      // A fresh browser per scenario: its own session and client IP.
      const gateway = createHttpGateway(baseUrl, `198.51.100.${(Date.now() + i) % 250}`)
      const model = process.env.EVAL_MODEL
      const run = await runScenario(scenario, {
        gateway,
        clock: () => Date.now(),
        ...(model ? { model } : {}),
      })
      const result = checkScenario(scenario, run)
      results.push(result)
      expect(result.failures).toEqual([])
    },
    SCENARIO_TIMEOUT_MS,
  )
}

it('meets the pass bar', () => {
  expect(results.length).toBeGreaterThan(0)
  const metrics = summarize(scenarios, results)
  const date = new Date().toISOString().slice(0, 10)
  const name = `${reportName(date, results)}${MOCK ? '-mock' : ''}`
  const title = `Scenario evals ${date}${MOCK ? ' (mock Worker)' : ''}`
  const summary = markdown(title, results, metrics)
  writeFileSync(
    join(ROOT, 'evals', 'reports', `${name}.json`),
    `${JSON.stringify({ date, mock: MOCK, metrics, results: results.map(compact) }, null, 2)}\n`,
  )
  writeFileSync(join(ROOT, 'evals', 'reports', `${name}.md`), summary)
  process.stdout.write(`\n${summary}\n`)

  expect(passBar(metrics).filter((b) => !b.pass)).toEqual([])
})
