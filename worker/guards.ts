import type { RequestContext, RouteHandler, RouteTable } from './context'
import { enforceRateLimit } from './security/limits'
import { requireSession, sessionLogPrefix, type Session } from './security/session'
import type { CallCounter } from './security/quota'
import { reserveSpend } from './security/spend'

export type ModelJob = 'frame_turn' | 'decision_turn' | 'route' | 'meta' | 'intuition'

type SessionRateLimiter =
  'RL_SESSION_TURN' | 'RL_SESSION_ROUTE' | 'RL_SESSION_META' | 'RL_SESSION_INTUITION'

interface JobSpec {
  limiter: SessionRateLimiter
  // Only frame and decision turns count as the user's daily turns; the rest have their own cap.
  counter: CallCounter
  // Fixed worst cases; frame and decision turns cover the call and its one repair call
  // (about $0.02 each on the default model at max_tokens).
  worstCaseUsd: number
}

export const JOBS: Readonly<Record<ModelJob, JobSpec>> = {
  frame_turn: { limiter: 'RL_SESSION_TURN', counter: 'turns', worstCaseUsd: 0.08 },
  decision_turn: { limiter: 'RL_SESSION_TURN', counter: 'turns', worstCaseUsd: 0.08 },
  // Jev's price varies with the model it picks; covers a Jev try plus the fallback.
  route: { limiter: 'RL_SESSION_ROUTE', counter: 'aux_calls', worstCaseUsd: 0.02 },
  meta: { limiter: 'RL_SESSION_META', counter: 'aux_calls', worstCaseUsd: 0.02 },
  intuition: { limiter: 'RL_SESSION_INTUITION', counter: 'aux_calls', worstCaseUsd: 0.01 },
}

export interface GuardedContext extends RequestContext {
  session: Session
}

export interface MeteredResponse {
  response: Response
  // Actual upstream cost (OpenRouter `usage.cost`); 0 when nothing was generated.
  costUsd: number
  // False when the call ran but gave nothing usable (a turn that failed after its repair):
  // its cost is still metered, but it doesn't count toward the day's calls. Defaults to true.
  completed?: boolean
}

const GUARDED_JOB = Symbol('guardedJob')

export type GuardedHandler = RouteHandler & { readonly [GUARDED_JOB]: ModelJob }

/**
 * Every model-backed endpoint must be wrapped in this (docs/10): session, per-job burst limit,
 * then reserve the worst case in every meter and settle to the actual cost, or to 0 on failure.
 */
export function withGuards(
  job: ModelJob,
  handler: (context: GuardedContext) => Promise<MeteredResponse>,
): GuardedHandler {
  const guarded: RouteHandler = async (context) => {
    const { env, config, nowMs } = context
    const session = await requireSession(context.request, config.secrets, nowMs)
    context.logLine.session_prefix = await sessionLogPrefix(session.id)
    await enforceRateLimit(env[JOBS[job].limiter], session.id)

    const reservation = await reserveSpend(
      context,
      session.id,
      JOBS[job].worstCaseUsd,
      JOBS[job].counter,
    )
    let metered: MeteredResponse
    try {
      metered = await handler({ ...context, session })
    } catch (error) {
      await reservation.settle(0, false)
      throw error
    }
    await reservation.settle(metered.costUsd, metered.completed ?? true)
    return metered.response
  }
  return Object.assign(guarded, { [GUARDED_JOB]: job })
}

export function isGuarded(handler: RouteHandler): handler is GuardedHandler {
  return GUARDED_JOB in handler
}

export function findUnguardedRoutes(
  routes: RouteTable,
  unguardedAllowlist: readonly string[],
): string[] {
  return Object.entries(routes)
    .filter(([path, route]) => !unguardedAllowlist.includes(path) && !isGuarded(route.handle))
    .map(([path]) => path)
}
