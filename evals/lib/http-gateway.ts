import { createGateway, type Gateway } from '@/api/client'

// The browser's Gateway pointed at a running Settle (`pnpm dev` or an in-process dev server),
// so evals go through the real Worker: origin check, session, limits, prompts and repair.

/** Any token passes with Cloudflare's always-pass Turnstile test secret (development only). */
const TEST_TURNSTILE_TOKEN = 'XXXX.DUMMY.TOKEN.XXXX'

/**
 * One browser: its own session cookie, and its own client IP so per-IP limits don't carry
 * over between scenarios (local workerd reads `CF-Connecting-IP` from the request).
 */
export function createHttpGateway(baseUrl: string, clientIp: string): Gateway {
  const origin = new URL(baseUrl).origin
  const cookies = new Map<string, string>()

  const doFetch: typeof fetch = async (input, init = {}) => {
    const headers = new Headers(init.headers)
    headers.set('Origin', origin)
    headers.set('CF-Connecting-IP', clientIp)
    if (cookies.size) {
      headers.set('Cookie', [...cookies].map(([name, value]) => `${name}=${value}`).join('; '))
    }
    // The client only calls relative /api paths with a string.
    const url = new URL(input as string, origin)
    const response = await fetch(url, { ...init, headers })
    for (const line of response.headers.getSetCookie()) {
      const pair = line.split(';')[0]!
      const eq = pair.indexOf('=')
      if (eq > 0) cookies.set(pair.slice(0, eq).trim(), pair.slice(eq + 1).trim())
    }
    return response
  }

  return createGateway({
    getTurnstileToken: () => Promise.resolve(TEST_TURNSTILE_TOKEN),
    fetch: doFetch,
  })
}
