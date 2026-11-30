import { z } from 'zod'
import type { RequestContext } from '../context'
import { ApiError, jsonResponse } from '../http'
import { clientIp, enforceRateLimit } from '../security/limits'
import { mintSession, sessionCookie, sessionLogPrefix } from '../security/session'
import { TURNSTILE_ACTION, verifyTurnstile } from '../security/turnstile'
import { usageSummary } from './usage-summary'

const SessionRequestSchema = z.strictObject({
  turnstile_token: z.string().min(1).max(2048),
})

/** POST /api/session: trade a Turnstile token for a signed session cookie (docs/10, Sessions). */
export async function createSession(context: RequestContext): Promise<Response> {
  const { request, env, config, nowMs, ipHash, logLine } = context
  await enforceRateLimit(env.RL_IP_SESSION, ipHash)

  const parsed = SessionRequestSchema.safeParse(context.body)
  if (!parsed.success) {
    throw new ApiError(400, 'invalid_request', 'Send {"turnstile_token": "..."}.')
  }

  // Cloudflare's test keys answer with hostname example.com and no action, so local
  // development checks only that the challenge passed.
  const enforceBinding = config.environment !== 'development'
  const challenge = await verifyTurnstile({
    token: parsed.data.turnstile_token,
    secretKey: config.secrets.turnstileSecretKey,
    remoteIp: clientIp(request),
    expectedHostname: enforceBinding ? new URL(request.url).hostname : undefined,
    expectedAction: enforceBinding ? TURNSTILE_ACTION : undefined,
  })
  if (!challenge.ok) {
    logLine.error_detail = challenge.reasons.join(',')
    throw new ApiError(403, 'challenge_failed', 'The challenge did not pass. Try again.')
  }

  const { session, token } = await mintSession(config.secrets.sessionSecret, nowMs)
  logLine.session_prefix = await sessionLogPrefix(session.id)
  return jsonResponse(
    {
      expires_at: new Date(session.expiresAtMs).toISOString(),
      usage: await usageSummary(env, config, session.id, nowMs),
    },
    { headers: { 'Set-Cookie': sessionCookie(token) } },
  )
}
