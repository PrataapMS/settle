import type { RequestContext } from '../context'
import { jsonResponse } from '../http'

/** GET /api/health */
export function getHealth(): Response {
  return jsonResponse({ status: 'ok' })
}

/** GET /api/config: only settings the browser may see. */
export function getPublicConfig({ config }: RequestContext): Response {
  return jsonResponse({
    turnstile_site_key: config.turnstileSiteKey,
    models: config.models,
    jev_available: config.jevAvailable,
    limits: {
      session_daily_calls: config.limits.session_daily_calls,
      session_daily_usd: config.limits.session_daily_usd,
    },
  })
}
