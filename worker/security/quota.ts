import { DurableObject } from 'cloudflare:workers'

// A Worker that dies between reserve and settle would otherwise hold its reservation (and the
// session's one in-flight slot) for the rest of the day. Longer than a turn's two calls at their
// upstream deadline.
export const STALE_RESERVATION_MS = 4 * 60 * 1000
const SESSION_AND_IP_RETENTION_MS = 48 * 60 * 60 * 1000
const GLOBAL_RETENTION_MS = 40 * 24 * 60 * 60 * 1000

interface Reservation {
  amountUsd: number
  reservedAtMs: number
}

type Reservations = Record<string, Reservation>

function activeReservations(reservations: Reservations, nowMs: number): Reservations {
  return Object.fromEntries(
    Object.entries(reservations).filter(([, r]) => nowMs - r.reservedAtMs < STALE_RESERVATION_MS),
  )
}

function reservedUsd(reservations: Reservations): number {
  return Object.values(reservations).reduce((total, r) => total + r.amountUsd, 0)
}

export interface Settlement {
  reservationId: string
  actualUsd: number
  completed: boolean
}

export interface QuotaReserveRequest {
  reservationId: string
  amountUsd: number
  nowMs: number
  dayKey: string
  maxUsd: number
  maxCalls?: number
  maxInFlight?: number
}

export type QuotaReserveResult =
  { ok: true } | { ok: false; reason: 'quota_exhausted' | 'in_flight' }

export interface QuotaUsage {
  calls: number
  spentUsd: number
}

interface QuotaState {
  dayKey: string
  calls: number
  spentUsd: number
  reservations: Reservations
}

/** Daily meter for one session or one IP hash. Durable Objects serialise calls, so checks are exact. */
export class QuotaDO extends DurableObject<Env> {
  private async load(dayKey: string, nowMs: number): Promise<QuotaState> {
    const stored = await this.ctx.storage.get<QuotaState>('state')
    if (!stored || stored.dayKey !== dayKey) {
      return { dayKey, calls: 0, spentUsd: 0, reservations: {} }
    }
    return { ...stored, reservations: activeReservations(stored.reservations, nowMs) }
  }

  private async save(state: QuotaState, nowMs: number): Promise<void> {
    await this.ctx.storage.put('state', state)
    await this.ctx.storage.setAlarm(nowMs + SESSION_AND_IP_RETENTION_MS)
  }

  async reserve(request: QuotaReserveRequest): Promise<QuotaReserveResult> {
    const state = await this.load(request.dayKey, request.nowMs)
    const inFlight = Object.keys(state.reservations).length

    if (request.maxInFlight !== undefined && inFlight >= request.maxInFlight) {
      return { ok: false, reason: 'in_flight' }
    }
    if (request.maxCalls !== undefined && state.calls + inFlight + 1 > request.maxCalls) {
      return { ok: false, reason: 'quota_exhausted' }
    }
    if (state.spentUsd + reservedUsd(state.reservations) + request.amountUsd > request.maxUsd) {
      return { ok: false, reason: 'quota_exhausted' }
    }

    state.reservations[request.reservationId] = {
      amountUsd: request.amountUsd,
      reservedAtMs: request.nowMs,
    }
    await this.save(state, request.nowMs)
    return { ok: true }
  }

  async settle(settlement: Settlement, dayKey: string, nowMs: number): Promise<void> {
    const state = await this.load(dayKey, nowMs)
    delete state.reservations[settlement.reservationId]
    state.spentUsd += settlement.actualUsd
    if (settlement.completed) state.calls += 1
    await this.save(state, nowMs)
  }

  async usage(dayKey: string, nowMs: number): Promise<QuotaUsage> {
    const state = await this.load(dayKey, nowMs)
    return { calls: state.calls, spentUsd: state.spentUsd }
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll()
  }
}

export interface BudgetReserveRequest {
  reservationId: string
  amountUsd: number
  nowMs: number
  dayKey: string
  monthKey: string
  dailyLimitUsd: number
  monthlyLimitUsd: number
}

export type BudgetReserveResult = { ok: true } | { ok: false; period: 'day' | 'month' }

interface BudgetState {
  dayKey: string
  monthKey: string
  dailyUsd: number
  monthlyUsd: number
  reservations: Reservations
}

/** Global daily and monthly spend across every user (a single instance). */
export class BudgetDO extends DurableObject<Env> {
  private async load(dayKey: string, monthKey: string, nowMs: number): Promise<BudgetState> {
    const stored = await this.ctx.storage.get<BudgetState>('state')
    const state: BudgetState = stored ?? {
      dayKey,
      monthKey,
      dailyUsd: 0,
      monthlyUsd: 0,
      reservations: {},
    }
    if (state.monthKey !== monthKey) {
      return { dayKey, monthKey, dailyUsd: 0, monthlyUsd: 0, reservations: {} }
    }
    if (state.dayKey !== dayKey) {
      state.dayKey = dayKey
      state.dailyUsd = 0
    }
    return { ...state, reservations: activeReservations(state.reservations, nowMs) }
  }

  private async save(state: BudgetState, nowMs: number): Promise<void> {
    await this.ctx.storage.put('state', state)
    await this.ctx.storage.setAlarm(nowMs + GLOBAL_RETENTION_MS)
  }

  async reserve(request: BudgetReserveRequest): Promise<BudgetReserveResult> {
    const state = await this.load(request.dayKey, request.monthKey, request.nowMs)
    const pending = reservedUsd(state.reservations) + request.amountUsd

    if (state.monthlyUsd + pending > request.monthlyLimitUsd) return { ok: false, period: 'month' }
    if (state.dailyUsd + pending > request.dailyLimitUsd) return { ok: false, period: 'day' }

    state.reservations[request.reservationId] = {
      amountUsd: request.amountUsd,
      reservedAtMs: request.nowMs,
    }
    await this.save(state, request.nowMs)
    return { ok: true }
  }

  async settle(
    settlement: Settlement,
    dayKey: string,
    monthKey: string,
    nowMs: number,
  ): Promise<void> {
    const state = await this.load(dayKey, monthKey, nowMs)
    delete state.reservations[settlement.reservationId]
    state.dailyUsd += settlement.actualUsd
    state.monthlyUsd += settlement.actualUsd
    await this.save(state, nowMs)
  }

  override async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll()
  }
}

export function sessionQuota(env: Env, sessionId: string): DurableObjectStub<QuotaDO> {
  return env.QUOTA.get(env.QUOTA.idFromName(`session:${sessionId}`))
}

export function ipQuota(env: Env, ipHash: string): DurableObjectStub<QuotaDO> {
  return env.QUOTA.get(env.QUOTA.idFromName(`ip:${ipHash}`))
}

export function globalBudget(env: Env): DurableObjectStub<BudgetDO> {
  return env.BUDGET.get(env.BUDGET.idFromName('global'))
}
