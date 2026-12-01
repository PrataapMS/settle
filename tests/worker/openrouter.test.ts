import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RouteTable } from '../../worker/context'
import { withGuards } from '../../worker/guards'
import { jsonResponse } from '../../worker/http'
import { OPENROUTER_URL, createChatCompletion } from '../../worker/llm/openrouter'
import { ROUTES } from '../../worker/routes'
import { invoke, startSession, type ErrorEnvelope } from './helpers'

const TURN_PATH = '/api/test-llm'
const API_KEY = 'sk-or-test-key-0000'
const LEAK = 'UPSTREAM-LEAK-5c1e'
const SCHEMA = { name: 'settle_test', schema: { type: 'object' } }
const SESSION_BUDGET_USD = 0.75

function routes(timeoutMs: number): RouteTable {
  return {
    ...ROUTES,
    [TURN_PATH]: {
      method: 'POST',
      handle: withGuards('frame_turn', async ({ config, logLine }) => {
        const result = await createChatCompletion(
          {
            model: 'google/gemini-3.8-flash',
            messages: [{ role: 'user', content: 'hello' }],
            schema: SCHEMA,
            maxTokens: 8000,
          },
          { apiKey: config.secrets.openRouterApiKey, logLine, timeoutMs, retryDelaysMs: [0, 0] },
        )
        return { response: jsonResponse(result), costUsd: result.usage.cost }
      }),
    },
  }
}

type Upstream = (init: RequestInit) => Response | Promise<Response>

// Answers OpenRouter calls in order (the last answer repeats); returns the requests it received.
function stubOpenRouter(answers: Upstream[]): RequestInit[] {
  const calls: RequestInit[] = []
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init = {}) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url !== OPENROUTER_URL) throw new Error(`unexpected fetch to ${url}`)
    const answer = answers[Math.min(calls.length, answers.length - 1)]
    calls.push(init)
    if (!answer) throw new Error('no upstream answer')
    return answer(init)
  })
  return calls
}

const leakyHeaders = { 'X-Upstream-Detail': LEAK, 'Set-Cookie': `upstream=${LEAK}` }

function completion(content: string | null, finishReason = 'stop'): Upstream {
  return () =>
    Response.json(
      {
        id: LEAK,
        provider: 'Google',
        choices: [{ finish_reason: finishReason, message: { role: 'assistant', content } }],
        usage: { prompt_tokens: 1200, completion_tokens: 900, cost: 0.0123 },
      },
      { headers: leakyHeaders },
    )
}

function status(code: number): Upstream {
  return () =>
    Response.json(
      { error: { code, message: `${LEAK} upstream says no` } },
      { status: code, headers: leakyHeaders },
    )
}

const hang: Upstream = (init) =>
  new Promise((_resolve, reject) => {
    init.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })

// Headers at once, then keep-alive whitespace and no end: the body read ignores the fetch signal.
function stalledBody(): { upstream: Upstream; cancelled: () => boolean } {
  let cancelled = false
  const upstream: Upstream = () =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('\n\n'))
        },
        cancel() {
          cancelled = true
        },
      }),
      { headers: { 'Content-Type': 'application/json' } },
    )
  return { upstream, cancelled: () => cancelled }
}

interface CallOptions {
  key?: string
  timeoutMs?: number
}

async function callTurn(answers: Upstream[], options: CallOptions = {}) {
  const env = { OPENROUTER_API_KEY: options.key ?? API_KEY }
  const cookie = await startSession()
  // After the session: startSession stubs fetch for Turnstile siteverify.
  const calls = stubOpenRouter(answers)
  const response = await invoke(TURN_PATH, {
    cookie,
    env,
    body: { text: 'hello' },
    routes: routes(options.timeoutMs ?? 2_000),
  })
  const text = await response.text()
  const usage = await (
    await invoke('/api/usage', { cookie, env })
  ).json<{
    budget_left_usd: number
  }>()
  return { response, text, usage, calls }
}

