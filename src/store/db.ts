import { Dexie, type EntityTable, type Table } from 'dexie'
import type { LogEntry, State } from '@/core/schema'

/** One decision; `state` is a cache of `replay(log)`, rebuilt when its `log_head` is stale. */
export interface DecisionRow {
  id: string
  title: string
  /** Epoch ms of the first entry's `at`. */
  created_at: number
  /** Epoch ms of the last entry's `at`; entries carry local offsets, so strings don't sort. */
  updated_at: number
  state: State
  archived: boolean
}

/** Key-value UI settings (`key: 'settings'`, …); filled in by the settings store. */
export interface UiRow {
  key: string
  value: unknown
}

/** Which model-backed endpoint a telemetry row measures. */
export type TelemetryCall = 'route' | 'frame' | 'decision' | 'meta'

/** Local diagnostics per model call; never exported. */
export interface TelemetryRow {
  id?: number
  decision_id: string
  call: TelemetryCall
  /** Epoch ms when the call started. */
  at: number
  model: string
  prompt_tokens: number
  completion_tokens: number
  cost: number
  latency_ms: number
}

/** A telemetry row before it belongs to a stored decision. */
export type CallTelemetry = Omit<TelemetryRow, 'id' | 'decision_id'>

/** A ticked next-72h item: presence means ticked (not part of the decision log). */
export interface CheckRow {
  decision_id: string
  v: number
  i: number
}

export class SettleDb extends Dexie {
  decisions!: EntityTable<DecisionRow, 'id'>
  log!: Table<LogEntry, [string, number]>
  ui!: EntityTable<UiRow, 'key'>
  telemetry!: EntityTable<TelemetryRow, 'id'>
  checks!: Table<CheckRow, [string, number, number]>

  constructor(name = 'settle') {
    super(name)
    // docs/06, Dexie schema. Add a new version (never edit this one) for schema changes.
    this.version(1).stores({
      decisions: 'id, updated_at, title',
      log: '[decision_id+seq], decision_id, kind',
      ui: 'key',
      telemetry: '++id, decision_id, at',
      checks: '[decision_id+v+i], decision_id',
    })
  }
}

/** A decision's log entries in seq order. */
export function decisionLog(db: SettleDb, decisionId: string) {
  return db.log
    .where('[decision_id+seq]')
    .between([decisionId, Dexie.minKey], [decisionId, Dexie.maxKey])
}

/** Removes a decision and everything stored for it; call inside a transaction over all four. */
export async function deleteDecisionData(db: SettleDb, decisionId: string): Promise<void> {
  await Promise.all([
    db.decisions.delete(decisionId),
    decisionLog(db, decisionId).delete(),
    db.checks.where('decision_id').equals(decisionId).delete(),
    db.telemetry.where('decision_id').equals(decisionId).delete(),
  ])
}
