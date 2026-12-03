import { describe, expect, it, vi } from 'vitest'
import { createGateway, GatewayError } from '@/api/client'
import type { DecisionEntry, LogEntry, LoggedRoute, State } from '@/core/schema'

const [log] = Object.values(
  import.meta.glob<LogEntry[]>('/fixtures/rent-or-buy/expected/log.json', {
    eager: true,
    import: 'default',
  }),
)
const [stateV1] = Object.values(
  import.meta.glob<State>('/fixtures/rent-or-buy/expected/state-v1.json', {
    eager: true,
    import: 'default',
  }),
)
const decisions = (log ?? []).filter((e): e is DecisionEntry => e.kind === 'decision')
const frameTurn = decisions[0]?.output
const decisionTurn = decisions[1]?.output
if (!frameTurn || !decisionTurn || !stateV1) throw new Error('fixture missing')

const META = {
  model: 'google/gemini-3.8-flash',
  prompt_version: 'shared-rules@1+frame-turn@1',
  usage: { prompt_tokens: 10, completion_tokens: 20, cost: 0.01 },
}
const USAGE = { calls_left: 39, calls_limit: 40, budget_left_usd: 0.7, resets_at: 'x' }
const ROUTE: LoggedRoute = { route: 'adds_evidence', confidence: 0.9, source: 'model' }

type Answer = Response | (() => Response) | Error | DOMException

function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return Response.json(body, { status, headers: { 'X-Request-Id': 'req-1', ...headers } })
}

const error = (status: number, code: string, extra: object = {}) =>
  json({ error: { code, message: `${code} message`, ...extra } }, status)

function setup(answers: Answer[], token: () => Promise<string> = () => Promise.resolve('tok')) {
  const queue = [...answers]
  const fetchMock = vi.fn<typeof fetch>(() => {
    const next = queue.shift()
    if (next === undefined) throw new Error('no answer queued')
    if (next instanceof Response) return Promise.resolve(next)
    if (typeof next === 'function') return Promise.resolve(next())
    return Promise.reject(next)
  })
  const getTurnstileToken = vi.fn(token)
  const gateway = createGateway({ getTurnstileToken, fetch: fetchMock })
  const requests = () =>
    fetchMock.mock.calls.map(([path, init]) => ({
      path: path as string,
      method: init?.method,
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    }))
  return { gateway, fetchMock, getTurnstileToken, requests }
}

