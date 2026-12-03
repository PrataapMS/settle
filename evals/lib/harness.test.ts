import { readdirSync, readFileSync } from 'node:fs'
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
const DIR = join(ROOT, 'evals', 'scenarios')
const load = (file: string) => Scenario.parse(JSON.parse(readFileSync(join(DIR, file), 'utf8')))
const S01 = load('S01.json')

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

  it('records a call that throws, counting it in latency but not in failure rates', async () => {
    const gateway = createMockGateway(conversation)
    const failing = {
      ...gateway,
      frameTurn: () => Promise.reject(new Error('The model took too long to answer.')),
    }
    const scenario: Scenario = { ...S01, messages: S01.messages.slice(0, 1), expect: [] }
    const result = checkScenario(scenario, await runScenario(scenario, { gateway: failing, clock }))

    expect(result.steps[0]!.calls.map((c) => [c.call, c.model, c.error])).toEqual([
      ['route', expect.any(String), undefined],
      ['frame', null, 'Error: The model took too long to answer.'],
    ])
    const metrics = summarize([scenario], [result])
    expect(metrics.thrown_calls).toEqual({ route: 0, frame: 1, decision: 0, meta: 0 })
    expect(metrics.latency_ms.frame).toEqual({ n: 1, p50: 250, p95: 250 })
    expect(metrics.first_attempt_failure_rate).toBeNull()
    expect(markdown('Run', [result], metrics)).toContain(
      '| Model calls that threw (in latency) | route 0, frame 1, decision 0, meta 0 |',
    )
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

  it('runs S11 (rewind, then a new fact) under the mock gateway', async () => {
    const S11 = load('S11.json')
    const result = checkScenario(S11, await run(S11))

    expect(result.failures).toEqual([])
    expect(result.steps[3]!.calls).toEqual([])
  })

  it('checks lists, bounds and values that must not change', async () => {
    const scenario: Scenario = {
      ...S01,
      expect: [
        { after: 2, outcome: ['clarify', 'meta'], gate: { id: 'g_stay', status: ['pass', 'fail'] } },
        { after: 4, ceiling_at_most: 'simulate', min_gates: 5, proposal_has: 'add_gates' },
        { after: 4, unchanged: ['ceiling', 'frame_version', 'weights', 'metric:emi'] },
        { after: 4, cause: 'rewind', base_v: 2, superseded: [3] },
        { after: 5, unchanged: ['ceiling', 'metric:emi'] },
      ],
    }
    const result = checkScenario(scenario, await run(scenario))

    expect(result.failures).toEqual([
      'after 2: outcome expected "clarify" or "meta", got "decision"',
      'after 2: gate g_stay expected "pass" or "fail", got "unknown"',
      'after 4: ceiling expected at most "simulate", got "prepare"',
      'after 4: gates expected at least 5, got 4',
      'after 4: pending proposal has no add_gates',
      'after 4: ceiling expected unchanged "recommend", got "prepare"',
      'after 4: frame_version expected unchanged 1, got 2',
      'after 4: metric:emi expected unchanged null, got 76368.4445',
      'after 4: cause expected "rewind", got "decision"',
      'after 4: base_v expected 2, got null',
      'after 4: superseded expected "[3]", got "[]"',
    ])
  })
})

describe('scenario files', () => {
  const files = readdirSync(DIR).filter((f) => f.endsWith('.json'))

  it('cover S01 to S11 (S12, import integrity, is a Playwright test)', () => {
    expect(files.sort()).toEqual(
      Array.from({ length: 11 }, (_, i) => `S${String(i + 1).padStart(2, '0')}.json`),
    )
  })

  it.each(files)('%s parses and is named after its id', (file) => {
    expect(`${load(file).id}.json`).toBe(file)
  })
})
