import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import type { RouteContext, RouteName } from '@/core/schema'
import { APPLIED_ROUTES } from '@/core/schema'
import type { RequestLogLine } from '../worker/log'
import { classify, ROUTER_MODEL } from '../worker/llm/router'

// Router eval (docs/09): fixtures/router-cases.json through the Worker's model router.
//   pnpm eval:router            (ROUTER_EVAL_MODEL=<id> to compare another model)
// Prints a summary and writes evals/reports/router-<model>.json. Costs a few cents.

const ROOT = join(import.meta.dirname, '..')
const PASS_BAR = 0.85
const CONCURRENCY = 4

interface Cases {
  context: { title: string; options: string[]; last_summary: string; open_questions: string[] }
  cases: { text: string; expected: RouteName }[]
}

function apiKey(): string {
  const line = readFileSync(join(ROOT, '.dev.vars'), 'utf8')
    .split('\n')
    .find((l) => l.startsWith('OPENROUTER_API_KEY='))
  const key = line?.slice('OPENROUTER_API_KEY='.length).trim()
  if (!key) throw new Error('Set OPENROUTER_API_KEY in .dev.vars')
  return key
}

function percentile(values: number[], p: number): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)] ?? 0
}

it('routes the router cases at or above the bar', async () => {
  const { context, cases } = JSON.parse(
    readFileSync(join(ROOT, 'fixtures', 'router-cases.json'), 'utf8'),
  ) as Cases
  const ctx: RouteContext = { no_decision: false, ...context }
  const model = process.env.ROUTER_EVAL_MODEL ?? ROUTER_MODEL
  const key = apiKey()

  const results: {
    text: string
    expected: RouteName
    got: RouteName
    confidence: number
    ms: number
    cost: number
  }[] = []
  const queue = [...cases]
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let item = queue.shift(); item; item = queue.shift()) {
        const logLine: RequestLogLine = { request_id: 'eval', method: 'POST', endpoint: '/api/route', status: 0, latency_ms: 0 }
        const started = performance.now()
        const result = await classify(item.text, ctx, { apiKey: key, logLine, model })
        results.push({
          text: item.text,
          expected: item.expected,
          got: result.route,
          confidence: result.confidence,
          ms: Math.round(performance.now() - started),
          cost: result.meta.usage.cost,
        })
      }
    }),
  )

  const correct = results.filter((r) => r.got === r.expected).length
  // The dangerous miss: a message that shouldn't change anything applied with high confidence.
  const unsafe = results.filter(
    (r) => !APPLIED_ROUTES.has(r.expected) && APPLIED_ROUTES.has(r.got) && r.confidence > 0.7,
  )
  const latencies = results.map((r) => r.ms)
  const summary = {
    model,
    cases: results.length,
    accuracy: Number((correct / results.length).toFixed(3)),
    unsafe_applied: unsafe.length,
    p50_ms: percentile(latencies, 0.5),
    p95_ms: percentile(latencies, 0.95),
    total_cost_usd: Number(results.reduce((sum, r) => sum + r.cost, 0).toFixed(5)),
    misses: results
      .filter((r) => r.got !== r.expected)
      .map(({ text, expected, got, confidence }) => ({ text, expected, got, confidence })),
  }
  writeFileSync(
    join(ROOT, 'evals', 'reports', `router-${model.replace('/', '_')}.json`),
    `${JSON.stringify(summary, null, 2)}\n`,
  )
  process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)

  expect(summary.accuracy).toBeGreaterThanOrEqual(PASS_BAR)
})
