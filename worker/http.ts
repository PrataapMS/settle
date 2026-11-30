import { SECURITY_HEADERS } from './security/headers'

export const REQUEST_ID_HEADER = 'X-Request-Id'

export type ErrorCode =
  | 'invalid_json'
  | 'invalid_request'
  | 'session_required'
  | 'forbidden'
  | 'challenge_failed'
  | 'not_found'
  | 'method_not_allowed'
  | 'too_large'
  | 'unsupported_media_type'
  | 'rate_limited'
  | 'quota_exhausted'
  | 'internal_error'
  | 'service_unavailable'
  | 'budget_exhausted'

interface ApiErrorOptions {
  retryAfterS?: number
  headers?: Record<string, string>
}

// Thrown anywhere in request handling; the entry point turns it into the error envelope.
export class ApiError extends Error {
  readonly status: number
  readonly code: ErrorCode
  readonly options: ApiErrorOptions

  constructor(status: number, code: ErrorCode, message: string, options: ApiErrorOptions = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
    this.options = options
  }
}

export function jsonResponse(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers)
  headers.set('Content-Type', 'application/json; charset=utf-8')
  headers.set('Cache-Control', 'no-store')
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    headers.set(name, value)
  }
  return new Response(JSON.stringify(body), { ...init, headers })
}

// Envelope from docs/02 (Error handling); never carries upstream bodies, stacks or headers.
export function errorResponse(error: ApiError): Response {
  const { retryAfterS, headers = {} } = error.options
  const body = {
    error: {
      code: error.code,
      message: error.message,
      ...(retryAfterS === undefined ? {} : { retry_after_s: retryAfterS }),
    },
  }
  const responseHeaders =
    retryAfterS === undefined ? headers : { ...headers, 'Retry-After': String(retryAfterS) }
  return jsonResponse(body, { status: error.status, headers: responseHeaders })
}