function expectNoLeak(response: Response, text: string) {
  expect(text).not.toContain(LEAK)
  expect(response.headers.get('X-Upstream-Detail')).toBeNull()
  expect(response.headers.get('Set-Cookie')).toBeNull()
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('OpenRouter client', () => {
  it('sends the structured-output request with the key and returns the content', async () => {
    const { response, text, usage, calls } = await callTurn([completion('{"frame": {}}')])

    expect(response.status).toBe(200)
    expect(JSON.parse(text)).toEqual({
      ok: true,
      content: '{"frame": {}}',
      usage: { prompt_tokens: 1200, completion_tokens: 900, cost: 0.0123 },
    })
    expect(calls).toHaveLength(1)
    expect(new Headers(calls[0]?.headers).get('Authorization')).toBe(`Bearer ${API_KEY}`)
    expect(JSON.parse(calls[0]?.body as string)).toEqual({
      model: 'google/gemini-3.8-flash',
      messages: [{ role: 'user', content: 'hello' }],
      response_format: {
        type: 'json_schema',
        json_schema: { name: 'settle_test', strict: true, schema: { type: 'object' } },
      },
      provider: { require_parameters: true, data_collection: 'deny', zdr: true },
      max_tokens: 8000,
    })
    // The session meter settles to the actual cost, not the worst case.
    expect(usage.budget_left_usd).toBeCloseTo(SESSION_BUDGET_USD - 0.0123, 4)
    expectNoLeak(response, text)
  })

  it.each([401, 402])('answers %i from OpenRouter with 503 and no retry', async (code) => {
    const { response, text, usage, calls } = await callTurn([status(code)])

    expect(response.status).toBe(503)
    expect(JSON.parse(text)).toEqual({
      error: { code: 'service_unavailable', message: 'Settle is not available right now.' },
    })
    expect(calls).toHaveLength(1)
    expect(usage.budget_left_usd).toBe(SESSION_BUDGET_USD)
    expectNoLeak(response, text)
  })

  it('logs an upstream_auth alert with metadata only', async () => {
    const lines: string[] = []
    for (const method of ['log', 'error'] as const) {
      vi.spyOn(console, method).mockImplementation((line: string) => void lines.push(line))
    }

    await callTurn([status(402)])

    const turnLine = lines
      .map((line) => JSON.parse(line) as { endpoint: string })
      .find((line) => line.endpoint === TURN_PATH)
    expect(turnLine).toMatchObject({
      status: 503,
      alert: 'upstream_auth',
      upstream_status: 402,
      model: 'google/gemini-3.8-flash',
    })
    expect(lines.join('\n')).not.toContain(LEAK)
    expect(lines.join('\n')).not.toContain(API_KEY)
  })

  it.each([400, 403, 404])('answers %i from OpenRouter with 502 and no retry', async (code) => {
    const { response, text, calls } = await callTurn([status(code)])

    expect(response.status).toBe(502)
    expect((JSON.parse(text) as ErrorEnvelope).error.code).toBe('upstream_unavailable')
    expect(calls).toHaveLength(1)
    expectNoLeak(response, text)
  })

  it.each([429, 500, 502, 503])('retries %i twice, then answers 502', async (code) => {
    const { response, text, usage, calls } = await callTurn([status(code)])

    expect(response.status).toBe(502)
    expect((JSON.parse(text) as ErrorEnvelope).error.code).toBe('upstream_unavailable')
    expect(calls).toHaveLength(3)
    expect(usage.budget_left_usd).toBe(SESSION_BUDGET_USD)
    expectNoLeak(response, text)
  })

  it('succeeds when a retry gets through', async () => {
    const { response, text, calls } = await callTurn([
      status(429),
      status(503),
      completion('{"ok": 1}'),
    ])

    expect(response.status).toBe(200)
    expect(JSON.parse(text)).toMatchObject({ ok: true, content: '{"ok": 1}' })
    expect(calls).toHaveLength(3)
  })

  it('retries a network error', async () => {
    const networkError: Upstream = () => {
      throw new TypeError('connection reset')
    }
    const { response, calls } = await callTurn([networkError, completion('{}')])

    expect(response.status).toBe(200)
    expect(calls).toHaveLength(2)
  })

  it('answers 504 when OpenRouter does not answer in time', async () => {
    const { response, text, usage } = await callTurn([hang], { timeoutMs: 50 })

    expect(response.status).toBe(504)
    expect((JSON.parse(text) as ErrorEnvelope).error.code).toBe('upstream_timeout')
    expect(usage.budget_left_usd).toBe(SESSION_BUDGET_USD)
  })

  it('answers 504 at the deadline when the body stalls after the headers', async () => {
    const stalled = stalledBody()
    const started = Date.now()

    const { response, text, usage } = await callTurn([stalled.upstream], { timeoutMs: 50 })

    expect(response.status).toBe(504)
    expect((JSON.parse(text) as ErrorEnvelope).error.code).toBe('upstream_timeout')
    expect(Date.now() - started).toBeLessThan(1_000)
    expect(stalled.cancelled()).toBe(true)
    expect(usage.budget_left_usd).toBe(SESSION_BUDGET_USD)
  })

  it('returns a truncated output as a failed result and still meters its cost', async () => {
    const { response, text, usage } = await callTurn([completion('{"frame": ', 'length')])

    expect(response.status).toBe(200)
    expect(JSON.parse(text)).toMatchObject({ ok: false, reason: 'length', content: '{"frame": ' })
    expect(usage.budget_left_usd).toBeCloseTo(SESSION_BUDGET_USD - 0.0123, 4)
  })

  it.each([
    ['length', 'length'],
    ['content_filter', 'content_filter'],
    ['error', 'incomplete'],
  ])(
    'treats finish_reason %s as a failed result even if the JSON parses',
    async (finish, reason) => {
      const { text } = await callTurn([completion('{"frame": {}}', finish)])

      expect(JSON.parse(text)).toMatchObject({ ok: false, reason })
    },
  )

  it.each([
    ['an HTML page', () => new Response(`<html>${LEAK}</html>`, { headers: leakyHeaders })],
    [
      'an error object',
      () => Response.json({ error: { message: LEAK } }, { headers: leakyHeaders }),
    ],
  ])('answers 502 when a 200 is %s', async (_name, answer) => {
    const { response, text } = await callTurn([answer])

    expect(response.status).toBe(502)
    expectNoLeak(response, text)
  })

  it('answers 503 without calling OpenRouter when the key is missing', async () => {
    const { response, calls } = await callTurn([completion('{}')], { key: '' })

    expect(response.status).toBe(503)
    expect(calls).toHaveLength(0)
  })
})
