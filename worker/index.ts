import { ConfigError, loadConfig } from './config'
import { ApiError, REQUEST_ID_HEADER, errorResponse } from './http'
import { logRequest, type RequestLogLine } from './log'
import { ROUTES, type HttpMethod } from './routes'
import { assertJsonContentType, assertSameOrigin, readJsonBody } from './security/origin'

const API_PREFIX = '/api/'
const ALLOWED_METHODS: readonly string[] = ['GET', 'POST'] satisfies HttpMethod[]

async function handleApi(request: Request, env: Env, endpoint: string): Promise<Response> {
  assertSameOrigin(request)
  if (!ALLOWED_METHODS.includes(request.method)) {
    throw new ApiError(405, 'method_not_allowed', 'Use GET or POST.', {
      headers: { Allow: ALLOWED_METHODS.join(', ') },
    })
  }

  // Body checks run before routing so every /api path gets the same CSRF and size limits.
  let body: unknown = undefined
  if (request.method === 'POST') {
    assertJsonContentType(request)
    body = await readJsonBody(request)
  }

  const route = ROUTES[endpoint]
  if (!route) {
    throw new ApiError(404, 'not_found', 'Unknown API endpoint.')
  }
  if (route.method !== request.method) {
    throw new ApiError(405, 'method_not_allowed', `Use ${route.method}.`, {
      headers: { Allow: route.method },
    })
  }

  const config = loadConfig(env)
  return route.handle({ request, env, config, body })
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

export default {
  async fetch(request, env): Promise<Response> {
    const url = new URL(request.url)
    if (!url.pathname.startsWith(API_PREFIX)) {
      return env.ASSETS.fetch(request)
    }

    const startedAt = Date.now()
    const requestId = crypto.randomUUID()
    // Paths are user-controlled, so only known endpoints are logged by name.
    const endpoint = url.pathname
    const logLine: RequestLogLine = {
      request_id: requestId,
      method: request.method,
      endpoint: endpoint in ROUTES ? endpoint : 'unmatched',
      status: 0,
      latency_ms: 0,
    }

    let response: Response
    try {
      response = await handleApi(request, env, endpoint)
    } catch (error) {
      response = toErrorResponse(error, logLine)
    }

    response.headers.set(REQUEST_ID_HEADER, requestId)
    logLine.status = response.status
    logLine.latency_ms = Date.now() - startedAt
    logRequest(logLine)
    return response
  },
} satisfies ExportedHandler<Env>
