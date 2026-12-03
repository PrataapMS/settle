import { z } from 'zod'
import { StarterId } from '@/core/starters'
import { Frame } from './frame'
import { GuardFinding } from './log'
import { LoggedRoute, RouteOutput } from './output'
import { State } from './state'

// Request and response bodies of /api (docs/02, API). Limits follow docs/10 (Input limits).

export const MAX_TEXT_CHARS = 4000
export const MAX_RECENT_TURNS = 2

const Text = z.string().min(1).max(MAX_TEXT_CHARS)
const ModelId = z.string().min(1).max(200)

export const API_ERROR_CODES = [
  'invalid_json',
  'invalid_request',
  'session_required',
  'forbidden',
  'challenge_failed',
  'not_found',
  'method_not_allowed',
  'too_large',
  'unsupported_media_type',
  'rate_limited',
  'quota_exhausted',
  'internal_error',
  'service_unavailable',
  'budget_exhausted',
  'upstream_unavailable',
  'upstream_timeout',
] as const
export const ApiErrorCode = z.enum(API_ERROR_CODES)
export type ApiErrorCode = z.infer<typeof ApiErrorCode>

export const ErrorEnvelope = z.object({
  error: z.object({
    // Kept open so a newer Worker's code still reaches the UI as an error.
    code: z.string(),
    message: z.string(),
    retry_after_s: z.number().nonnegative().optional(),
  }),
})
export type ErrorEnvelope = z.infer<typeof ErrorEnvelope>

export const Usage = z.strictObject({
  prompt_tokens: z.int().min(0),
  completion_tokens: z.int().min(0),
  cost: z.number().min(0),
})
export type Usage = z.infer<typeof Usage>

/** Carried by every model-backed response, for the log entry and telemetry. */
export const CallMeta = z.strictObject({
  model: z.string(),
  prompt_version: z.string(),
  router_source: z.enum(['jev', 'model']).optional(),
  usage: Usage,
})
export type CallMeta = z.infer<typeof CallMeta>

export const UsageSummary = z.strictObject({
  calls_left: z.int().min(0),
  calls_limit: z.int().min(0),
  budget_left_usd: z.number().min(0),
  resets_at: z.string(),
})
export type UsageSummary = z.infer<typeof UsageSummary>

export const PublicConfig = z.strictObject({
  turnstile_site_key: z.string(),
  models: z.array(z.strictObject({ id: z.string(), label: z.string() })),
  jev_available: z.boolean(),
  limits: z.strictObject({ session_daily_calls: z.int(), session_daily_usd: z.number() }),
})
export type PublicConfig = z.infer<typeof PublicConfig>

export const SessionRequest = z.strictObject({ turnstile_token: z.string().min(1).max(2048) })
export type SessionRequest = z.infer<typeof SessionRequest>

export const SessionResponse = z.strictObject({ expires_at: z.string(), usage: UsageSummary })
export type SessionResponse = z.infer<typeof SessionResponse>

/** What the turn check sees of the current decision (prompts/README.md, Assembly). */
export const RouteContext = z.discriminatedUnion('no_decision', [
  z.strictObject({ no_decision: z.literal(true) }),
  z.strictObject({
    no_decision: z.literal(false),
    title: z.string().max(200),
    options: z.array(z.string().max(200)).max(10),
    last_summary: z.string().max(MAX_TEXT_CHARS),
    open_questions: z.array(z.string().max(500)).max(10),
  }),
])
export type RouteContext = z.infer<typeof RouteContext>

export const RouteRequest = z.strictObject({
  text: Text,
  ctx: RouteContext,
  // The user's "Fast turn check (Jev)" setting; the Worker uses Jev only where it is available.
  jev: z.boolean().optional(),
})
export type RouteRequest = z.infer<typeof RouteRequest>

export const RouteResponse = RouteOutput.extend({
  source: z.enum(['jev', 'model']),
  meta: CallMeta,
})
export type RouteResponse = z.infer<typeof RouteResponse>

/** One earlier decision turn, reply text only. */
export const TurnPair = z.strictObject({
  user: z.string().max(MAX_TEXT_CHARS),
  settle: z.string().max(MAX_TEXT_CHARS),
})
export type TurnPair = z.infer<typeof TurnPair>

/** `starter` names a starter frame; the Worker looks the frame up, the browser never sends one. */
export const FrameTurnRequest = z.strictObject({
  text: Text,
  model: ModelId.optional(),
  starter: StarterId.optional(),
})
export type FrameTurnRequest = z.infer<typeof FrameTurnRequest>

export const DecisionTurnRequest = z.strictObject({
  text: Text,
  frame: Frame,
  state: State,
  recent: z.array(TurnPair).max(MAX_RECENT_TURNS),
  route: LoggedRoute,
  model: ModelId.optional(),
})
export type DecisionTurnRequest = z.infer<typeof DecisionTurnRequest>

/** A turn that did not pass checks after repair: the prose is shown muted, nothing applied. */
export const FailedTurn = z.strictObject({
  ok: z.literal(false),
  reason: z.string(),
  prose: z.string().nullable(),
  meta: CallMeta,
})
export type FailedTurn = z.infer<typeof FailedTurn>

// The output is checked separately, so a bad output becomes a failed turn rather than an error.
export const TurnEnvelope = z.discriminatedUnion('ok', [
  z.strictObject({
    ok: z.literal(true),
    output: z.unknown(),
    meta: CallMeta,
    guard_findings: z.array(GuardFinding).optional(),
  }),
  FailedTurn,
])

export type TurnResult<T> =
  { ok: true; output: T; meta: CallMeta; guard_findings?: GuardFinding[] } | FailedTurn

export const MetaRequest = z.strictObject({ question: Text, state: State })
export type MetaRequest = z.infer<typeof MetaRequest>

export const MetaResponse = z.strictObject({ answer: z.string(), meta: CallMeta })
export type MetaResponse = z.infer<typeof MetaResponse>
