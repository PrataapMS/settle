import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RouteContext } from '@/core/schema'
import { OPENROUTER_URL } from '../../worker/llm/openrouter'
import { JEV_MODEL, ROUTER_MODEL } from '../../worker/llm/router'
import { invoke, startSession } from './helpers'

const ENV = { OPENROUTER_API_KEY: 'sk-or-test-key-0000' }
const COST = 0.0002
const CTX: RouteContext = {
  no_decision: false,
  title: 'Rent or buy a house',
  options: ['rent', 'buy'],
  last_summary: 'Rent stays the default.',
  open_questions: ['How long would you stay?'],
}

interface SentRequest {
  model: string
  max_tokens: number
  messages: { role: string; content: string }[]
  response_format: { json_schema: { name: string } }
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
        usage: { prompt_tokens: 600, completion_tokens: 30, cost: COST },
      }),
    )
  })
  return sent
}

const output = (route: string, confidence = 0.9) =>
  JSON.stringify({ route, confidence, reason: 'Gives a new fact.' })

async function route(
  text: string,
  ctx: RouteContext,
  model: { content: string; finish?: string },
  env = {},
) {
  const cookie = await startSession()
  const sent = stubModel(model.content, model.finish)
  const response = await invoke('/api/route', {
    cookie,
    body: { text, ctx },
    env: { ...ENV, ...env },
  })
  return { response, json: await response.json<Record<string, unknown>>(), sent }
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('POST /api/route', () => {
  it('classifies a message with the router model and prompt', async () => {
    const { response, json, sent } = await route('Comparable rent is 42,000.', CTX, {
      content: output('adds_evidence', 0.93),
    })

    expect(response.status).toBe(200)
    expect(json).toEqual({
      route: 'adds_evidence',
      confidence: 0.93,
      reason: 'Gives a new fact.',
      source: 'model',
      meta: {
        model: 'google/gemini-3.1-flash-lite',
        prompt_version: 'router@1',
        usage: { prompt_tokens: 600, completion_tokens: 30, cost: COST },
      },
    })
    expect(sent[0]).toMatchObject({
      model: 'google/gemini-3.1-flash-lite',
      max_tokens: 300,
      response_format: { json_schema: { name: 'settle_route' } },
    })
    expect(sent[0]?.messages[0]?.content).toContain('The current decision: Rent or buy a house')
    expect(sent[0]?.messages[1]).toEqual({ role: 'user', content: 'Comparable rent is 42,000.' })
  })

  it('keeps the 45 s deadline', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')

    await route('Comparable rent is 42,000.', CTX, { content: output('adds_evidence') })

    // The first deadline is the session's Turnstile check.
    expect(timeout.mock.calls.slice(1)).toEqual([[45_000]])
  })

  it.each([
    ['adds_evidence', 'new_decision'],
    ['new_decision', 'new_decision'],
    ['meta', 'too_vague'],
    ['off_topic', 'too_vague'],
  ])('without a decision, maps %s to %s', async (got, expected) => {
    const { json } = await route(
      'Should I move cities?',
      { no_decision: true },
      {
        content: output(got),
      },
    )

    expect(json.route).toBe(expected)
  })

  it('treats new_decision during a decision as off_topic', async () => {
    const { json } = await route('Should I buy a car too?', CTX, {
      content: output('new_decision'),
    })

    expect(json.route).toBe('off_topic')
  })

  it.each([
    ['invalid JSON', { content: '{"route": ' }],
    ['an unknown route', { content: output('apply_now') }],
    ['a truncated output', { content: output('adds_evidence'), finish: 'length' }],
  ])('answers %s with too_vague at confidence 0', async (_name, model) => {
    const { response, json } = await route('Comparable rent is 42,000.', CTX, model)

    expect(response.status).toBe(200)
    expect(json).toMatchObject({ route: 'too_vague', confidence: 0, source: 'model' })
  })

  it('answers from the fixture script in mock mode', async () => {
    const { json, sent } = await route('ok', CTX, { content: '' }, { LLM_MODE: 'mock' })

    expect(json).toMatchObject({ route: 'too_vague', source: 'model' })
    expect(sent).toHaveLength(0)
  })

  it.each([
    ['a missing context', { text: 'hello' }],
    ['an empty message', { text: '', ctx: CTX }],
    ['an extra field', { text: 'hello', ctx: CTX, model: 'x' }],
  ])('refuses %s with 400', async (_name, body) => {
    const cookie = await startSession()
    const sent = stubModel(output('adds_evidence'))

    const response = await invoke('/api/route', { cookie, body, env: ENV })

    expect(response.status).toBe(400)
    expect(sent).toHaveLength(0)
  })
})

type ModelReply = { content: string; cost: number } | { status: number }

