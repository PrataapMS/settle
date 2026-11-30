import type { AppConfig } from './config'
import { jsonResponse } from './http'

export interface RequestContext {
  request: Request
  env: Env
  config: AppConfig
  body: unknown
}

export type HttpMethod = 'GET' | 'POST'

export interface Route {
  method: HttpMethod
  handle: (context: RequestContext) => Response | Promise<Response>
}

function health(): Response {
  return jsonResponse({ status: 'ok' })
}

function publicConfig({ config }: RequestContext): Response {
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

export const ROUTES: Readonly<Record<string, Route>> = {
  '/api/health': { method: 'GET', handle: health },
  '/api/config': { method: 'GET', handle: publicConfig },
}
