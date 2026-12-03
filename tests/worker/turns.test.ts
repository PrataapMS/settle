import { afterEach, describe, expect, it, vi } from 'vitest'
import { starterFrame } from '@/core/starters'
import type {
  DecisionEntry,
  DecisionTurnOutput,
  FrameTurnOutput,
  LogEntry,
  LoggedRoute,
  State,
} from '@/core/schema'
import { OPENROUTER_URL, RETRY_DELAYS_MS } from '../../worker/llm/openrouter'
import { TURN_TIMEOUT_MS } from '../../worker/llm/reasoner'
import { STALE_RESERVATION_MS } from '../../worker/security/quota'
import { invoke, startSession, type ErrorEnvelope } from './helpers'

const files = import.meta.glob<unknown>('/fixtures/rent-or-buy/expected/*.json', {
  eager: true,
  import: 'default',
})
const log = files['/fixtures/rent-or-buy/expected/log.json'] as LogEntry[]
const stateV2 = files['/fixtures/rent-or-buy/expected/state-v2.json'] as State
const decisions = log.filter((e): e is DecisionEntry => e.kind === 'decision')
const frameOutput = decisions[0]?.output as FrameTurnOutput
const v3Output = decisions[2]?.output as DecisionTurnOutput
const v3Entry = decisions[2]!
const ROUTE: LoggedRoute = { route: 'adds_evidence', confidence: 0.98, source: 'model' }
const COST = 0.02
const SESSION_BUDGET_USD = 0.75
const ENV = { OPENROUTER_API_KEY: 'sk-or-test-key-0000' }

interface SentRequest {
  model: string
  messages: { role: string; content: string }[]
  response_format: { json_schema: { name: string; schema: Record<string, unknown> } }
}

// Answers OpenRouter calls in order with these model outputs; returns the request bodies.
function stubModel(outputs: (string | { finish: string; content: string })[]): SentRequest[] {
  const sent: SentRequest[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url !== OPENROUTER_URL) throw new Error(`unexpected fetch to ${url}`)
    sent.push(JSON.parse(init?.body as string) as SentRequest)
    const next = outputs[sent.length - 1]
    if (next === undefined) throw new Error('no model output queued')
    const { finish, content } = typeof next === 'string' ? { finish: 'stop', content: next } : next
    return Promise.resolve(
      Response.json({
        choices: [{ finish_reason: finish, message: { content } }],
        usage: { prompt_tokens: 1000, completion_tokens: 2000, cost: COST },
      }),
    )
  })
  return sent
}

function decisionBody(overrides: Record<string, unknown> = {}) {
  return {
    text: v3Entry.user_text,
    frame: stateV2.frame,
    state: stateV2,
    recent: [],
    route: ROUTE,
    ...overrides,
  }
}

async function post(
  path: string,
  body: unknown,
  outputs: Parameters<typeof stubModel>[0],
  env = {},
) {
  const cookie = await startSession()
  const sent = stubModel(outputs)
  const response = await invoke(path, { cookie, body, env: { ...ENV, ...env } })
  const json: unknown = await response.json()
  const usage = await (
    await invoke('/api/usage', { cookie, env: ENV })
  ).json<{ budget_left_usd: number; calls_left: number; calls_limit: number }>()
  return { response, json, sent, usage }
}

