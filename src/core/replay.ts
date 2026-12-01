import { applyFrameEdit, applyProposal, splitProposal } from './frame'
import { entryHash } from './hash'
import { invariants } from './invariants'
import type {
  DecisionRecord,
  Frame,
  FrameProposal,
  InputState,
  InvariantResult,
  LogEntry,
  Prediction,
  State,
} from './schema'
import { calibration, computeState, setDeltas } from './state'
import type { ComputedState } from './state'

// The log is the source of truth; the state is `replay(log)` (docs/04, Log replay; docs/06).
// tools/reference_engine.py `run` is the specification.

/** An entry before the log assigns its seq, decision id and hashes. */
export type NewEntry = LogEntry extends infer E
  ? E extends LogEntry
    ? Omit<E, 'seq' | 'decision_id' | 'prev_hash' | 'hash'>
    : never
  : never

/** A log the engine refuses, with the seq of the entry it stopped at. */
export class ReplayError extends Error {
  override name = 'ReplayError'
  readonly seq: number
  constructor(seq: number, message: string) {
    super(`seq ${seq}: ${message}`)
    this.seq = seq
  }
}

const APPLIED_ROUTES = new Set([
  'new_decision',
  'adds_evidence',
  'changes_preference',
  'challenges_analysis',
])

/** Returns the entry to append: next seq, the decision id, the previous hash and its own hash. */
export async function appendEntry(
  log: readonly LogEntry[],
  decisionId: string,
  event: NewEntry,
): Promise<LogEntry> {
  const last = log.at(-1)
  const entry = {
    ...structuredClone(event),
    seq: log.length + 1,
    decision_id: decisionId,
    prev_hash: last ? last.hash : 'genesis',
  } as Omit<LogEntry, 'hash'>
  return { ...entry, hash: await entryHash(entry) } as LogEntry
}

/**
 * Checks seq order, the decision id, every `prev_hash` link and every hash. Returns the seq of the
 * first position that fails, or null when the chain is intact.
 */
export async function verifyChain(log: readonly LogEntry[]): Promise<number | null> {
  let prev = 'genesis'
  for (const [i, entry] of log.entries()) {
    const { hash, ...rest } = entry
    const ok =
      entry.seq === i + 1 &&
      entry.decision_id === log[0]!.decision_id &&
      entry.prev_hash === prev &&
      (await entryHash(rest)) === hash
    if (!ok) return i + 1
    prev = hash
  }
  return null
}

/** `at` plus `hours`, in UTC as `YYYY-MM-DDTHH:MM:SSZ` (docs/04, Predictions). */
export function checkAt(at: string, hours: number): string {
  const ms = Date.parse(at)
  if (Number.isNaN(ms)) throw new Error(`checkAt: bad time ${at}`)
  return new Date(ms + hours * 3_600_000).toISOString().replace(/\.\d{3}Z$/, 'Z')
}

type Snapshot = {
  frame: Frame
  inputs: Record<string, InputState>
  record: DecisionRecord
  state: State
}

export type Replayed = {
  /** Each version's state when it was created: `versions[v - 1]`. */
  versions: State[]
  /** The record each version was computed from (restored with it on a rewind). */
  records: DecisionRecord[]
  /** The entry that created each version. */
  entries: LogEntry[]
  /** The current state, after any later grade, dismiss or other entries. */
  state: State
}

