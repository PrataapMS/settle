import type { Secrets } from '../config'
import { ApiError } from '../http'
import { fromBase64Url, hmacSign, hmacVerify, importHmacKey, toBase64Url } from './hmac'

// __Host- means Secure, Path=/ and no Domain, so a sibling *.workers.dev site can't set it.
export const SESSION_COOKIE = '__Host-settle_sid'
export const SESSION_TTL_S = 24 * 60 * 60
const TOKEN_VERSION = 'v1'

export interface Session {
  id: string
  expiresAtMs: number
}

function signedPayload(id: string, expiresAtS: number): string {
  return `${TOKEN_VERSION}.${id}.${expiresAtS}`
}

export async function mintSession(
  sessionSecret: string,
  nowMs: number,
): Promise<{ session: Session; token: string }> {
  const id = toBase64Url(crypto.getRandomValues(new Uint8Array(16)))
  const expiresAtS = Math.floor(nowMs / 1000) + SESSION_TTL_S
  const signature = await hmacSign(
    await importHmacKey(sessionSecret),
    signedPayload(id, expiresAtS),
  )
  return {
    session: { id, expiresAtMs: expiresAtS * 1000 },
    token: `${id}.${expiresAtS}.${toBase64Url(signature)}`,
  }
}

export function sessionCookie(token: string): string {
  return `${SESSION_COOKIE}=${token}; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age=${SESSION_TTL_S}`
}

function readCookie(request: Request, name: string): string | undefined {
  const header = request.headers.get('Cookie') ?? ''
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return undefined
}

// The previous secret is accepted only while a rotation is in progress (docs/10, Keys and secrets).
export async function verifySessionToken(
  token: string,
  secrets: Pick<Secrets, 'sessionSecret' | 'sessionSecretPrevious'>,
  nowMs: number,
): Promise<Session | null> {
  const [id, expiresAtText, signatureText, ...extra] = token.split('.')
  if (!id || !expiresAtText || !signatureText || extra.length > 0) return null

  const expiresAtS = Number(expiresAtText)
  const signature = fromBase64Url(signatureText)
  if (!Number.isInteger(expiresAtS) || !signature) return null

  const candidates = [secrets.sessionSecret, secrets.sessionSecretPrevious].filter(
    (secret): secret is string => secret !== undefined,
  )
  for (const secret of candidates) {
    const key = await importHmacKey(secret)
    if (await hmacVerify(key, signature, signedPayload(id, expiresAtS))) {
      return expiresAtS * 1000 > nowMs ? { id, expiresAtMs: expiresAtS * 1000 } : null
    }
  }
  return null
}

export async function requireSession(
  request: Request,
  secrets: Pick<Secrets, 'sessionSecret' | 'sessionSecretPrevious'>,
  nowMs: number,
): Promise<Session> {
  const token = readCookie(request, SESSION_COOKIE)
  const session = token ? await verifySessionToken(token, secrets, nowMs) : null
  if (!session) {
    throw new ApiError(401, 'session_required', 'Start a session first.')
  }
  return session
}

// A short, one-way tag that lets logs group a session's requests without exposing its id.
export async function sessionLogPrefix(sessionId: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessionId))
  return toBase64Url(new Uint8Array(digest)).slice(0, 8)
}
