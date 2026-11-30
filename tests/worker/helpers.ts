import { SELF } from 'cloudflare:test'

export const APP_ORIGIN = 'https://settle.test'

// Defaults to what the app's own same-origin fetch sends; tests override headers to attack it.
export function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  if (!headers.has('Sec-Fetch-Site')) headers.set('Sec-Fetch-Site', 'same-origin')
  if (init.method === 'POST' && !headers.has('Origin')) headers.set('Origin', APP_ORIGIN)
  return SELF.fetch(`${APP_ORIGIN}${path}`, { ...init, headers })
}

export function postJson(
  path: string,
  body: unknown,
  headers: HeadersInit = {},
): Promise<Response> {
  return apiFetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
}

// The Worker's fetch handler expects an incoming request type with Cloudflare's cf properties.
export const IncomingRequest = Request<unknown, IncomingRequestCfProperties>

export interface ErrorEnvelope {
  error: { code: string; message: string; retry_after_s?: number }
}
