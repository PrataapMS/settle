import { env, listDurableObjectIds, runInDurableObject } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RouteTable } from '../../worker/context'
import { findUnguardedRoutes, withGuards, type MeteredResponse } from '../../worker/guards'
import { jsonResponse } from '../../worker/http'
import { hashIp } from '../../worker/security/limits'
import { globalBudget } from '../../worker/security/quota'
import { ROUTES, UNGUARDED_ENDPOINTS } from '../../worker/routes'
import { invoke, startSession, uniqueIp, type ErrorEnvelope, type InvokeOptions } from './helpers'

const TURN_PATH = '/api/test-turn'
const DEFAULT_LIMITS = {
  session_daily_calls: 40,
  session_daily_aux_calls: 100,
  session_daily_usd: 0.75,
  ip_daily_usd: 2,
  ip_daily_share: 0.7,
  global_daily_usd: 5,
  global_monthly_usd: 25,
}

type TurnHandler = () => Promise<MeteredResponse>

const ROUTE_PATH = '/api/test-route'

function routesWith(handler: TurnHandler, routeHandler: TurnHandler = handler): RouteTable {
  return {
    ...ROUTES,
    [TURN_PATH]: { method: 'POST', handle: withGuards('decision_turn', handler) },
    [ROUTE_PATH]: { method: 'POST', handle: withGuards('route', routeHandler) },
  }
}

const costs =
  (costUsd: number): TurnHandler =>
  () =>
    Promise.resolve({ response: jsonResponse({ ok: true }), costUsd })

function turn(handler: TurnHandler, options: Omit<InvokeOptions, 'routes' | 'body'> = {}) {
  return invoke(TURN_PATH, { ...options, body: { text: 'hello' }, routes: routesWith(handler) })
}

function route(handler: TurnHandler, options: Omit<InvokeOptions, 'routes' | 'body'> = {}) {
  return invoke(ROUTE_PATH, { ...options, body: { text: 'hello' }, routes: routesWith(handler) })
}

interface BudgetState {
  dailyUsd: number
  reservations: object
}

// The global budget is one shared instance, so tests measure changes rather than absolutes.
async function readBudget(): Promise<BudgetState> {
  const state = await runInDurableObject(globalBudget(env), (_instance, durable) =>
    durable.storage.get<BudgetState>('state'),
  )
  return state ?? { dailyUsd: 0, reservations: {} }
}

interface Usage {
  calls_left: number
  calls_limit: number
  budget_left_usd: number
}

