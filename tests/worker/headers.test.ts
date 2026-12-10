import { SELF } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'
import { SECURITY_HEADERS } from '../../worker/security/headers'
import { APP_ORIGIN, apiFetch } from './helpers'

function expectSecurityHeaders(response: Response): void {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    expect(response.headers.get(name), name).toBe(value)
  }
}

describe('security headers', () => {
  it('match docs/10 exactly', () => {
    expect(SECURITY_HEADERS['Content-Security-Policy']).toBe(
      "default-src 'none'; script-src 'self' https://challenges.cloudflare.com; style-src 'self'; style-src-elem 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src https://challenges.cloudflare.com; manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'; require-trusted-types-for 'script'; trusted-types settle-sw; upgrade-insecure-requests; report-to csp; report-uri /api/csp-report",
    )
    expect(Object.keys(SECURITY_HEADERS)).toHaveLength(9)
  })

  it('are on the app page', async () => {
    const response = await SELF.fetch(`${APP_ORIGIN}/`)

    expect(response.status).toBe(200)
    expectSecurityHeaders(response)
  })

  it('are on a client-side route served by the SPA fallback', async () => {
    const response = await SELF.fetch(`${APP_ORIGIN}/decisions/some-id`)

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('text/html')
    expectSecurityHeaders(response)
  })

  it('are on a hashed build asset', async () => {
    const page = await (await SELF.fetch(`${APP_ORIGIN}/`)).text()
    const scriptPath = /<script[^>]+src="(\/assets\/[^"]+\.js)"/.exec(page)?.[1]
    expect(scriptPath).toBeDefined()

    const response = await SELF.fetch(`${APP_ORIGIN}${scriptPath}`)

    expect(response.status).toBe(200)
    expectSecurityHeaders(response)
  })

  it('are on an /api error, with no-store and no CORS headers', async () => {
    const response = await apiFetch('/api/nope')

    expect(response.status).toBe(404)
    expectSecurityHeaders(response)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(
      [...response.headers.keys()].filter((name) => name.startsWith('access-control-')),
    ).toEqual([])
  })
})
