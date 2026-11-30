import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import worker from '../../worker/index'
import { APP_ORIGIN, IncomingRequest } from './helpers'

const MARKER = 'MARKER-7f3a-private-message-text'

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
        headers: { 'Sec-Fetch-Site': 'same-origin' },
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

  it('never logs message text, paths, headers or bodies', async () => {
    const logs = captureLogs()
    const requests = [
      new IncomingRequest(`${APP_ORIGIN}/api/${MARKER}`, {
        method: 'POST',
        headers: { Origin: APP_ORIGIN, 'Content-Type': 'application/json', 'X-Note': MARKER },
        body: JSON.stringify({ text: MARKER }),
      }),
      new IncomingRequest(`${APP_ORIGIN}/api/health`, {
        method: 'POST',
        headers: { Origin: APP_ORIGIN, 'Content-Type': 'application/json' },
        body: `{"text": "${MARKER}`,
      }),
      new IncomingRequest(`${APP_ORIGIN}/api/health?q=${MARKER}`, {
        headers: { 'Sec-Fetch-Site': 'same-origin', Cookie: `sid=${MARKER}` },
      }),
    ]

    for (const request of requests) {
      await worker.fetch(request, env)
    }

    expect(logs().join('\n')).not.toContain(MARKER)
  })
})