// Answers each model in turn from its own queue of replies.
function stubModels(replies: Record<string, ModelReply[]>): SentRequest[] {
  const sent: SentRequest[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url !== OPENROUTER_URL) throw new Error(`unexpected fetch to ${url}`)
    const request = JSON.parse(init?.body as string) as SentRequest
    sent.push(request)
    const reply = replies[request.model]?.shift()
    if (!reply) throw new Error(`no reply left for ${request.model}`)
    if ('status' in reply)
      return Promise.resolve(new Response('upstream', { status: reply.status }))
    return Promise.resolve(
      Response.json({
        choices: [{ finish_reason: 'stop', message: { content: reply.content } }],
        usage: { prompt_tokens: 600, completion_tokens: 30, cost: reply.cost },
      }),
    )
  })
  return sent
}

async function routeWithJev(replies: Record<string, ModelReply[]>, env = {}, jev = true) {
  const cookie = await startSession()
  const sent = stubModels(replies)
  const response = await invoke('/api/route', {
    cookie,
    body: { text: 'Comparable rent is 42,000.', ctx: CTX, ...(jev ? { jev } : {}) },
    env: { ...ENV, JEV_TURN_CHECK: true, ...env },
  })
  return { response, json: await response.json<Record<string, unknown>>(), sent }
}

describe('POST /api/route with the Jev turn check', () => {
  it('asks Jev first when the user turned it on, within its own short deadline', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout')

    const { json, sent } = await routeWithJev({
      [JEV_MODEL]: [{ content: output('adds_evidence', 0.91), cost: 0.0001 }],
    })

    expect(json).toMatchObject({
      route: 'adds_evidence',
      source: 'jev',
      meta: { model: JEV_MODEL },
    })
    expect(sent.map((r) => r.model)).toEqual([JEV_MODEL])
    expect(sent[0]?.messages[1]).toEqual({ role: 'user', content: 'Comparable rent is 42,000.' })
    expect(timeout.mock.calls.slice(1)).toEqual([[5_000]])
  })

  it.each([
    ['fails upstream', { status: 500 }],
    ['answers with an unknown route', { content: output('apply_now'), cost: 0.0001 }],
  ])('falls back to the router model when Jev %s, and meters both', async (_name, reply) => {
    const { json, sent } = await routeWithJev({
      [JEV_MODEL]: [reply],
      [ROUTER_MODEL]: [{ content: output('adds_evidence'), cost: COST }],
    })

    expect(sent.map((r) => r.model)).toEqual([JEV_MODEL, ROUTER_MODEL])
    expect(json).toMatchObject({ route: 'adds_evidence', source: 'model' })
    const cost = (json.meta as { usage: { cost: number } }).usage.cost
    expect(cost).toBeCloseTo('content' in reply ? COST + reply.cost : COST, 6)
  })

  it('falls back to the router model when Jev misses its deadline', async () => {
    const cookie = await startSession()
    const timeout = AbortSignal.timeout.bind(AbortSignal)
    // Jev's 5 s deadline has already passed; every other deadline is real.
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms) =>
      ms === 5_000 ? AbortSignal.abort() : timeout(ms),
    )
    const sent: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = input instanceof Request ? input.url : String(input)
      if (url !== OPENROUTER_URL) throw new Error(`unexpected fetch to ${url}`)
      const { model } = JSON.parse(init?.body as string) as SentRequest
      sent.push(model)
      if (init?.signal?.aborted) return Promise.reject(new DOMException('timeout', 'TimeoutError'))
      return Promise.resolve(
        Response.json({
          choices: [{ finish_reason: 'stop', message: { content: output('adds_evidence') } }],
          usage: { prompt_tokens: 600, completion_tokens: 30, cost: COST },
        }),
      )
    })

    const response = await invoke('/api/route', {
      cookie,
      body: { text: 'Comparable rent is 42,000.', ctx: CTX, jev: true },
      env: { ...ENV, JEV_TURN_CHECK: true },
    })

    expect(sent).toEqual([JEV_MODEL, ROUTER_MODEL])
    expect(await response.json()).toMatchObject({ route: 'adds_evidence', source: 'model' })
  })

  it('does not retry Jev before falling back', async () => {
    const { sent } = await routeWithJev({
      [JEV_MODEL]: [{ status: 503 }],
      [ROUTER_MODEL]: [{ content: output('adds_evidence'), cost: COST }],
    })

    expect(sent.filter((r) => r.model === JEV_MODEL)).toHaveLength(1)
  })

  it('ignores the setting where the deployment has Jev off', async () => {
    const { json, sent } = await routeWithJev(
      { [ROUTER_MODEL]: [{ content: output('adds_evidence'), cost: COST }] },
      { JEV_TURN_CHECK: false },
    )

    expect(sent.map((r) => r.model)).toEqual([ROUTER_MODEL])
    expect(json.source).toBe('model')
  })

  it('uses the router model when the user has Jev off', async () => {
    const { sent } = await routeWithJev(
      { [ROUTER_MODEL]: [{ content: output('adds_evidence'), cost: COST }] },
      {},
      false,
    )

    expect(sent.map((r) => r.model)).toEqual([ROUTER_MODEL])
  })
})
