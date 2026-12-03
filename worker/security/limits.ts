import { ApiError } from '../http'
import { hmacSign, importHmacKey, toBase64Url } from './hmac'

// Every Rate Limiting binding uses a 60 s period (wrangler.jsonc).
const RATE_LIMIT_PERIOD_S = 60

export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10)
}

export function utcMonth(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 7)
}

export function secondsUntilNextUtcDay(nowMs: number): number {
  const next = new Date(nowMs)
  next.setUTCHours(24, 0, 0, 0)
  return Math.ceil((next.getTime() - nowMs) / 1000)
}

export function secondsUntilNextUtcMonth(nowMs: number): number {
  const now = new Date(nowMs)
  const next = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)
  return Math.ceil((next - nowMs) / 1000)
}

export function clientIp(request: Request): string | undefined {
  return request.headers.get('CF-Connecting-IP') ?? undefined
}

// Keyed by the UTC day, so a hash can't be reversed or linked across days (docs/10).
export async function hashIp(
  ipHashSecret: string,
  ip: string | undefined,
  nowMs: number,
): Promise<string> {
  const key = await importHmacKey(ipHashSecret)
  const digest = await hmacSign(key, `${ip ?? 'unknown'}|${utcDay(nowMs)}`)
  return toBase64Url(digest)
}

export async function enforceRateLimit(limiter: RateLimit, key: string): Promise<void> {
  const { success } = await limiter.limit({ key })
  if (!success) {
    throw new ApiError(429, 'rate_limited', 'Too many requests. Try again shortly.', {
      retryAfterS: RATE_LIMIT_PERIOD_S,
    })
  }
}
