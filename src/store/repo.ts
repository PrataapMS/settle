import { appendEntry as chainEntry, replay, type NewEntry } from '@/core/replay'
import { State, type LogEntry } from '@/core/schema'
import {
  decisionLog,
  deleteDecisionData,
  type CallTelemetry,
  type DecisionRow,
  type SettleDb,
} from './db'
import {
  commitImport,
  exportDecision,
  prepareImport,
  type ExportOptions,
  type PreparedImport,
} from './transfer'

export interface LoadedDecision {
  row: DecisionRow
  log: LogEntry[]
  state: State
}

/** Another write reached the decision first; reload and try again. */
export class ConflictError extends Error {
  override name = 'ConflictError'
}

const at = (entry: LogEntry): number => Date.parse(entry.at)

/**
 * Decision storage (docs/06). The log is authoritative and append-only; `decisions.state` caches
 * `replay(log)`. Entries are hashed and replayed before any write, so an entry the engine refuses
 * (`ReplayError`) is never stored, and each write is one transaction: entry plus cached state.
 */
export function createRepository(db: SettleDb) {
  async function readLog(decisionId: string): Promise<LogEntry[]> {
    return decisionLog(db, decisionId).toArray()
  }

  /** Appends one entry and caches the new state; returns that state. */
  async function appendEntry(decisionId: string, event: NewEntry): Promise<State> {
    const log = await readLog(decisionId)
    if (log.length === 0) throw new Error(`appendEntry: no decision ${decisionId}`)
    // Hashing is async Web Crypto, which would end an IndexedDB transaction, so the entry is
    // built first and the transaction checks the chain head hasn't moved meanwhile.
    const entry = await chainEntry(log, decisionId, event)
    const { state } = replay([...log, entry])

    await db.transaction('rw', db.decisions, db.log, async () => {
      const head = await decisionLog(db, decisionId).last()
      if (head?.hash !== entry.prev_hash) {
        throw new ConflictError(`Decision ${decisionId} changed; reload it.`)
      }
      await db.log.add(entry)
      await db.decisions.update(decisionId, {
        title: state.title,
        updated_at: at(entry),
        state,
      })
    })
    return state
  }

  return {
    /** Starts a decision from its first entries (the frame-turn decision, plus a frame edit). */
    async createDecision(decisionId: string, events: readonly NewEntry[]): Promise<State> {
      if (events[0]?.kind !== 'decision') throw new Error('createDecision: start with a decision')
      const log: LogEntry[] = []
      for (const event of events) log.push(await chainEntry(log, decisionId, event))
      const { state } = replay(log)

      await db.transaction('rw', db.decisions, db.log, async () => {
        if (await db.decisions.get(decisionId)) {
          throw new ConflictError(`Decision ${decisionId} already exists.`)
        }
        await db.decisions.add({
          id: decisionId,
          title: state.title,
          created_at: at(log[0]!),
          updated_at: at(log.at(-1)!),
          state,
          archived: false,
        })
        await db.log.bulkAdd(log)
      })
      return state
    },

    appendEntry,

    /** Stores diagnostics for model calls on a decision; they stay local and are never exported. */
    async addTelemetry(decisionId: string, rows: readonly CallTelemetry[]): Promise<void> {
      await db.telemetry.bulkAdd(rows.map((row) => ({ ...row, decision_id: decisionId })))
    },

    /**
     * Restores version `toV` as a new version (docs/06, Rewind); the next turn builds on it. The
     * engine refuses a later, missing or superseded version with `ReplayError`.
     */
    rewind(decisionId: string, toV: number, at: string): Promise<State> {
      return appendEntry(decisionId, { kind: 'rewind', at, to_v: toV })
    },

    /** Loads a decision; rebuilds the cached state when it is invalid or behind the log's head. */
    async loadDecision(decisionId: string): Promise<LoadedDecision | null> {
      const [row, log] = await db.transaction('r', db.decisions, db.log, () =>
        Promise.all([db.decisions.get(decisionId), readLog(decisionId)]),
      )
      if (!row || log.length === 0) return null
      const cached = State.safeParse(row.state)
      if (cached.success && cached.data.log_head === log.at(-1)!.hash) {
        return { row, log, state: cached.data }
      }

      const { state } = replay(log)
      const rebuilt = { ...row, title: state.title, state }
      await db.decisions.put(rebuilt)
      return { row: rebuilt, log, state }
    },

    /** All decisions, most recently updated first. */
    listDecisions(): Promise<DecisionRow[]> {
      return db.decisions.orderBy('updated_at').reverse().toArray()
    },

    /** Deletes a decision with its log, checklist ticks and telemetry. */
    async deleteDecision(decisionId: string): Promise<void> {
      await db.transaction('rw', [db.decisions, db.log, db.checks, db.telemetry], () =>
        deleteDecisionData(db, decisionId),
      )
    },

    /** Indexes of the ticked next-72h items of version `v`, in order. */
    async checkedItems(decisionId: string, v: number): Promise<number[]> {
      const rows = await db.checks.where('decision_id').equals(decisionId).toArray()
      return rows
        .filter((row) => row.v === v)
        .map((row) => row.i)
        .sort((a, b) => a - b)
    },

    /** Ticks or unticks one next-72h item; returns whether it is now ticked. */
    async toggleCheck(decisionId: string, v: number, i: number): Promise<boolean> {
      return db.transaction('rw', db.checks, async () => {
        const key: [string, number, number] = [decisionId, v, i]
        if (await db.checks.get(key)) {
          await db.checks.delete(key)
          return false
        }
        await db.checks.add({ decision_id: decisionId, v, i })
        return true
      })
    },

    /** "Clear local data": every decision with its log, ticks and telemetry. Settings stay. */
    async clearAll(): Promise<void> {
      await db.transaction('rw', [db.decisions, db.log, db.checks, db.telemetry], () =>
        Promise.all([
          db.decisions.clear(),
          db.log.clear(),
          db.checks.clear(),
          db.telemetry.clear(),
        ]),
      )
    },

    exportDecision: (decisionId: string, options: ExportOptions) =>
      exportDecision(db, decisionId, options),
    prepareImport: (file: Blob) => prepareImport(db, file),
    commitImport: (prepared: PreparedImport, options?: { replace?: boolean }) =>
      commitImport(db, prepared, options),
  }
}

export type Repository = ReturnType<typeof createRepository>
