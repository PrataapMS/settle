import { afterEach, describe, expect, it, vi } from 'vitest'
import wranglerConfig from '../../wrangler.jsonc?raw'
import { invoke } from './helpers'

const SECRET_NAMES = [
  'OPENROUTER_API_KEY',
  'JEV_API_KEY',
  'TURNSTILE_SECRET_KEY',
  'SESSION_SECRET',
  'SESSION_SECRET_PREVIOUS',
  'IP_HASH_SECRET',
]

function getConfig(overrides: Partial<Env>): Promise<Response> {
  return invoke('/api/config', { env: overrides })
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

  it.each([
    [true, 'sk-or-test-key-0000', true],
    [true, '', false],
    [false, 'sk-or-test-key-0000', false],
  ])(
    'offers Jev when JEV_TURN_CHECK is %s and the OpenRouter key is "%s": %s',
    async (enabled, key, available) => {
      const response = await getConfig({ JEV_TURN_CHECK: enabled, OPENROUTER_API_KEY: key })

      expect(await response.json()).toMatchObject({ jev_available: available })
    },
  )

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

  it.each(['production', 'staging'])(
    'refuses to run in %s without its secrets',
    async (environment) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined)

      const response = await getConfig({
        ENVIRONMENT: environment,
        SESSION_SECRET: '',
        IP_HASH_SECRET: '',
        TURNSTILE_SECRET_KEY: '',
      })

      expect(response.status).toBe(503)
    },
  )

  it('refuses a short session secret', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const response = await getConfig({ SESSION_SECRET: 'too-short' })

    expect(response.status).toBe(503)
  })

  it('refuses to run without a Turnstile site key', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined)

    const response = await getConfig({ TURNSTILE_SITE_KEY: '' })

    expect(response.status).toBe(503)
  })
})
