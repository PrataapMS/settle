import type { AppConfig } from '../config'
import { utcDay } from '../security/limits'
import { sessionQuota } from '../security/quota'

export interface UsageSummary {
  calls_left: number
  calls_limit: number
  budget_left_usd: number
  resets_at: string
}

export async function usageSummary(
  env: Env,
  config: AppConfig,
  sessionId: string,
  nowMs: number,
): Promise<UsageSummary> {
  const { calls, spentUsd } = await sessionQuota(env, sessionId).usage(utcDay(nowMs), nowMs)
  const nextDay = new Date(nowMs)
  nextDay.setUTCHours(24, 0, 0, 0)
  return {
    calls_left: Math.max(0, config.limits.session_daily_calls - calls),
    calls_limit: config.limits.session_daily_calls,
    budget_left_usd: Math.max(0, roundUsd(config.limits.session_daily_usd - spentUsd)),
    resets_at: nextDay.toISOString(),
  }
}

function roundUsd(amount: number): number {
  return Math.round(amount * 10_000) / 10_000
}
