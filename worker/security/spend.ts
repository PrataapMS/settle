import type { Limits } from '../config'
import type { RequestContext } from '../context'
import { ApiError } from '../http'
import { secondsUntilNextUtcDay, secondsUntilNextUtcMonth, utcDay, utcMonth } from './limits'
import { globalBudget, ipQuota, sessionQuota, type CallCounter, type Settlement } from './quota'

// The session meter allows one model call in flight; a second waits this long before retrying.
const IN_FLIGHT_RETRY_AFTER_S = 5

export interface SpendReservation {
  settle: (actualUsd: number, completed: boolean) => Promise<void>
}

/**
 * Reserves the worst-case cost in the session, IP and global meters, in that order, so the
 * cheapest refusal wins. A refusal releases the meters already reserved (docs/10, Rate limits).
 * The session also counts the call against its daily turns or its daily aux calls.
 */
export async function reserveSpend(
  context: RequestContext,
  sessionId: string,
  amountUsd: number,
  counter: CallCounter,
): Promise<SpendReservation> {
  const { env, config, nowMs, ipHash } = context
  const reservationId = crypto.randomUUID()
  const dayKey = utcDay(nowMs)
  const monthKey = utcMonth(nowMs)
  const releases: ((settlement: Settlement) => Promise<void>)[] = []
  const release = (settlement: Settlement) => Promise.allSettled(releases.map((r) => r(settlement)))
  const refused = { reservationId, actualUsd: 0, completed: false }

  const session = sessionQuota(env, sessionId)
  const sessionResult = await session.reserve({
    reservationId,
    amountUsd,
    nowMs,
    dayKey,
    maxUsd: config.limits.session_daily_usd,
    counter,
    maxCalls:
      counter === 'turns'
        ? config.limits.session_daily_calls
        : config.limits.session_daily_aux_calls,
    maxInFlight: 1,
  })
  if (!sessionResult.ok) {
    throw sessionResult.reason === 'in_flight'
      ? new ApiError(429, 'rate_limited', 'Another turn is still running.', {
          retryAfterS: IN_FLIGHT_RETRY_AFTER_S,
        })
      : quotaExhausted(nowMs)
  }
  releases.push((s) => session.settle(s, dayKey, nowMs, counter))

  const ip = ipQuota(env, ipHash)
  const ipResult = await ip.reserve({
    reservationId,
    amountUsd,
    nowMs,
    dayKey,
    maxUsd: ipDailyMaxUsd(config.limits),
  })
  if (!ipResult.ok) {
    await release(refused)
    throw quotaExhausted(nowMs)
  }
  releases.push((s) => ip.settle(s, dayKey, nowMs))

  const budget = globalBudget(env)
  const budgetResult = await budget.reserve({
    reservationId,
    amountUsd,
    nowMs,
    dayKey,
    monthKey,
    dailyLimitUsd: config.limits.global_daily_usd,
    monthlyLimitUsd: config.limits.global_monthly_usd,
  })
  if (!budgetResult.ok) {
    await release(refused)
    throw new ApiError(503, 'budget_exhausted', 'Settle is resting until the budget resets.', {
      retryAfterS:
        budgetResult.period === 'day'
          ? secondsUntilNextUtcDay(nowMs)
          : secondsUntilNextUtcMonth(nowMs),
    })
  }
  releases.push((s) => budget.settle(s, dayKey, monthKey, nowMs))

  return {
    settle: async (actualUsd, completed) => {
      const results = await release({ reservationId, actualUsd, completed })
      if (results.some((result) => result.status === 'rejected')) {
        // The stale-reservation timeout frees the slot; the alert flags the drift in spend.
        context.logLine.alert = 'settle_failed'
      }
    },
  }
}

/**
 * One address may spend the lower of its own daily cap and its share of the day's budget, so a
 * single address can never take the whole day and leave everyone else refused (docs/10).
 */
export function ipDailyMaxUsd(limits: Limits): number {
  return Math.min(limits.ip_daily_usd, limits.ip_daily_share * limits.global_daily_usd)
}

function quotaExhausted(nowMs: number): ApiError {
  return new ApiError(
    429,
    'quota_exhausted',
    "You've used today's turns; they reset at 00:00 UTC.",
    {
      retryAfterS: secondsUntilNextUtcDay(nowMs),
    },
  )
}
