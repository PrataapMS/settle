import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { APP_ORIGIN, apiFetch, postJson, uniqueIp, type ErrorEnvelope } from './helpers'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

async function expectError(response: Response, status: number, code: string): Promise<void> {
  expect(response.status).toBe(status)
  expect(response.headers.get('Content-Type')).toContain('application/json')
  const body: ErrorEnvelope = await response.json()
  expect(body.error.code).toBe(code)
  expect(body.error.message).toEqual(expect.any(String))
}

describe('GET /api/health', () => {
  it('answers ok with a request id', async () => {
    const response = await apiFetch('/api/health')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
    expect(response.headers.get('X-Request-Id')).toMatch(UUID)
  })
})

describe('GET /api/config', () => {
  it('returns only public settings', async () => {
    const response = await apiFetch('/api/config')

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({
      turnstile_site_key: '1x00000000000000000000AA',
      models: [
        { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5' },
        { id: 'anthropic/claude-haiku-5.5', label: 'Claude Haiku 5.5' },
      ],
      jev_available: false,
      limits: { session_daily_calls: 40, session_daily_usd: 0.75 },
    })
  })
})

describe('routing', () => {
  it('answers unknown /api paths with a 404 envelope', async () => {
    await expectError(await apiFetch('/api/does-not-exist'), 404, 'not_found')
  })

  it('answers a valid POST to an unknown path with 404 once the checks pass', async () => {
    await expectError(await postJson('/api/does-not-exist', { text: 'hi' }), 404, 'not_found')
  })

  it('rejects the wrong method for a known endpoint with 405 and Allow', async () => {
    const response = await postJson('/api/health', {})

    await expectError(response, 405, 'method_not_allowed')
    expect(response.headers.get('Allow')).toBe('GET')
  })

  it('rejects methods other than GET and POST with 405', async () => {
    const response = await apiFetch('/api/health', { method: 'DELETE' })

    await expectError(response, 405, 'method_not_allowed')
    expect(response.headers.get('Allow')).toBe('GET, POST')
  })
})

describe('CSRF checks', () => {
  it('rejects a cross-origin POST with 403', async () => {
    const response = await postJson('/api/health', {}, { Origin: 'https://evil.example' })

    await expectError(response, 403, 'forbidden')
  })

  it('rejects a POST without an Origin with 403', async () => {
    const response = await SELF.fetch(`${APP_ORIGIN}/api/health`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Sec-Fetch-Site': 'same-origin',
        'CF-Connecting-IP': uniqueIp(),
      },
      body: '{}',
    })

    await expectError(response, 403, 'forbidden')
  })

  it('rejects a cross-site GET with 403', async () => {
    const response = await apiFetch('/api/config', { headers: { 'Sec-Fetch-Site': 'cross-site' } })

    await expectError(response, 403, 'forbidden')
  })

  it('allows a same-origin GET without an Origin header', async () => {
    const response = await apiFetch('/api/config')

    expect(response.status).toBe(200)
  })
})

describe('request body checks', () => {
  it('rejects a non-JSON POST with 415', async () => {
    const response = await apiFetch('/api/health', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: 'hello',
    })

    await expectError(response, 415, 'unsupported_media_type')
  })

  it('rejects a 65 KB body with 413', async () => {
    const response = await postJson('/api/health', { text: 'x'.repeat(65 * 1024) })

    await expectError(response, 413, 'too_large')
  })

  it('rejects an oversized streamed body without Content-Length with 413', async () => {
    const chunk = new TextEncoder().encode('x'.repeat(16 * 1024))
    let sent = 0
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        if (sent >= 5) return controller.close()
        sent += 1
        controller.enqueue(chunk)
      },
    })

    const response = await apiFetch('/api/health', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
    })

    await expectError(response, 413, 'too_large')
  })

  it('rejects malformed JSON with 400', async () => {
    const response = await apiFetch('/api/health', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"text": ',
    })

    await expectError(response, 400, 'invalid_json')
  })
})
