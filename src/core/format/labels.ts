import type {
  BoundStatus,
  GateStatus,
  LadderLevel,
  LogEntry,
  RecordStatus,
  State,
} from '@/core/schema'
import type { VersionView } from '@/core/view'

// Words shared by every copy format. Statuses always appear as words, never only as colour.

export const STATUS_LABEL: Record<RecordStatus, string> = {
  partial: 'Partial',
  evolving: 'Evolving',
  ready: 'Ready to decide',
}

export const GATE_LABEL: Record<GateStatus, string> = {
  pass: 'Pass',
  fail: 'Fail',
  partial: 'Partial',
  unknown: 'Unknown',
}

export const RUNG_LABEL: Record<LadderLevel, string> = {
  observe: 'Observe',
  recommend: 'Recommend',
  simulate: 'Simulate',
  prepare: 'Prepare',
  request_warrant: 'Request go-ahead',
}

export const BOUND_LABEL: Record<BoundStatus, string> = {
  within: 'allowed',
  above: 'above the ceiling',
  needs_user: 'you decide',
}

/** snake_case enum values as plain words: "recoverable_with_cost" → "recoverable with cost". */
export const words = (value: string): string => value.replace(/_/g, ' ')

const NUMBER = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 })

/** A value with its unit, e.g. "7 years", "20%", "76,368.4445 INR/month"; "Unknown" for null. */
export function formatValue(value: number | boolean | string | null, unit = ''): string {
  if (value === null) return 'Unknown'
  if (typeof value === 'boolean') return value ? 'Yes' : 'No'
  const text = typeof value === 'number' ? NUMBER.format(value) : value
  if (!unit) return text
  return unit.startsWith('%') ? `${text}${unit}` : `${text} ${unit}`
}

const PERCENT = new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 })

/** A computed value, such as a gate's subject: percents keep one decimal at most, e.g. "21.2%". */
export function formatComputed(value: number | boolean | string | null, unit = ''): string {
  if (typeof value === 'number' && unit.startsWith('%')) return `${PERCENT.format(value)}${unit}`
  return formatValue(value, unit)
}

/** The unit of an input or metric id in the version's frame. */
export function unitOf(state: State, id: string): string {
  const def = [...state.frame.inputs, ...state.frame.metrics].find((x) => x.id === id)
  return def?.unit ?? ''
}

export function optionLabel(state: State, id: string | null): string {
  if (id === null) return ''
  return state.frame.options.find((o) => o.id === id)?.label ?? id
}

/** "3 of 4 passing · 1 partial" over all gates. */
function gateSummary(state: State): string {
  const pass = state.gates.filter((g) => g.status === 'pass').length
  const partial = state.gates.filter((g) => g.status === 'partial').length
  return `${pass} of ${state.gates.length} passing${partial ? ` · ${partial} partial` : ''}`
}

/** One line of headline numbers for a version. */
export function headline({ state }: VersionView): string {
  const e = state.evidence
  return [
    STATUS_LABEL[state.status],
    `Confidence ${state.scores.confidence}%`,
    `Risk ${state.scores.risk}% (${words(state.risk.irreversibility_window)})`,
    `Evidence ${Math.round(e.strength * 100)}% (${e.known} of ${e.required} required inputs)`,
    `Gates ${gateSummary(state)}`,
    `Ceiling ${RUNG_LABEL[state.ceiling]}`,
  ].join(' · ')
}

/** What created a version, for versions that didn't come from a message. */
export function causeLine(entry: LogEntry, state: State): string | null {
  switch (entry.kind) {
    case 'frame_edit':
      return 'You edited the frame.'
    case 'frame_accept':
      return 'You accepted the proposed frame change.'
    case 'rewind':
      return `You restored v${state.base_v ?? '?'}.`
    default:
      return null
  }
}