/** Replays a decision log. Throws `ReplayError` for a log the engine would never have written. */
export function replay(log: readonly LogEntry[]): Replayed {
  if (log.length === 0) throw new Error('replay: empty log')
  const decisionId = log[0]!.decision_id
  const versions: State[] = []
  const records: DecisionRecord[] = []
  const entries: LogEntry[] = []
  const byV = new Map<number, Snapshot>()
  let frame: Frame | null = null
  let inputs: Record<string, InputState> = {}
  let state: State | null = null
  let predictions: Prediction[] = []
  let pending: FrameProposal | null = null
  let lastRecord: DecisionRecord | null = null
  let v = 0
  let maxFrameVersion = 0

  for (const [i, entry] of log.entries()) {
    const fail = (message: string): never => {
      throw new ReplayError(entry.seq, message)
    }
    if (entry.seq !== i + 1) fail(`expected seq ${i + 1}`)
    if (entry.decision_id !== decisionId) fail('entry belongs to another decision')
    if (entry.kind !== 'decision' && (state === null || frame === null || lastRecord === null))
      fail(`${entry.kind} before the first decision`)

    const newFrameVersion = (f: Frame): Frame => ({ ...f, frame_version: ++maxFrameVersion })
    const check = (candidate: Frame, record: DecisionRecord, held: FrameProposal | null) => {
      const results = invariants(candidate, record, held)
      const failed = results.filter((r) => !r.ok)
      if (failed.length)
        fail(`rejected by invariants: ${failed.map((r) => `${r.id}: ${r.detail}`).join('; ')}`)
      return results
    }
    const finish = (computed: ComputedState, current: Frame, results: InvariantResult[]): State => {
      const next: State = {
        ...computed,
        decision_id: decisionId,
        title: current.title,
        frame: structuredClone(current),
        pending_frame_proposal: structuredClone(pending),
        invariants: results,
        log_head: entry.hash,
      }
      byV.set(next.v, structuredClone({ frame: current, inputs, record: lastRecord!, state: next }))
      versions.push(structuredClone(next))
      records.push(lastRecord!)
      entries.push(entry)
      return next
    }

    switch (entry.kind) {
      case 'decision': {
        if (!APPLIED_ROUTES.has(entry.route.route)) fail('decision entries need an applied route')
        const record = entry.output.record
        if (frame === null) {
          if (!('frame' in entry.output)) fail('the first decision entry must carry a frame')
          const draft = (entry.output as { frame: Omit<Frame, 'frame_version'> }).frame
          frame = newFrameVersion({ ...structuredClone(draft), frame_version: 0 })
          inputs = Object.fromEntries(frame.inputs.map((x) => [x.id, null]))
        }
        let candidate: Frame = frame
        let held: FrameProposal | null = pending
        let newGateIds = new Set<string>()
        let added: string[] = []
        if (record.frame_proposal) {
          const parts = splitProposal(record.frame_proposal)
          if (parts.held) held = parts.held
          if (parts.auto) {
            candidate = applyProposal(frame, parts.auto)
            newGateIds = new Set(parts.auto.add_gates.map((g) => g.id))
            added = parts.auto.add_inputs.map((x) => x.id)
          }
        }
        const results = check(candidate, record, held)
        if (candidate !== frame) {
          frame = newFrameVersion(candidate)
          for (const id of added) if (!(id in inputs)) inputs[id] = null
        }
        // A new held part replaces the old one; with no new held part the old one stays.
        pending = held
        v++
        inputs = { ...inputs }
        for (const x of record.inputs) {
          const old = inputs[x.id]
          const since = old && old.value === x.value ? old.since_v : v
          inputs[x.id] = { value: x.value, source: x.source, note: x.note, since_v: since }
        }
        predictions = [
          ...predictions,
          {
            id: `p${v}`,
            made_in: v,
            text: record.prediction.text,
            check_at: checkAt(entry.at, record.prediction.check_after_hours),
            status: 'open',
          },
        ]
        lastRecord = record
        state = finish(
          computeState({
            frame,
            inputs,
            record,
            prev: state,
            v,
            at: entry.at,
            predictions,
            newGateIds,
          }),
          frame,
          results,
        )
        break
      }

      case 'frame_accept':
      case 'frame_edit': {
        let candidate: Frame
        let newGateIds = new Set<string>()
        if (entry.kind === 'frame_accept') {
          if (!pending) fail('frame_accept without a pending proposal')
          candidate = applyProposal(frame!, pending!)
          newGateIds = new Set(pending!.add_gates.map((g) => g.id))
        } else {
          if (pending) fail('frame_edit while a proposal is pending: accept or dismiss it first')
          try {
            candidate = applyFrameEdit(frame!, entry.changes)
          } catch (e) {
            return fail((e as Error).message)
          }
        }
        const results = check(candidate, lastRecord!, null)
        frame = newFrameVersion(candidate)
        if (entry.kind === 'frame_accept') pending = null
        v++
        state = finish(
          computeState({
            frame,
            inputs,
            record: lastRecord!,
            prev: state,
            v,
            at: entry.at,
            predictions,
            newGateIds,
            cause: entry.kind,
          }),
          frame,
          results,
        )
        break
      }

      case 'frame_dismiss':
        if (!pending) fail('frame_dismiss without a pending proposal')
        pending = null
        state = { ...state!, pending_frame_proposal: null, log_head: entry.hash }
        break

      case 'rewind': {
        const toV = entry.to_v
        const snapshot = byV.get(toV)
        if (!snapshot || toV >= v) fail('rewind target must be an earlier version')
        if (state!.superseded.includes(toV)) fail('cannot rewind to a superseded version')
        const old = structuredClone(snapshot!)
        frame = old.frame
        inputs = old.inputs
        lastRecord = old.record
        pending = old.state.pending_frame_proposal
        const prev = state!
        v++
        const superseded = new Set(prev.superseded)
        for (let n = toV + 1; n < v; n++) superseded.add(n)
        const restored: State = setDeltas(
          {
            ...old.state,
            v,
            cause: 'rewind',
            base_v: toV,
            updated_at: entry.at,
            superseded: [...superseded].sort((a, b) => a - b),
            predictions: structuredClone(predictions),
            calibration: calibration(predictions),
            log_head: entry.hash,
            gates: old.state.gates.map((g) => ({ ...g, is_new: false })),
          },
          prev,
        )
        byV.set(v, structuredClone({ frame, inputs, record: lastRecord, state: restored }))
        versions.push(structuredClone(restored))
        records.push(lastRecord)
        entries.push(entry)
        state = restored
        break
      }

      case 'grade':
        if (!predictions.some((p) => p.id === entry.prediction_id)) fail('unknown prediction')
        predictions = predictions.map((p) =>
          p.id === entry.prediction_id ? { ...p, status: entry.status } : p,
        )
        state = {
          ...state!,
          predictions: structuredClone(predictions),
          calibration: calibration(predictions),
          log_head: entry.hash,
        }
        break

      case 'meta':
      case 'clarify':
      case 'failed':
        if (entry.kind === 'meta' && entry.route.route !== 'meta')
          fail('meta entries carry the meta route')
        if (
          entry.kind === 'clarify' &&
          APPLIED_ROUTES.has(entry.route.route) &&
          entry.user_choice !== 'comment'
        )
          fail("clarify entries carry an applied route only when the user chose 'just a comment'")
        state = { ...state!, log_head: entry.hash }
        break
    }
  }
  return { versions, records, entries, state: state! }
}
