import { env, SELF } from 'cloudflare:test'
import { vi } from 'vitest'
import { createWorker } from '../../worker/app'
import type { RouteTable } from '../../worker/context'
import { ROUTES } from '../../worker/routes'

export const APP_ORIGIN = 'https://settle.test'
export const TURNSTILE_PASS_SECRET = '1x0000000000000000000000000000000AA'
export const TURNSTILE_FAIL_SECRET = '2x0000000000000000000000000000000AA'
const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

// The Worker's fetch handler expects an incoming request type with Cloudflare's cf properties.
export const IncomingRequest = Request<unknown, IncomingRequestCfProperties>

export interface ErrorEnvelope {
  error: { code: string; message: string; retry_after_s?: number }
}

let ipCounter = 0
// Each test gets its own client IP so the shared per-IP burst limit never spills between tests.
export function uniqueIp(): string {
  ipCounter += 1
  return `198.51.${Math.floor(ipCounter / 250)}.${(ipCounter % 250) + 1}`
}

// Defaults to what the app's own same-origin fetch sends; tests override headers to attack it.
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (!headers.has('Sec-Fetch-Site')) headers.set('Sec-Fetch-Site', 'same-origin')
  if (!headers.has('CF-Connecting-IP')) headers.set('CF-Connecting-IP', uniqueIp())
  if (init.method === 'POST' && !headers.has('Origin')) headers.set('Origin', APP_ORIGIN)
  return SELF.fetch(`${APP_ORIGIN}${path}`, { ...init, headers })
}

export function postJson(
  path: string,
  body: unknown,
  headers: HeadersInit = {},
): Promise<Response> {
  return apiFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

export interface InvokeOptions {
  method?: 'GET' | 'POST'
  body?: unknown
  cookie?: string
  ip?: string
  env?: Partial<Env>
  routes?: RouteTable
}

// Runs the Worker in-process with env and route overrides, as the app's fetch would call it.
export function invoke(path: string, options: InvokeOptions = {}): Promise<Response> {
  const method = options.method ?? (options.body === undefined ? 'GET' : 'POST')
  const headers = new Headers({
    'Sec-Fetch-Site': 'same-origin',
    'CF-Connecting-IP': options.ip ?? uniqueIp(),
  })
  if (options.cookie) headers.set('Cookie', options.cookie)
  if (method === 'POST') {
    headers.set('Origin', APP_ORIGIN)
    headers.set('Content-Type', 'application/json')
  }
  const request = new IncomingRequest(`${APP_ORIGIN}${path}`, {
    method,
    headers,
    body: method === 'POST' ? JSON.stringify(options.body ?? {}) : undefined,
  })
  return createWorker(options.routes ?? ROUTES).fetch(request, { ...env, ...options.env })
}

interface SiteverifyAnswer {
  hostname?: string
  action?: string
}

/**
 * Answers siteverify the way Cloudflare's test secrets do: the pass secret succeeds with
 * hostname example.com and no action, the fail secret is rejected. Other fetches pass through.
 */
export function stubSiteverify(answer: SiteverifyAnswer = { hostname: 'example.com' }): void {
  const realFetch = globalThis.fetch
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = input instanceof Request ? input.url : String(input)
    if (url !== SITEVERIFY_URL) return realFetch(input, init)
    const secret = (init?.body as FormData).get('secret')
    const passed = secret === TURNSTILE_PASS_SECRET
    return Response.json({
      success: passed,
      'error-codes': passed ? [] : ['invalid-input-response'],
      ...(passed ? answer : {}),
    })
  })
}

export function cookieFrom(response: Response): string {
  const setCookie = response.headers.get('Set-Cookie') ?? ''
  return setCookie.split(';')[0] ?? ''
}

export async function startSession(options: Omit<InvokeOptions, 'body'> = {}): Promise<string> {
  stubSiteverify()
  const response = await invoke('/api/session', {
    ...options,
    body: { turnstile_token: 'XXXX.DUMMY.TOKEN.XXXX' },
  })
  if (response.status !== 200) {
    throw new Error(`Session start failed with ${response.status}`)
  }
  return cookieFrom(response)
}
