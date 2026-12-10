import { z } from 'zod'
import type { RequestContext } from '../context'
import { ApiError, noContentResponse } from '../http'
import { enforceRateLimit } from '../security/limits'

export const CSP_REPORT_PATH = '/api/csp-report'

// Browsers send reports out of band, so they carry no session and no app body. Keep the cap far
// below the /api cap: a report is a few hundred bytes (docs/10, Content Security Policy).
export const MAX_REPORT_BYTES = 8 * 1024

const REPORT_CONTENT_TYPES = ['application/csp-report', 'application/reports+json']

// Enough of each shape to name the directive and the blocked URL; everything else is ignored.
const LegacyReportSchema = z.object({
  'csp-report': z
    .object({
      'effective-directive': z.string().optional(),
      'violated-directive': z.string().optional(),
      'blocked-uri': z.string().optional(),
    })
    .loose(),
})

const ReportingApiSchema = z.array(
  z
    .object({
      type: z.string().optional(),
      body: z
        .object({
          effectiveDirective: z.string().optional(),
          blockedURL: z.string().optional(),
        })
        .loose()
        .optional(),
    })
    .loose(),
)

export interface Violation {
  directive: string
  blocked: string
}

// A directive name is a short token; anything else is attacker-controlled text, so it is dropped.
function directive(value: string | undefined): string {
  const token = value?.trim().split(/\s+/)[0] ?? ''
  return /^[a-z-]{1,32}$/.test(token) ? token : 'unknown'
}

/**
 * Only the origin of the blocked URL is kept: a full URL can carry a path, a query or a
 * fragment, none of which may reach the logs (docs/10, Logging). CSP keywords such as `inline`
 * and `eval` are already origin-free and pass through.
 */
function blockedOrigin(value: string | undefined): string {
  const text = value?.trim() ?? ''
  if (text === '') return 'unknown'
  if (/^[a-z-]{1,16}$/.test(text)) return text
  try {
    const url = new URL(text)
    return url.protocol === 'data:' || url.protocol === 'blob:' ? url.protocol : url.origin
  } catch {
    return 'unknown'
  }
}

export function readViolation(body: unknown): Violation | null {
  const legacy = LegacyReportSchema.safeParse(body)
  if (legacy.success) {
    const report = legacy.data['csp-report']
    return {
      directive: directive(report['effective-directive'] ?? report['violated-directive']),
      blocked: blockedOrigin(report['blocked-uri']),
    }
  }

  const reports = ReportingApiSchema.safeParse(body)
  const first = reports.success
    ? reports.data.find((report) => report.type === undefined || report.type === 'csp-violation')
    : undefined
  if (!first) return null
  return {
    directive: directive(first.body?.effectiveDirective),
    blocked: blockedOrigin(first.body?.blockedURL),
  }
}

export function assertReportContentType(request: Request): void {
  const mediaType = request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase()
  if (mediaType === undefined || !REPORT_CONTENT_TYPES.includes(mediaType)) {
    throw new ApiError(415, 'unsupported_media_type', 'Send a content security policy report.')
  }
}

/**
 * Takes the browser's report that content was blocked, so an attempt to inject a script or a
 * style shows up in the logs. Unauthenticated by design (the browser sends no cookie here), and
 * deliberately cheap: rate limited per address, body capped, nothing stored, nothing echoed.
 */
export async function postCspReport(context: RequestContext): Promise<Response> {
  await enforceRateLimit(context.env.RL_IP_REPORT, context.ipHash)

  const violation = readViolation(context.body)
  if (violation) {
    context.logLine.alert = 'csp_violation'
    context.logLine.report_directive = violation.directive
    context.logLine.report_blocked = violation.blocked
  }
  return noContentResponse()
}
