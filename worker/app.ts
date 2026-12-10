import { ConfigError, loadConfig } from './config'
import type { HttpMethod, RouteTable } from './context'
import { CSP_REPORT_PATH, MAX_REPORT_BYTES, assertReportContentType } from './endpoints/csp-report'
import { ApiError, REQUEST_ID_HEADER, errorResponse } from './http'
import { logRequest, type RequestLogLine } from './log'
import { clientIp, enforceRateLimit, hashIp } from './security/limits'
import {
  assertJsonContentType,
  assertReportOrigin,
  assertSameOrigin,
  readJsonBody,
} from './security/origin'

const API_PREFIX = '/api/'
const ALLOWED_METHODS: readonly string[] = ['GET', 'POST'] satisfies HttpMethod[]

async function handleApi(
  routes: RouteTable,
  request: Request,
  env: Env,
  endpoint: string,
  nowMs: number,
  logLine: RequestLogLine,
): Promise<Response> {
  // Policy violation reports are sent by the browser itself, out of band: no cookie, no Origin
  // on some engines, and their own media types. Everything else keeps the strict checks.
  const isReport = endpoint === CSP_REPORT_PATH
  if (isReport) {
    assertReportOrigin(request)
  } else {
    assertSameOrigin(request)
  }
  if (!ALLOWED_METHODS.includes(request.method)) {
    throw new ApiError(405, 'method_not_allowed', 'Use GET or POST.', {
      headers: { Allow: ALLOWED_METHODS.join(', ') },
    })
  }

  // Body checks run before routing so every /api path gets the same CSRF and size limits.
  let body: unknown = undefined
  if (request.method === 'POST') {
    if (isReport) {
      assertReportContentType(request)
      body = await readJsonBody(request, MAX_REPORT_BYTES)
    } else {
      assertJsonContentType(request)
      body = await readJsonBody(request)
    }
  }

  const config = loadConfig(env)
  const ipHash = await hashIp(config.secrets.ipHashSecret, clientIp(request), nowMs)
  // Reports have their own, much tighter limiter, so a flood of them can't use up the
  // allowance the app's own calls need.
  if (!isReport) await enforceRateLimit(env.RL_IP_API, ipHash)

  const route = routes[endpoint]
  if (!route) {
    throw new ApiError(404, 'not_found', 'Unknown API endpoint.')
  }
  if (route.method !== request.method) {
    throw new ApiError(405, 'method_not_allowed', `Use ${route.method}.`, {
      headers: { Allow: route.method },
    })
  }

  return route.handle({ request, env, config, body, nowMs, ipHash, logLine })
}

function toErrorResponse(error: unknown, logLine: RequestLogLine): Response {
  if (error instanceof ApiError) {
    logLine.error_code = error.code
    return errorResponse(error)
  }
  if (error instanceof ConfigError) {
    logLine.alert = 'misconfigured'
    logLine.error_name = error.name
    logLine.error_detail = error.message
    return errorResponse(
      new ApiError(503, 'service_unavailable', 'Settle is not available right now.'),
    )
  }
  // Unknown errors may embed request data in their message, so only the name is logged.
  logLine.alert = 'internal_error'
  logLine.error_name = error instanceof Error ? error.name : typeof error
  return errorResponse(new ApiError(500, 'internal_error', 'Something went wrong.'))
}

export interface ApiWorker {
  fetch: (request: Request, env: Env) => Promise<Response>
}

export function createWorker(routes: RouteTable): ApiWorker {
  return {
    async fetch(request, env) {
      const url = new URL(request.url)
      if (!url.pathname.startsWith(API_PREFIX)) {
        return env.ASSETS.fetch(request)
      }

      const nowMs = Date.now()
      const requestId = crypto.randomUUID()
      const endpoint = url.pathname
      const logLine: RequestLogLine = {
        request_id: requestId,
        method: request.method,
        // Paths are user-controlled, so only known endpoints are logged by name.
        endpoint: endpoint in routes ? endpoint : 'unmatched',
        status: 0,
        latency_ms: 0,
      }

      let response: Response
      try {
        response = await handleApi(routes, request, env, endpoint, nowMs, logLine)
      } catch (error) {
        response = toErrorResponse(error, logLine)
      }

      response.headers.set(REQUEST_ID_HEADER, requestId)
      logLine.status = response.status
      logLine.latency_ms = Date.now() - nowMs
      logRequest(logLine)
      return response
    },
  }
}
