import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../../worker/index'
import { APP_ORIGIN, IncomingRequest, uniqueIp } from './helpers'

const MARKER = 'MARKER-7f3a-private-message-text'
const CLIENT_IP = '203.0.113.77'

afterEach(() => {
  vi.restoreAllMocks()
})

// Returns every console call made since capture started, one string per call.
function captureLogs(): () => string[] {
  const methods = ['log', 'info', 'warn', 'error', 'debug'] as const
  const spies = methods.map((method) =>
    vi.spyOn(console, method).mockImplementation(() => undefined),
  )
  return () => spies.flatMap((spy) => spy.mock.calls.map((args) => args.map(String).join(' ')))
}

describe('request logging', () => {
  it('writes one metadata line per request', async () => {
    const logs = captureLogs()

    await worker.fetch(
      new IncomingRequest(`${APP_ORIGIN}/api/health`, {
        headers: { 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': uniqueIp() },
      }),
      env,
    )

    const lines = logs()
    expect(lines).toHaveLength(1)
    expect(JSON.parse(lines[0] ?? '')).toMatchObject({
      event: 'api_request',
      method: 'GET',
      endpoint: '/api/health',
      status: 200,
    })
  })

  it('never logs message text, paths, headers, cookies, IPs or bodies', async () => {
    const logs = captureLogs()
    const requests = [
      new IncomingRequest(`${APP_ORIGIN}/api/usage`, {
        headers: {
          'Sec-Fetch-Site': 'same-origin',
          Cookie: `__Host-settle_sid=${MARKER}`,
          'CF-Connecting-IP': CLIENT_IP,
        },
      }),
      new IncomingRequest(`${APP_ORIGIN}/api/${MARKER}`, {
        method: 'POST',
        headers: {
          Origin: APP_ORIGIN,
          'Content-Type': 'application/json',
          'X-Note': MARKER,
          'CF-Connecting-IP': CLIENT_IP,
        },
        body: JSON.stringify({ text: MARKER }),
      }),
      new IncomingRequest(`${APP_ORIGIN}/api/health`, {
        method: 'POST',
        headers: {
          Origin: APP_ORIGIN,
          'Content-Type': 'application/json',
          'CF-Connecting-IP': CLIENT_IP,
        },
        body: `{"text": "${MARKER}`,
      }),
      new IncomingRequest(`${APP_ORIGIN}/api/health?q=${MARKER}`, {
        headers: {
          'Sec-Fetch-Site': 'same-origin',
          Cookie: `__Host-settle_sid=${MARKER}`,
          'CF-Connecting-IP': CLIENT_IP,
        },
      }),
    ]

    for (const request of requests) {
      await worker.fetch(request, env)
    }

    const output = logs().join('\n')
    expect(output).not.toContain(MARKER)
    expect(output).not.toContain(CLIENT_IP)
  })
})
