import { afterEach, describe, expect, it, vi } from 'vitest'
import type { State } from '@/core/schema'
import { OPENROUTER_URL } from '../../worker/llm/openrouter'
import { invoke, startSession } from './helpers'

const [stateV2] = Object.values(
  import.meta.glob<State>('/fixtures/rent-or-buy/expected/state-v2.json', {
    eager: true,
    import: 'default',
  }),
) as [State]
const ENV = { OPENROUTER_API_KEY: 'sk-or-test-key-0000' }
const COST = 0.004
const SESSION_BUDGET_USD = 0.75

interface SentRequest {
  model: string
  max_tokens: number
  messages: { role: string; content: string }[]
  response_format?: unknown
}

function stubModel(content: string, finish = 'stop'): SentRequest[] {
  const sent: SentRequest[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url !== OPENROUTER_URL) throw new Error(`unexpected fetch to ${url}`)
    sent.push(JSON.parse(init?.body as string) as SentRequest)
    return Promise.resolve(
      Response.json({
        choices: [{ finish_reason: finish, message: { content } }],
        usage: { prompt_tokens: 3000, completion_tokens: 400, cost: COST },
      }),
    )
  })
  return sent
}

async function ask(body: unknown, model: { content: string; finish?: string }, env = {}) {
  const cookie = await startSession()
  const sent = stubModel(model.content, model.finish)
  const response = await invoke('/api/meta', { cookie, body, env: { ...ENV, ...env } })
  const json = await response.json<Record<string, unknown>>()
  const usage = await (
    await invoke('/api/usage', { cookie, env: ENV })
  ).json<{ budget_left_usd: number }>()
  return { response, json, sent, usage }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('POST /api/meta', () => {
  it('answers in prose from the state with the meta-answer prompt', async () => {
    const question = 'Why is the ceiling only recommend?'

    const { response, json, sent, usage } = await ask(
      { question, state: stateV2 },
      { content: '  The ceiling is recommend because two protective gates are unknown.\n' },
    )

    expect(response.status).toBe(200)
    expect(json).toEqual({
      answer: 'The ceiling is recommend because two protective gates are unknown.',
      meta: {
        model: 'google/gemini-3.8-flash',
        prompt_version: 'meta-answer@1',
        usage: { prompt_tokens: 3000, completion_tokens: 400, cost: COST },
      },
    })
    expect(sent[0]).not.toHaveProperty('response_format')
    expect(sent[0]?.max_tokens).toBe(3000)
    expect(sent[0]?.messages[0]?.content).toMatch(/^You explain an existing decision analysis\./)
    expect(sent[0]?.messages[1]).toEqual({ role: 'user', content: question })
    expect(usage.budget_left_usd).toBeCloseTo(SESSION_BUDGET_USD - COST, 4)
  })

  it('replaces a cut-off answer and still meters it', async () => {
    const { json, usage } = await ask(
      { question: 'Why?', state: stateV2 },
      { content: 'The ceiling is', finish: 'length' },
    )

    expect(json.answer).toMatch(/^Settle could not answer that just now\./)
    expect(usage.budget_left_usd).toBeCloseTo(SESSION_BUDGET_USD - COST, 4)
  })

  it('answers from the fixture script in mock mode', async () => {
    const { json, sent } = await ask(
      { question: 'Why?', state: stateV2 },
      { content: '' },
      { LLM_MODE: 'mock' },
    )

    expect(json.answer).toMatch(/demo model/)
    expect(sent).toHaveLength(0)
  })

  it.each([
    ['a missing state', { question: 'Why?' }],
    ['a model id', { question: 'Why?', state: stateV2, model: 'x' }],
    ['a question over 4,000 characters', { question: 'x'.repeat(4001), state: stateV2 }],
  ])('refuses %s with 400', async (_name, body) => {
    const { response, sent } = await ask(body, { content: 'x' })

    expect(response.status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  it('refuses a state over 48 KB with 413', async () => {
    const state = { ...stateV2, summary: 'x'.repeat(50_000) }

    const { response, sent } = await ask({ question: 'Why?', state }, { content: 'x' })

    expect(response.status).toBe(413)
    expect(sent).toHaveLength(0)
  })
})