describe('createGateway', () => {
  it('posts a frame turn and returns the validated output', async () => {
    const { gateway, requests } = setup([json({ ok: true, output: frameTurn, meta: META })])

    const result = await gateway.frameTurn('Rent or buy?', { model: 'google/gemini-3.8-flash' })

    expect(result).toEqual({ ok: true, output: frameTurn, meta: META })
    expect(requests()).toEqual([
      {
        path: '/api/frame-turn',
        method: 'POST',
        body: { text: 'Rent or buy?', model: 'google/gemini-3.8-flash' },
      },
    ])
  })

  it('sends a starter frame by its id only', async () => {
    const { gateway, requests } = setup([json({ ok: true, output: frameTurn, meta: META })])

    await gateway.frameTurn('Should I take the offer?', { starter: 'job_offer' })

    expect(requests()[0]?.body).toEqual({ text: 'Should I take the offer?', starter: 'job_offer' })
  })

  it('sends only data for a decision turn: no prompt, schema or model parameters', async () => {
    const { gateway, requests } = setup([json({ ok: true, output: decisionTurn, meta: META })])
    const recent = [{ user: 'hi', settle: 'hello' }]

    await gateway.decisionTurn('More info', stateV1.frame, stateV1, recent, ROUTE)

    expect(requests()[0]?.body).toEqual({
      text: 'More info',
      frame: stateV1.frame,
      state: stateV1,
      recent,
      route: ROUTE,
    })
  })

  it('asks for the Jev turn check only when told to', async () => {
    const routed = {
      route: 'adds_evidence',
      confidence: 0.9,
      reason: 'A fact.',
      source: 'jev',
      meta: META,
    }
    const { gateway, requests } = setup([json(routed), json({ ...routed, source: 'model' })])

    await gateway.route('Rent is 42,000.', { no_decision: true }, undefined, { jev: true })
    await gateway.route('Rent is 42,000.', { no_decision: true })

    expect(requests().map((r) => r.body)).toEqual([
      { text: 'Rent is 42,000.', ctx: { no_decision: true }, jev: true },
      { text: 'Rent is 42,000.', ctx: { no_decision: true } },
    ])
  })

  it('passes a failed turn through with its prose', async () => {
    const failed = { ok: false, reason: 'invariants', prose: 'Some reply', meta: META }
    const { gateway } = setup([json(failed)])

    expect(await gateway.frameTurn('x')).toEqual(failed)
  })

  it('turns an output that fails the client schema into a failed turn', async () => {
    const { gateway } = setup([json({ ok: true, output: { frame: {} }, meta: META })])

    expect(await gateway.frameTurn('x')).toEqual({
      ok: false,
      reason: 'client_schema',
      prose: null,
      meta: META,
    })
  })

  it('mints a session after 401 session_required and retries once', async () => {
    const { gateway, getTurnstileToken, requests } = setup([
      error(401, 'session_required'),
      json({ expires_at: '2026-12-02T00:00:00Z', usage: USAGE }),
      json(USAGE),
    ])

    expect(await gateway.usage()).toEqual(USAGE)
    expect(getTurnstileToken).toHaveBeenCalledTimes(1)
    expect(requests().map((r) => r.path)).toEqual(['/api/usage', '/api/session', '/api/usage'])
    expect(requests()[1]?.body).toEqual({ turnstile_token: 'tok' })
  })

  it('does not retry a second 401', async () => {
    const { gateway } = setup([
      error(401, 'session_required'),
      json({ expires_at: 'x', usage: USAGE }),
      error(401, 'session_required'),
    ])

    await expect(gateway.usage()).rejects.toMatchObject({ code: 'session_required' })
  })

  it('shares one session renewal between concurrent calls', async () => {
    const { gateway, getTurnstileToken } = setup([
      error(401, 'session_required'),
      error(401, 'session_required'),
      json({ expires_at: 'x', usage: USAGE }),
      json(USAGE),
      json(USAGE),
    ])

    await Promise.all([gateway.usage(), gateway.usage()])

    expect(getTurnstileToken).toHaveBeenCalledTimes(1)
  })

  it('surfaces challenge_failed from the session mint', async () => {
    const { gateway } = setup([error(401, 'session_required'), error(403, 'challenge_failed')])

    await expect(gateway.frameTurn('x')).rejects.toMatchObject({
      status: 403,
      code: 'challenge_failed',
    })
  })

  it.each([
    [429, 'rate_limited', 12],
    [429, 'quota_exhausted', 3600],
    [503, 'budget_exhausted', 7200],
    [502, 'upstream_unavailable', undefined],
    [504, 'upstream_timeout', undefined],
    [503, 'service_unavailable', undefined],
    [413, 'too_large', undefined],
  ])('throws %i %s with its retry time and request id', async (status, code, retry) => {
    const extra = retry === undefined ? {} : { retry_after_s: retry }
    const { gateway } = setup([error(status, code, extra)])

    const thrown = await gateway.frameTurn('x').catch((e: unknown) => e)

    expect(thrown).toBeInstanceOf(GatewayError)
    expect(thrown).toMatchObject({
      status,
      code,
      message: `${code} message`,
      retryAfterS: retry,
      requestId: 'req-1',
    })
  })

  it('reports a network failure as code network', async () => {
    const { gateway } = setup([new TypeError('Failed to fetch')])

    await expect(gateway.config()).rejects.toMatchObject({ status: 0, code: 'network' })
  })

  it('reports an unexpected body as invalid_response', async () => {
    const { gateway } = setup([new Response('<html>', { status: 502 }), json({ nope: true })])

    await expect(gateway.frameTurn('x')).rejects.toMatchObject({ code: 'invalid_response' })
    await expect(gateway.config()).rejects.toMatchObject({ code: 'invalid_response' })
  })

  it('rethrows an abort as is', async () => {
    const controller = new AbortController()
    controller.abort()
    const abort = new DOMException('Aborted', 'AbortError')
    const { gateway } = setup([abort])

    await expect(gateway.frameTurn('x', { signal: controller.signal })).rejects.toBe(abort)
  })

  it('fetches public config without a session', async () => {
    const config = {
      turnstile_site_key: 'k',
      models: [{ id: 'google/gemini-3.8-flash', label: 'Gemini 3.8 Flash' }],
      jev_available: false,
      limits: { session_daily_calls: 40, session_daily_usd: 0.75 },
    }
    const { gateway, requests } = setup([json(config)])

    expect(await gateway.config()).toEqual(config)
    expect(requests()).toEqual([{ path: '/api/config', method: 'GET', body: undefined }])
  })
})
