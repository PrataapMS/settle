import { GatewayError } from '@/api/client'
import { MAX_TEXT_CHARS } from '@/core/schema'

// What each /api error means to the user (docs/02, Error handling).

export interface ErrorInfo {
  code: string
  message: string
  /** Seconds before a retry can work (429 and budget refusals). */
  retryAfterS: number | null
  /** The composer stays disabled until this many seconds pass; reading and export still work. */
  blocksSending: boolean
  requestId: string | null
}

const MESSAGES: Record<string, string> = {
  session_required: 'Your session expired. Try again.',
  challenge_failed: "The security check didn't pass. Try again.",
  too_large: `That message is too long: ${MAX_TEXT_CHARS.toLocaleString('en-US')} characters at most.`,
  rate_limited: 'Too many messages at once. Wait a moment, then retry.',
  quota_exhausted: "You've used today's turns; they reset at 00:00 UTC.",
  budget_exhausted: 'Settle is resting until tomorrow.',
  upstream_unavailable: 'The model is busy right now. Retry in a moment.',
  upstream_timeout: 'The model took too long to answer. Retry.',
  service_unavailable: 'Settle is not available right now.',
  network: 'Settle could not be reached. Check your connection.',
  invalid_response: 'Settle sent an answer the app did not understand. Retry.',
  internal_error: 'Something went wrong on our side. Retry.',
}

const BLOCKING = new Set(['quota_exhausted', 'budget_exhausted'])

export function errorInfo(error: unknown): ErrorInfo {
  if (!(error instanceof GatewayError)) {
    return {
      code: 'unknown',
      message: 'Something went wrong. Try again.',
      retryAfterS: null,
      blocksSending: false,
      requestId: null,
    }
  }
  return {
    code: error.code,
    message: MESSAGES[error.code] ?? error.message,
    retryAfterS: error.retryAfterS ?? null,
    blocksSending: BLOCKING.has(error.code),
    requestId: error.requestId,
  }
}
