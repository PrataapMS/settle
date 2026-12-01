import { replay } from './replay'
import type { DecisionRecord, LogEntry, State } from './schema'

/**
 * What the panel and the formatters show for one version (docs/06, State): computed fields from
 * the state and prose from the record of the version's decision entry.
 */
export type VersionView = {
  v: number
  state: State
  record: DecisionRecord
  /** The entry that created this version (a decision, frame change or rewind). */
  entry: LogEntry
  /** The version before, for "what changed"; null on v1. */
  previous: State | null
  /** Indexes of the next-72h items the user has ticked for this version. */
  checked: readonly number[]
}

/** Every version's view, from one replay. */
export function versionViews(log: readonly LogEntry[]): VersionView[] {
  const { versions, records, entries } = replay(log)
  return versions.map((state, i) => ({
    v: i + 1,
    state,
    record: records[i]!,
    entry: entries[i]!,
    previous: versions[i - 1] ?? null,
    checked: [],
  }))
}

export function selectVersionView(
  log: readonly LogEntry[],
  v: number,
  checked: readonly number[] = [],
): VersionView {
  const view = versionViews(log)[v - 1]
  if (!view) throw new RangeError(`selectVersionView: no version ${v}`)
  return { ...view, checked }
}