async function usage(cookie: string, limits = DEFAULT_LIMITS): Promise<Usage> {
  return (await invoke('/api/usage', { cookie, env: { LIMITS: limits } })).json()
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('withGuards', () => {
  it('requires a session', async () => {
    const response = await turn(costs(0.01))

    expect(response.status).toBe(401)
  })

  it('answers the 7th turn in a minute with 429 and Retry-After', async () => {
    const cookie = await startSession()

    const statuses: number[] = []
    for (let attempt = 0; attempt < 6; attempt += 1) {
      statuses.push((await turn(costs(0.001), { cookie })).status)
    }
    const seventh = await turn(costs(0.001), { cookie })

    expect(statuses).toEqual([200, 200, 200, 200, 200, 200])
    expect(seventh.status).toBe(429)
    expect(seventh.headers.get('Retry-After')).toBe('60')
    expect((await seventh.json<ErrorEnvelope>()).error).toMatchObject({
      code: 'rate_limited',
      retry_after_s: 60,
    })
  })

  it('answers calls past the session daily cap with 429 quota_exhausted', async () => {
    const limits = { ...DEFAULT_LIMITS, session_daily_calls: 2 }
    const cookie = await startSession({ env: { LIMITS: limits } })

    await turn(costs(0.01), { cookie, env: { LIMITS: limits } })
    await turn(costs(0.01), { cookie, env: { LIMITS: limits } })
    const third = await turn(costs(0.01), { cookie, env: { LIMITS: limits } })

    expect(third.status).toBe(429)
    expect((await third.json<ErrorEnvelope>()).error.code).toBe('quota_exhausted')
    expect(Number(third.headers.get('Retry-After'))).toBeGreaterThan(0)
  })

  it('leaves 3 of 5 turns after two applied messages (a route call and a turn each)', async () => {
    const limits = { ...DEFAULT_LIMITS, session_daily_calls: 5 }
    const cookie = await startSession({ env: { LIMITS: limits } })

    for (let message = 0; message < 2; message += 1) {
      expect((await route(costs(0.001), { cookie, env: { LIMITS: limits } })).status).toBe(200)
      expect((await turn(costs(0.02), { cookie, env: { LIMITS: limits } })).status).toBe(200)
    }

    expect(await usage(cookie, limits)).toMatchObject({ calls_left: 3, calls_limit: 5 })
  })

  it('leaves the turn count unchanged after an off-topic message (a route call only)', async () => {
    const cookie = await startSession()

    expect((await route(costs(0.001), { cookie })).status).toBe(200)

    expect(await usage(cookie)).toMatchObject({ calls_left: 40 })
  })

  it('does not count a refused turn', async () => {
    const limits = { ...DEFAULT_LIMITS, session_daily_calls: 1 }
    const cookie = await startSession({ env: { LIMITS: limits } })

    await turn(costs(0.01), { cookie, env: { LIMITS: limits } })
    const refused = await turn(costs(0.01), { cookie, env: { LIMITS: limits } })

    expect(refused.status).toBe(429)
    expect(await usage(cookie, limits)).toMatchObject({ calls_left: 0, budget_left_usd: 0.74 })
  })

  it('caps route, meta and intuition calls separately with 429 quota_exhausted', async () => {
    const limits = { ...DEFAULT_LIMITS, session_daily_aux_calls: 2 }
    const cookie = await startSession({ env: { LIMITS: limits } })

    await route(costs(0.001), { cookie, env: { LIMITS: limits } })
    await route(costs(0.001), { cookie, env: { LIMITS: limits } })
    const third = await route(costs(0.001), { cookie, env: { LIMITS: limits } })
    const stillATurn = await turn(costs(0.01), { cookie, env: { LIMITS: limits } })

    expect(third.status).toBe(429)
    expect((await third.json<ErrorEnvelope>()).error.code).toBe('quota_exhausted')
    expect(stillATurn.status).toBe(200)
  })

  it("holds one address to its share of the day's budget, across its sessions", async () => {
    // The share (0.2 of $1) binds well below the address's own $2 cap.
    const limits = {
      ...DEFAULT_LIMITS,
      ip_daily_share: 0.2,
      global_daily_usd: 1,
      session_daily_usd: 0.2,
    }
    const ip = uniqueIp()
    const first = await startSession({ ip, env: { LIMITS: limits } })
    const second = await startSession({ ip, env: { LIMITS: limits } })
    const elsewhere = await startSession({ env: { LIMITS: limits } })

    const spent = await turn(costs(0.15), { cookie: first, ip, env: { LIMITS: limits } })
    const sameAddress = await turn(costs(0.08), { cookie: second, ip, env: { LIMITS: limits } })
    const otherAddress = await turn(costs(0.08), { cookie: elsewhere, env: { LIMITS: limits } })

    expect(spent.status).toBe(200)
    expect(sameAddress.status).toBe(429)
    expect((await sameAddress.json<ErrorEnvelope>()).error.code).toBe('quota_exhausted')
    expect(otherAddress.status).toBe(200)
  })

  it('answers every session with 503 once the global daily budget is spent', async () => {
    const { dailyUsd } = await readBudget()
    const limits = { ...DEFAULT_LIMITS, global_daily_usd: dailyUsd + 0.1 }
    const first = await startSession({ env: { LIMITS: limits } })
    const second = await startSession({ env: { LIMITS: limits } })

    const spent = await turn(costs(0.08), { cookie: first, env: { LIMITS: limits } })
    const firstAgain = await turn(costs(0.08), { cookie: first, env: { LIMITS: limits } })
    const otherSession = await turn(costs(0.08), { cookie: second, env: { LIMITS: limits } })

    expect(spent.status).toBe(200)
    for (const response of [firstAgain, otherSession]) {
      expect(response.status).toBe(503)
      expect((await response.json<ErrorEnvelope>()).error.code).toBe('budget_exhausted')
    }
  })

  it('answers a second concurrent call from the same session with 429', async () => {
    const cookie = await startSession()
    let release = () => {}
    let entered = () => {}
    const handlerEntered = new Promise<void>((resolve) => (entered = resolve))
    const slowTurn: TurnHandler = async () => {
      entered()
      await new Promise<void>((resolve) => (release = resolve))
      return { response: jsonResponse({ ok: true }), costUsd: 0.01 }
    }

    const firstCall = turn(slowTurn, { cookie })
    await handlerEntered
    const secondCall = await turn(costs(0.01), { cookie })
    release()

    expect(secondCall.status).toBe(429)
    expect((await secondCall.json<ErrorEnvelope>()).error.code).toBe('rate_limited')
    expect((await firstCall).status).toBe(200)
  })

  it('settles a successful call to its actual cost', async () => {
    const cookie = await startSession()

    await turn(costs(0.03), { cookie })

    expect(await usage(cookie)).toMatchObject({ calls_left: 39, budget_left_usd: 0.72 })
  })

  it('settles a failed upstream call to 0 in every meter and frees the slot', async () => {
    const cookie = await startSession()
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const failing: TurnHandler = () => Promise.reject(new Error('upstream failed'))
    const before = await readBudget()

    const failed = await turn(failing, { cookie })
    const next = await turn(costs(0.01), { cookie })

    expect(failed.status).toBe(500)
    expect(next.status).toBe(200)
    expect(await usage(cookie)).toMatchObject({ calls_left: 39, budget_left_usd: 0.74 })
    const after = await readBudget()
    expect(after.dailyUsd - before.dailyUsd).toBeCloseTo(0.01)
    expect(after.reservations).toEqual({})
  })
})

describe('IP privacy', () => {
  it('stores IPs only as daily-salted hashes', async () => {
    const ip = '203.0.113.42'
    const cookie = await startSession({ ip })

    await turn(costs(0.01), { cookie, ip })

    for (const id of await listDurableObjectIds(env.QUOTA)) {
      const stored = await runInDurableObject(env.QUOTA.get(id), async (_instance, state) =>
        JSON.stringify([...(await state.storage.list()).entries()]),
      )
      expect(stored).not.toContain(ip)
    }
  })

  it('hashes the same IP differently on different days', async () => {
    const day = Date.UTC(2026, 11, 1, 12)
    const nextDay = day + 24 * 60 * 60 * 1000

    const today = await hashIp(env.IP_HASH_SECRET, '203.0.113.42', day)

    expect(today).not.toContain('203.0.113.42')
    expect(today).toBe(await hashIp(env.IP_HASH_SECRET, '203.0.113.42', day + 60_000))
    expect(today).not.toBe(await hashIp(env.IP_HASH_SECRET, '203.0.113.42', nextDay))
  })
})

describe('route registration', () => {
  it('guards every endpoint outside the public and session allowlist', () => {
    expect(findUnguardedRoutes(ROUTES, UNGUARDED_ENDPOINTS)).toEqual([])
  })

  it('catches a model endpoint registered without withGuards', () => {
    const routes: RouteTable = {
      ...ROUTES,
      '/api/frame-turn': { method: 'POST', handle: () => jsonResponse({}) },
      '/api/decision-turn': { method: 'POST', handle: withGuards('decision_turn', costs(0)) },
    }

    expect(findUnguardedRoutes(routes, UNGUARDED_ENDPOINTS)).toEqual(['/api/frame-turn'])
  })
})

describe('per-IP burst limit', () => {
  it('answers the 61st /api call in a minute from one IP with 429', async () => {
    const ip = uniqueIp()

    const statuses: number[] = []
    for (let attempt = 0; attempt < 61; attempt += 1) {
      statuses.push((await invoke('/api/health', { ip })).status)
    }

    expect(statuses.filter((status) => status === 200)).toHaveLength(60)
    expect(statuses.at(-1)).toBe(429)
  })
})
