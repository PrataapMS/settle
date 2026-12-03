import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SESSION_COOKIE, mintSession } from '../../worker/security/session'
import {
  TURNSTILE_FAIL_SECRET,
  cookieFrom,
  invoke,
  startSession,
  stubSiteverify,
  uniqueIp,
  type ErrorEnvelope,
} from './helpers'

const TOKEN = { turnstile_token: 'XXXX.DUMMY.TOKEN.XXXX' }
const OLD_SECRET = 'old-session-secret-cccccccccccccccccccccccccccc'
const NEW_SECRET = 'new-session-secret-dddddddddddddddddddddddddddd'

afterEach(() => {
  vi.restoreAllMocks()
})

async function errorCode(response: Response): Promise<string> {
  return (await response.json<ErrorEnvelope>()).error.code
}

describe('POST /api/session', () => {
  it('mints a __Host- cookie that is Secure, HttpOnly and SameSite=Strict', async () => {
    stubSiteverify()

    const response = await invoke('/api/session', { body: TOKEN })

    expect(response.status).toBe(200)
    const setCookie = response.headers.get('Set-Cookie') ?? ''
    expect(setCookie).toMatch(new RegExp(`^${SESSION_COOKIE}=`))
    expect(setCookie.split('; ')).toEqual(
      expect.arrayContaining(['Secure', 'HttpOnly', 'SameSite=Strict', 'Path=/', 'Max-Age=86400']),
    )
    expect(setCookie).not.toContain('Domain')
    const body = await response.json<{ expires_at: string; usage: object }>()
    expect(Date.parse(body.expires_at) - Date.now()).toBeGreaterThan(23 * 60 * 60 * 1000)
    expect(body.usage).toMatchObject({ calls_left: 40, calls_limit: 40, budget_left_usd: 0.75 })
  })

  it('answers a failed challenge with 403', async () => {
    stubSiteverify()

    const response = await invoke('/api/session', {
      body: TOKEN,
      env: { TURNSTILE_SECRET_KEY: TURNSTILE_FAIL_SECRET },
    })

    expect(response.status).toBe(403)
    expect(await errorCode(response)).toBe('challenge_failed')
    expect(response.headers.get('Set-Cookie')).toBeNull()
  })

  it.each([
    ['a token issued for another hostname', { hostname: 'evil.example', action: 'session' }],
    ['a token issued for another action', { hostname: 'settle.test', action: 'login' }],
  ])('rejects %s outside development', async (_case, answer) => {
    stubSiteverify(answer)

    const response = await invoke('/api/session', {
      body: TOKEN,
      env: { ENVIRONMENT: 'production' },
    })

    expect(response.status).toBe(403)
  })

  it('accepts a token bound to the app hostname and session action outside development', async () => {
    stubSiteverify({ hostname: 'settle.test', action: 'session' })

    const response = await invoke('/api/session', {
      body: TOKEN,
      env: { ENVIRONMENT: 'production' },
    })

    expect(response.status).toBe(200)
  })

  it('rejects a body without a token with 400', async () => {
    const response = await invoke('/api/session', { body: { token: 'x' } })

    expect(response.status).toBe(400)
    expect(await errorCode(response)).toBe('invalid_request')
  })

  it('limits session minting to 5 a minute per IP', async () => {
    stubSiteverify()
    const ip = uniqueIp()

    const statuses: number[] = []
    for (let attempt = 0; attempt < 6; attempt += 1) {
      statuses.push((await invoke('/api/session', { body: TOKEN, ip })).status)
    }

    expect(statuses).toEqual([200, 200, 200, 200, 200, 429])
  })
})

describe('session cookie checks (GET /api/usage)', () => {
  it('accepts a valid session', async () => {
    const cookie = await startSession()

    const response = await invoke('/api/usage', { cookie })

    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ calls_left: 40, budget_left_usd: 0.75 })
  })

  it('answers a missing cookie with 401', async () => {
    const response = await invoke('/api/usage')

    expect(response.status).toBe(401)
    expect(await errorCode(response)).toBe('session_required')
  })

  // Always a different character, so the tampered token never equals the original. The
  // signature's last base64 character has unused bits, so it is changed further in.
  const flip = (char = '') => (char === 'x' ? 'y' : 'x')

  it.each([
    [
      'a changed signature',
      (token: string) => `${token.slice(0, -5)}${flip(token.at(-5))}${token.slice(-4)}`,
    ],
    ['a changed session id', (token: string) => `${flip(token[0])}${token.slice(1)}`],
    [
      'a later expiry',
      (token: string) => token.replace(/\.(\d+)\./, (_m, s: string) => `.${Number(s) + 1}.`),
    ],
    ['garbage', () => 'not-a-session'],
  ])('answers a cookie with %s with 401', async (_case, tamper) => {
    const cookie = await startSession()
    const [name, token = ''] = cookie.split('=')

    const response = await invoke('/api/usage', { cookie: `${name}=${tamper(token)}` })

    expect(response.status).toBe(401)
  })

  it('answers an expired cookie with 401', async () => {
    const dayAndAMinuteAgo = Date.now() - (24 * 60 + 1) * 60 * 1000
    const { token } = await mintSession(env.SESSION_SECRET, dayAndAMinuteAgo)

    const response = await invoke('/api/usage', { cookie: `${SESSION_COOKIE}=${token}` })

    expect(response.status).toBe(401)
  })
})

describe('SESSION_SECRET rotation', () => {
  async function oldSessionCookie(): Promise<string> {
    const { token } = await mintSession(OLD_SECRET, Date.now())
    return `${SESSION_COOKIE}=${token}`
  }

  it('keeps old sessions valid through SESSION_SECRET_PREVIOUS', async () => {
    const response = await invoke('/api/usage', {
      cookie: await oldSessionCookie(),
      env: { SESSION_SECRET: NEW_SECRET, SESSION_SECRET_PREVIOUS: OLD_SECRET },
    })

    expect(response.status).toBe(200)
  })

  it('ends old sessions once SESSION_SECRET_PREVIOUS is cleared', async () => {
    const response = await invoke('/api/usage', {
      cookie: await oldSessionCookie(),
      env: { SESSION_SECRET: NEW_SECRET, SESSION_SECRET_PREVIOUS: '' },
    })

    expect(response.status).toBe(401)
  })

  it('mints new sessions with the current secret only', async () => {
    stubSiteverify()
    const minted = await invoke('/api/session', {
      body: TOKEN,
      env: { SESSION_SECRET: NEW_SECRET, SESSION_SECRET_PREVIOUS: OLD_SECRET },
    })

    const response = await invoke('/api/usage', {
      cookie: cookieFrom(minted),
      env: { SESSION_SECRET: OLD_SECRET, SESSION_SECRET_PREVIOUS: '' },
    })

    expect(response.status).toBe(401)
  })
})
