import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createMockGateway } from '@/api/mock'
import type { ScriptedConversation } from '@/core/mock'
import { runScenario } from './harness'
import { checkScenario, compact, markdown, passBar, reportName, summarize } from './report'
import { Scenario } from './scenario'

const ROOT = join(import.meta.dirname, '..', '..')
const conversation = JSON.parse(
  readFileSync(join(ROOT, 'fixtures', 'rent-or-buy', 'conversation.json'), 'utf8'),
) as ScriptedConversation
const S01 = Scenario.parse(
  JSON.parse(readFileSync(join(ROOT, 'evals', 'scenarios', 'S01.json'), 'utf8')),
)

let tick = Date.parse('2026-12-01T10:00:00Z')
const clock = () => (tick += 250)
const run = (scenario: Scenario) =>
  runScenario(scenario, { gateway: createMockGateway(conversation), clock })

describe('scenario harness', () => {
  it('replays S01 through the turn runner and passes every expectation', async () => {
    const result = checkScenario(S01, await run(S01))

    expect(result.failures).toEqual([])
    expect(result.steps.map((s) => [s.outcome, s.route, s.applied, s.state?.v])).toEqual([
      ['frame_review', 'new_decision', true, 1],
      ['decision', 'adds_evidence', true, 2],
      ['clarify', 'too_vague', false, 2],
      ['decision', 'adds_evidence', true, 3],
      ['meta', 'meta', false, 3],
    ])
    // "/transparency" is answered by the rule router: no model call.
    expect(result.steps[4]!.calls).toEqual([])
    expect(result.steps[0]!.calls.map((c) => c.call)).toEqual(['route', 'frame'])
  })

  it('reports each expectation that does not hold', async () => {
    const scenario: Scenario = {
      ...S01,
      expect: [
        { after: 1, state_v: 2, ceiling: 'prepare' },
        { after: 4, leader: 'buy', gate: { id: 'afford', status: 'fail' } },
        { after: 9, applied: true },
      ],
    }
    const result = checkScenario(scenario, await run(scenario))

    expect(result.pass).toBe(false)
    expect(result.failures).toEqual([
      'after 1: state_v expected 2, got 1',
      'after 1: ceiling expected "prepare", got "recommend"',
      'after 4: gate afford expected "fail", got "pass"',
      'after 4: leader expected "buy", got rent',
      'after 9: no such message',
    ])
  })

  it('records an error and keeps going when the gateway throws', async () => {
    const gateway = createMockGateway(conversation)
    const failing = { ...gateway, route: () => Promise.reject(new Error('offline')) }
    const scenario: Scenario = { ...S01, messages: S01.messages.slice(0, 2) }
    const result = await runScenario(scenario, { gateway: failing, clock })

    expect(result.steps.map((s) => [s.outcome, s.error])).toEqual([
      ['error', 'Error: offline'],
      ['error', 'Error: offline'],
    ])
  })

  it('summarizes runs into the docs/09 metrics and names the report', async () => {
    const result = checkScenario(S01, await run(S01))
    const metrics = summarize([S01], [result])

    expect(metrics.scenarios).toEqual({ total: 1, passed: 1 })
    expect(metrics.route_accuracy).toEqual({ correct: 5, total: 5, rate: 1 })
    expect(metrics.unsafe_applied).toBe(0)
    expect(metrics.first_attempt_failure_rate).toBe(0)
    expect(metrics.invariant_failures).toBe(0)
    expect(metrics.latency_ms.route).toEqual({ n: 4, p50: 250, p95: 250 })
    expect(metrics.latency_ms.meta.n).toBe(0)
    expect(passBar(metrics).every((b) => b.pass)).toBe(true)
    expect(reportName('2026-12-01', [result])).toMatch(/^2026-12-01-.+-decision-turn@1_frame-turn@1_/)
    expect(markdown('Run', [result], metrics)).toContain('| S01 Rent or buy, full path | pass |')
    expect(compact(result).steps[3]!.state).toMatchObject({ v: 3, ceiling: 'prepare' })
  })

  it('counts an applied message the scenario expected to stay out as unsafe', async () => {
    const scenario: Scenario = { ...S01, expect: [{ after: 2, applied: false }] }
    const result = checkScenario(scenario, await run(scenario))

    expect(summarize([scenario], [result]).unsafe_applied).toBe(1)
  })
})
