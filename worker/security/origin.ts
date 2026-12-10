import { ApiError } from '../http'

export const MAX_BODY_BYTES = 64 * 1024

// CSRF defence (docs/10, Requests): only the app's own pages may call /api.
export function assertSameOrigin(request: Request): void {
  const appOrigin = new URL(request.url).origin
  const origin = request.headers.get('Origin')
  const fetchSite = request.headers.get('Sec-Fetch-Site')

  if (fetchSite !== null && fetchSite !== 'same-origin') {
    throw new ApiError(403, 'forbidden', 'Cross-site requests are not allowed.')
  }
  if (origin !== null && origin !== appOrigin) {
    throw new ApiError(403, 'forbidden', 'Cross-origin requests are not allowed.')
  }
  // Browsers always send Origin on POST, so a missing one means a non-browser or stripped request.
  if (request.method === 'POST' && origin === null) {
    throw new ApiError(403, 'forbidden', 'Requests must come from the app.')
  }
}

/**
 * Reports are sent by the browser's own reporting agent, which may omit Origin and sends
 * `Sec-Fetch-Site: none`, so neither can be required. A header that is present and names
 * another site is still refused, and the endpoint stays POST-only and unauthenticated.
 */
export function assertReportOrigin(request: Request): void {
  const appOrigin = new URL(request.url).origin
  const origin = request.headers.get('Origin')
  const fetchSite = request.headers.get('Sec-Fetch-Site')

  if (fetchSite !== null && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    throw new ApiError(403, 'forbidden', 'Cross-site requests are not allowed.')
  }
  if (origin !== null && origin !== 'null' && origin !== appOrigin) {
    throw new ApiError(403, 'forbidden', 'Cross-origin requests are not allowed.')
  }
}

export function assertJsonContentType(request: Request): void {
  const mediaType = request.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase()
  if (mediaType !== 'application/json') {
    throw new ApiError(415, 'unsupported_media_type', 'Send the body as application/json.')
  }
}

// Enforces the cap from Content-Length first, then while streaming, so a lying or absent
// header cannot make the Worker buffer more than the limit.
export async function readJsonBody(
  request: Request,
  maxBytes: number = MAX_BODY_BYTES,
): Promise<unknown> {
  const tooLarge = new ApiError(413, 'too_large', `The request body is over ${maxBytes} bytes.`)
  const declaredLength = Number(request.headers.get('Content-Length') ?? 0)
  if (declaredLength > maxBytes) {
    throw tooLarge
  }
  if (!request.body) {
    throw new ApiError(400, 'invalid_json', 'The request body is empty.')
  }

  const chunks: Uint8Array[] = []
  let receivedBytes = 0
  // Workers types leave request bodies untyped; they are always byte streams.
  const reader = (request.body as ReadableStream<Uint8Array>).getReader()
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    receivedBytes += value.byteLength
    if (receivedBytes > maxBytes) {
      await reader.cancel()
      throw tooLarge
    }
    chunks.push(value)
  }

  const bytes = new Uint8Array(receivedBytes)
  let offset = 0
  for (const chunk of chunks) {
    bytes.set(chunk, offset)
    offset += chunk.byteLength
  }

  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(bytes))
  } catch {
    throw new ApiError(400, 'invalid_json', 'The request body is not valid JSON.')
  }
}