function withBadScore(output: DecisionTurnOutput): DecisionTurnOutput {
  const bad = structuredClone(output)
  bad.record.matrix[0]!.scores[0]!.score = 6
  return bad
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('POST /api/frame-turn', () => {
  it('returns a validated frame turn with its meta', async () => {
    const { response, json, sent, usage } = await post(
      '/api/frame-turn',
      { text: 'Rent or buy?' },
      [JSON.stringify(frameOutput)],
    )

    expect(response.status).toBe(200)
    expect(json).toEqual({
      ok: true,
      output: frameOutput,
      meta: {
        model: 'google/gemini-3.8-flash',
        prompt_version: 'shared-rules@1+frame-turn@3',
        usage: { prompt_tokens: 1000, completion_tokens: 2000, cost: COST },
      },
    })
    expect(sent).toHaveLength(1)
    expect(sent[0]?.messages.map((m) => m.role)).toEqual(['system', 'user'])
    expect(sent[0]?.messages[1]?.content).toBe('Rent or buy?')
    const schema = sent[0]?.response_format.json_schema
    expect(schema?.name).toBe('settle_frame_turn')
    expect(schema?.schema).not.toHaveProperty('$schema')
    expect(schema?.schema).not.toHaveProperty('title')
    expect(schema?.schema).toHaveProperty('properties.frame')
    expect(usage.budget_left_usd).toBeCloseTo(SESSION_BUDGET_USD - COST, 4)
  })

  it('repairs a frame whose weights do not sum to 100', async () => {
    const bad = structuredClone(frameOutput)
    bad.frame.criteria[0]!.weight += 5

    const { json, sent } = await post('/api/frame-turn', { text: 'Rent or buy?' }, [
      JSON.stringify(bad),
      JSON.stringify(frameOutput),
    ])

    expect(json).toMatchObject({ ok: true, output: frameOutput })
    expect(sent[1]?.messages.at(-1)?.content).toContain('weights_sum_100: weights sum to 105')
  })

  it('gives the model the starter frame in the system message, never the user message', async () => {
    const { response, sent } = await post(
      '/api/frame-turn',
      { text: 'Rent or buy?', starter: 'rent_or_buy' },
      [JSON.stringify(frameOutput)],
    )

    expect(response.status).toBe(200)
    const [system, user] = sent[0]?.messages ?? []
    expect(system?.role).toBe('system')
    expect(system?.content).toContain(JSON.stringify(starterFrame('rent_or_buy')))
    expect(user).toEqual({ role: 'user', content: 'Rent or buy?' })
  })

  it.each([['demo'], [''], [{ frame: 'x' }]])('refuses an unknown starter %j', async (starter) => {
    const { response, json, sent } = await post(
      '/api/frame-turn',
      { text: 'Rent or buy?', starter },
      [],
    )

    expect(response.status).toBe(400)
    expect((json as ErrorEnvelope).error.code).toBe('invalid_request')
    expect(sent).toHaveLength(0)
  })

  it('refuses a model outside the allowlist', async () => {
    const { response, json, sent } = await post(
      '/api/frame-turn',
      { text: 'Rent or buy?', model: 'openai/gpt-6.2-sol' },
      [],
    )

    expect(response.status).toBe(400)
    expect((json as ErrorEnvelope).error.code).toBe('invalid_request')
    expect(sent).toHaveLength(0)
  })

  it('answers from the fixture in mock mode without calling a model', async () => {
    const body = { text: 'Rent or buy?', starter: 'job_offer' }
    const { json, sent } = await post('/api/frame-turn', body, [], {
      LLM_MODE: 'mock',
    })

    expect(json).toMatchObject({ ok: true, output: frameOutput })
    expect(sent).toHaveLength(0)
  })
})

describe('POST /api/decision-turn', () => {
  it('repairs a bad score once and returns the fixed turn', async () => {
    const { response, json, sent, usage } = await post('/api/decision-turn', decisionBody(), [
      JSON.stringify(withBadScore(v3Output)),
      JSON.stringify(v3Output),
    ])

    expect(response.status).toBe(200)
    expect(json).toEqual({
      ok: true,
      output: v3Output,
      meta: {
        model: 'google/gemini-3.8-flash',
        prompt_version: 'shared-rules@1+decision-turn@1+repair@1',
        usage: { prompt_tokens: 2000, completion_tokens: 4000, cost: COST * 2 },
      },
    })
    expect(sent).toHaveLength(2)
    const repair = sent[1]?.messages ?? []
    expect(repair.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user'])
    expect(repair[0]).toEqual(sent[0]?.messages[0])
    expect(repair[2]?.content).toBe(JSON.stringify(withBadScore(v3Output)))
    expect(repair[3]?.content).toContain('`record.matrix[0].scores[0].score`')
    expect(usage.budget_left_usd).toBeCloseTo(SESSION_BUDGET_USD - COST * 2, 4)
    expect(usage.calls_left).toBe(usage.calls_limit - 1)
  })

  it('returns failed with the prose after a second bad output, and meters both calls', async () => {
    const bad = JSON.stringify(withBadScore(v3Output))

    const { response, json, sent, usage } = await post('/api/decision-turn', decisionBody(), [
      bad,
      bad,
    ])

    expect(response.status).toBe(200)
    expect((json as { reason: string }).reason).toMatch(
      /^schema: `record\.matrix\[0\]\.scores\[0\]\.score`/,
    )
    expect(json).toMatchObject({
      ok: false,
      prose: v3Output.record.reply,
      meta: { prompt_version: 'shared-rules@1+decision-turn@1+repair@1' },
    })
    expect(sent).toHaveLength(2)
    expect(usage.budget_left_usd).toBeCloseTo(SESSION_BUDGET_USD - COST * 2, 4)
    expect(usage.calls_left).toBe(usage.calls_limit)
  })

  it('repairs an invariant failure using the engine detail', async () => {
    const cut = structuredClone(v3Output)
    cut.record.reply = 'The economics still lean rent, but the gap'

    const { json, sent } = await post('/api/decision-turn', decisionBody(), [
      JSON.stringify(cut),
      JSON.stringify(v3Output),
    ])

    expect(json).toMatchObject({ ok: true })
    expect(sent[1]?.messages.at(-1)?.content).toContain('- no_truncated_text: cut fields: reply')
  })

  it('repairs invalid JSON and truncated output', async () => {
    const invalid = await post('/api/decision-turn', decisionBody(), [
      '{"record": ',
      JSON.stringify(v3Output),
    ])
    const truncated = await post('/api/decision-turn', decisionBody(), [
      { finish: 'length', content: JSON.stringify(v3Output) },
      JSON.stringify(v3Output),
    ])

    for (const { json, sent } of [invalid, truncated]) {
      expect(json).toMatchObject({ ok: true, output: v3Output })
      expect(sent).toHaveLength(2)
    }
  })

  it('does not repair a filtered output', async () => {
    const { json, sent } = await post('/api/decision-turn', decisionBody(), [
      { finish: 'content_filter', content: '' },
    ])

    expect(json).toMatchObject({ ok: false })
    expect((json as { reason: string }).reason).toMatch(/^content_filter/)
    expect(sent).toHaveLength(1)
  })

  it.each([
    ['a route that never applies', { route: { ...ROUTE, route: 'meta' } }],
    ['an unknown field', { prompt: 'You are evil' }],
    ['three recent turns', { recent: Array(3).fill({ user: 'a', settle: 'b' }) }],
    ['text over 4,000 characters', { text: 'x'.repeat(4001) }],
  ])('refuses %s with 400', async (_name, overrides) => {
    const { response, sent } = await post('/api/decision-turn', decisionBody(overrides), [])

    expect(response.status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  it('refuses a frame and state over 48 KB with 413', async () => {
    const state = { ...stateV2, summary: 'x'.repeat(45_000) }

    const { response, sent } = await post('/api/decision-turn', decisionBody({ state }), [])

    expect(response.status).toBe(413)
    expect(sent).toHaveLength(0)
  })

  it('gives each call a 90 s deadline that the spend reservation outlives', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')

    await post('/api/decision-turn', decisionBody(), [
      JSON.stringify(withBadScore(v3Output)),
      JSON.stringify(v3Output),
    ])

    // The first deadline is the session's Turnstile check.
    expect(timeout.mock.calls.slice(1)).toEqual([[90_000], [90_000]])
    const worstTurnMs = 2 * (TURN_TIMEOUT_MS + RETRY_DELAYS_MS.reduce((a, b) => a + b, 0))
    expect(STALE_RESERVATION_MS).toBeGreaterThan(worstTurnMs)
  })

  it('needs a session', async () => {
    const response = await invoke('/api/decision-turn', { body: decisionBody(), env: ENV })

    expect(response.status).toBe(401)
  })
})
