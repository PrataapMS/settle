import { env } from 'cloudflare:test'
import { afterEach, describe, expect, it, vi } from 'vitest'
import wranglerConfig from '../../wrangler.jsonc?raw'
import worker from '../../worker/index'
import { APP_ORIGIN, IncomingRequest } from './helpers'

const SECRET_NAMES = [
  'OPENROUTER_API_KEY',
  'JEV_API_KEY',
  'TURNSTILE_SECRET_KEY',
  'SESSION_SECRET',
  'SESSION_SECRET_PREVIOUS',
  'IP_HASH_SECRET',
]

function getConfig(overrides: Partial<Env>): Promise<Response> {
  const request = new IncomingRequest(`${APP_ORIGIN}/api/config`, {
    headers: { 'Sec-Fetch-Site': 'same-origin' },
  })
  return worker.fetch(request, { ...env, ...overrides })
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('Worker configuration', () => {
  it('never names a secret in wrangler.jsonc', () => {
    for (const name of SECRET_NAMES) {
      expect(wranglerConfig).not.toContain(name)
    }
  })

  it('allows mock mode in development', async () => {
    const response = await getConfig({ LLM_MODE: 'mock' })

    expect(response.status).toBe(200)
  })

  it.each(['production', 'staging'])('refuses mock mode in %s with 503', async (environment) => {
    const logError = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const response = await getConfig({ ENVIRONMENT: environment, LLM_MODE: 'mock' })

    expect(response.status).toBe(503)
    expect(await response.json()).toMatchObject({ error: { code: 'service_unavailable' } })
    const logged = JSON.parse(String(logError.mock.calls[0]?.[0])) as Record<string, unknown>
    expect(logged).toMatchObject({ alert: 'misconfigured', status: 503 })
    expect(logged.error_detail).toContain('LLM_MODE')
  })

  it('refuses duplicate model ids', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const model = { id: 'anthropic/claude-sonnet-5.5', label: 'Claude Sonnet 5.5' }

    const response = await getConfig({ MODEL_ALLOWLIST: [model, model] })

    expect(response.status).toBe(503)
  })

  it('refuses to run without a Turnstile site key', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const response = await getConfig({ TURNSTILE_SITE_KEY: '' })

    expect(response.status).toBe(503)
  })
})
