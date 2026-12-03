import { z } from 'zod'
import { ApiError } from '../http'

const SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const SITEVERIFY_TIMEOUT_MS = 5_000
export const TURNSTILE_ACTION = 'session'

const SiteverifyResponseSchema = z.object({
  success: z.boolean(),
  hostname: z.string().optional(),
  action: z.string().optional(),
  'error-codes': z.array(z.string()).default([]),
})

export interface TurnstileCheck {
  token: string
  secretKey: string
  remoteIp: string | undefined
  // Undefined skips the check: Cloudflare's test keys return example.com and no action.
  expectedHostname: string | undefined
  expectedAction: string | undefined
}

export type TurnstileResult = { ok: true } | { ok: false; reasons: string[] }

export async function verifyTurnstile(check: TurnstileCheck): Promise<TurnstileResult> {
  const form = new FormData()
  form.set('secret', check.secretKey)
  form.set('response', check.token)
  if (check.remoteIp) form.set('remoteip', check.remoteIp)

  let payload: unknown
  try {
    const response = await fetch(SITEVERIFY_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
    })
    payload = await response.json()
  } catch {
    throw new ApiError(503, 'service_unavailable', 'The challenge service is unavailable.')
  }

  const result = SiteverifyResponseSchema.safeParse(payload)
  if (!result.success) {
    throw new ApiError(503, 'service_unavailable', 'The challenge service is unavailable.')
  }

  const reasons = [...result.data['error-codes']]
  if (!result.data.success) reasons.push('not_successful')
  if (check.expectedHostname !== undefined && result.data.hostname !== check.expectedHostname) {
    reasons.push('hostname_mismatch')
  }
  if (check.expectedAction !== undefined && result.data.action !== check.expectedAction) {
    reasons.push('action_mismatch')
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons }
}
