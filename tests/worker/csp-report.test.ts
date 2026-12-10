import { describe, expect, it, vi } from 'vitest'
import { readViolation } from '../../worker/endpoints/csp-report'
import { APP_ORIGIN, apiFetch, uniqueIp, type ErrorEnvelope } from './helpers'

const LEGACY_REPORT = {
  'csp-report': {
    'document-uri': `${APP_ORIGIN}/decisions/abc?token=secret`,
    'effective-directive': 'script-src-elem',
    'blocked-uri': 'https://evil.example/payload.js?session=secret',
    'original-policy': "default-src 'none'",
  },
}

const REPORTING_API_REPORT = [
  {
    type: 'csp-violation',
    url: `${APP_ORIGIN}/decisions/abc`,
    body: {
      effectiveDirective: 'style-src-elem',
      blockedURL: 'inline',
      disposition: 'enforce',
    },
  },
]

function sendReport(
  body: unknown,
  init: { contentType?: string; ip?: string; headers?: HeadersInit } = {},
): Promise<Response> {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', init.contentType ?? 'application/csp-report')
  if (init.ip) headers.set('CF-Connecting-IP', init.ip)
  return apiFetch('/api/csp-report', { method: 'POST', headers, body: JSON.stringify(body) })
}

describe('POST /api/csp-report', () => {
  it('takes a legacy report and answers 204 with no body', async () => {
    const response = await sendReport(LEGACY_REPORT)

    expect(response.status).toBe(204)
    expect(await response.text()).toBe('')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  it('takes a Reporting API report', async () => {
    const response = await sendReport(REPORTING_API_REPORT, {
      contentType: 'application/reports+json',
    })

    expect(response.status).toBe(204)
  })

  it('takes a report the browser sends with no Origin header', async () => {
    const response = await apiFetch('/api/csp-report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/csp-report', 'Sec-Fetch-Site': 'none' },
      body: JSON.stringify(LEGACY_REPORT),
    })

    expect(response.status).toBe(204)
  })

  it('logs the directive and the blocked origin only, never a path or a query', async () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)

    await sendReport(LEGACY_REPORT)

    const line = log.mock.calls.map(([text]) => String(text)).find((text) => text.includes('csp'))
    expect(line).toBeDefined()
    const logged = JSON.parse(line as string) as Record<string, unknown>
    expect(logged).toMatchObject({
      alert: 'csp_violation',
      report_directive: 'script-src-elem',
      report_blocked: 'https://evil.example',
    })
    expect(line).not.toContain('payload.js')
    expect(line).not.toContain('secret')
  })

  it('refuses a body that is not a report', async () => {
    const response = await sendReport(LEGACY_REPORT, { contentType: 'application/json' })

    expect(response.status).toBe(415)
    expect((await response.json<ErrorEnvelope>()).error.code).toBe('unsupported_media_type')
  })

  it('refuses a report from another origin', async () => {
    const response = await sendReport(LEGACY_REPORT, {
      headers: { Origin: 'https://evil.example', 'Sec-Fetch-Site': 'cross-site' },
    })

    expect(response.status).toBe(403)
  })

  it('refuses a report over the 8 KB cap', async () => {
    const padded = {
      'csp-report': { ...LEGACY_REPORT['csp-report'], 'original-policy': 'x'.repeat(9 * 1024) },
    }

    const response = await sendReport(padded)

    expect(response.status).toBe(413)
  })

  it('rate limits reports per address, apart from the app’s own calls', async () => {
    const ip = uniqueIp()

    const statuses: number[] = []
    for (let attempt = 0; attempt < 11; attempt += 1) {
      statuses.push((await sendReport(LEGACY_REPORT, { ip })).status)
    }
    const health = await apiFetch('/api/health', { headers: { 'CF-Connecting-IP': ip } })

    expect(statuses.slice(0, 10)).toEqual(Array<number>(10).fill(204))
    expect(statuses[10]).toBe(429)
    expect(health.status).toBe(200)
  })
})

describe('readViolation', () => {
  it('keeps keywords such as inline and eval as they are', () => {
    expect(readViolation(REPORTING_API_REPORT)).toEqual({
      directive: 'style-src-elem',
      blocked: 'inline',
    })
  })

  it('reduces data and blob URLs to their scheme', () => {
    const report = { 'csp-report': { 'blocked-uri': 'data:text/html,<script>alert(1)</script>' } }

    expect(readViolation(report)).toEqual({ directive: 'unknown', blocked: 'data:' })
  })

  it('drops a directive that is not a directive name', () => {
    const report = { 'csp-report': { 'effective-directive': '<img src=x onerror=alert(1)>' } }

    expect(readViolation(report)?.directive).toBe('unknown')
  })

  it('returns nothing for a body that is not a report', () => {
    expect(readViolation({ hello: 'world' })).toBeNull()
  })
})
