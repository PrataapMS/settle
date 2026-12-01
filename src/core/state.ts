import { evaluate } from './expr'
import { round } from './numbers'
import { LADDER } from './schema'
import type {
  BoundStatus,
  Calibration,
  Ceiling,
  DecisionRecord,
  Frame,
  GateOp,
  GateState,
  GateStatus,
  InputState,
  InputSource,
  MatrixRowState,
  Prediction,
  State,
} from './schema'

// Computes a version's state from its frame, inputs and record (docs/04). This file owns every
// engine number: metrics, gate status, evidence, totals, ceiling, bound status, belief, system
// confidence, deltas and calibration. tools/reference_engine.py `compute` is the specification.

/** Fields that replay adds after computing (P1.7); `computeState` leaves them out. */
export const REPLAY_FIELDS = [
  'decision_id',
  'title',
  'frame',
  'pending_frame_proposal',
  'invariants',
  'log_head',
] as const

export type ComputedState = Omit<State, (typeof REPLAY_FIELDS)[number]>

const SOURCE_WEIGHT: Record<InputSource, number> = { user: 0.8, document: 1, assumed: 0 }

function compare(value: number, op: GateOp, threshold: number): boolean {
  switch (op) {
    case '<=':
      return value <= threshold
    case '>=':
      return value >= threshold
    case '<':
      return value < threshold
    case '>':
      return value > threshold
    case '==':
      return value === threshold
  }
}

/** An input is known when it has a non-null value, whatever its source (docs/04). */
function known(inputs: Readonly<Record<string, InputState>>, id: string): boolean {
  const s = inputs[id]
  return s !== undefined && s !== null && s.value !== null
}

export function calibration(predictions: readonly Prediction[]): Calibration {
  const held = predictions.filter((p) => p.status === 'held').length
  const missed = predictions.filter((p) => p.status === 'missed').length
  const resolved = held + missed
  return { resolved, held, missed, graded_by: resolved > 0 ? 'user' : 'none' }
}

export type ComputeArgs = {
  frame: Frame
  inputs: Readonly<Record<string, InputState>>
  record: DecisionRecord
  prev: ComputedState | null
  v: number
  /** The entry's time, as logged. */
  at: string
  predictions: readonly Prediction[]
  /** Gates added in this version (by an auto-applied proposal or frame_accept). */
  newGateIds: ReadonlySet<string>
  cause?: 'decision' | 'frame_accept' | 'frame_edit'
}

export function computeState({
  frame,
  inputs,
  record,
  prev,
  v,
  at,
  predictions,
  newGateIds,
  cause = 'decision',
}: ComputeArgs): ComputedState {
  const scope: Record<string, number | null> = {}
  for (const input of frame.inputs) {
    if (input.type !== 'number') continue
    const value = known(inputs, input.id) ? inputs[input.id]!.value : null
    scope[input.id] = typeof value === 'number' ? value : null
  }
  const metrics: Record<string, number | null> = {}
  for (const m of frame.metrics) {
    const value = round(evaluate(m.expr, scope), 4)
    metrics[m.id] = value
    scope[m.id] = value
  }

  const gates: GateState[] = frame.gates.map((g) => {
    const value = scope[g.subject] ?? null
    let status: GateStatus
    if (value === null) status = g.depends_on.some((d) => known(inputs, d)) ? 'partial' : 'unknown'
    else status = compare(value, g.op, g.threshold) ? 'pass' : 'fail'
    return {
      id: g.id,
      label: g.label,
      subject: g.subject,
      op: g.op,
      threshold: g.threshold,
      threshold_text: g.threshold_text,
      protective: g.protective,
      value,
      status,
      is_new: newGateIds.has(g.id),
    }
  })

  const required = frame.inputs.filter((i) => i.required)
  let weight = 0
  let count = 0
  for (const i of required) {
    const s = inputs[i.id]
    if (s && known(inputs, i.id) && s.source !== 'assumed') {
      count++
      weight += SOURCE_WEIGHT[s.source]
    }
  }
  const evidence = {
    known: count,
    required: required.length,
    strength: required.length ? round(weight / required.length, 2) : 0,
  }

  const optionIds = frame.options.map((o) => o.id)
  const sums: Record<string, number> = Object.fromEntries(optionIds.map((o) => [o, 0]))
  const byCriterion = new Map(record.matrix.map((r) => [r.criterion_id, r]))
  const matrix: MatrixRowState[] = frame.criteria.map((c) => {
    const row = byCriterion.get(c.id)
    if (!row) throw new Error(`computeState: no matrix row for criterion ${c.id}`)
    const scores = Object.fromEntries(
      row.scores.map((s) => [s.option_id, { score: s.score, assumed: s.assumed }]),
    )
    for (const o of optionIds) {
      const cell = scores[o]
      if (!cell) throw new Error(`computeState: criterion ${c.id} has no score for ${o}`)
      sums[o] = sums[o]! + c.weight * cell.score
    }
    return { criterion_id: c.id, label: c.label, weight: c.weight, scores, basis: row.basis }
  })
  const totals = Object.fromEntries(optionIds.map((o) => [o, round(sums[o]! / 5, 0)]))

  const risk = record.scores.risk
  const protective = gates.filter((g) => g.protective)
  let ceiling: Ceiling
  if (record.coherence.level === 'low') ceiling = 'observe'
  else if (
    protective.length > 0 &&
    protective.every((g) => g.status === 'pass') &&
    risk <= 50 &&
    record.reality.executable_under_constraints
  )
    ceiling = 'prepare'
  else if (count >= 3) ceiling = 'simulate'
  else ceiling = 'recommend'
  const ceilingIndex = LADDER.indexOf(ceiling)
  const action_bounds = record.action_bounds.map((b) => {
    const status: BoundStatus =
      b.level === 'request_warrant'
        ? 'needs_user'
        : LADDER.indexOf(b.level) <= ceilingIndex
          ? 'within'
          : 'above'
    return { level: b.level, action: b.action, status }
  })

  let belief: ComputedState['belief']
  if (prev === null) belief = { text: record.claim, since_v: v, history: [] }
  else if (prev.belief.text === record.claim) belief = structuredClone(prev.belief)
  else
    belief = {
      text: record.claim,
      since_v: v,
      history: [...prev.belief.history, { v: prev.belief.since_v, text: prev.belief.text }],
    }

  const state: ComputedState = {
    format: 'settle-state',
    version: 1,
    v,
    cause,
    base_v: null,
    superseded: prev ? [...prev.superseded] : [],
    frame_version: frame.frame_version,
    updated_at: at,
    status: record.status,
    verdict: record.verdict,
    summary: record.summary,
    direction: record.direction,
    belief,
    inputs: structuredClone(inputs),
    metrics,
    scores: { confidence: record.scores.confidence, risk },
    risk: structuredClone(record.risk),
    matrix,
    totals,
    gates,
    evidence,
    assumptions: [...record.falsifiability.assumptions],
    predictions: structuredClone(predictions) as Prediction[],
    calibration: calibration(predictions),
    ceiling,
    action_bounds,
    coherence: structuredClone(record.coherence),
    system_confidence: 'evolving',
    deltas: null,
  }
  return setDeltas(state, prev)
}

/**
 * System confidence and deltas against the previous version (docs/04). Used by every kind that
 * creates a version, rewind included. Returns the state with both fields set.
 */
export function setDeltas<S extends ComputedState>(state: S, prev: ComputedState | null): S {
  if (prev === null) return { ...state, system_confidence: 'evolving', deltas: null }
  const confidence = state.scores.confidence
  const prevScores = new Map(prev.matrix.map((r) => [r.criterion_id, r.scores]))
  const prevGates = new Map(prev.gates.map((g) => [g.id, g.status]))
  const options = Object.keys(state.totals)
  const passed = (gates: readonly GateState[]) => gates.filter((g) => g.status === 'pass').length
  return {
    ...state,
    system_confidence: Math.abs(confidence - prev.scores.confidence) < 15 ? 'stable' : 'evolving',
    deltas: {
      confidence: confidence - prev.scores.confidence,
      risk: state.scores.risk - prev.scores.risk,
      evidence_strength: round(state.evidence.strength - prev.evidence.strength, 2),
      totals: Object.fromEntries(options.map((o) => [o, state.totals[o]! - (prev.totals[o] ?? 0)])),
      gates_passed: passed(state.gates) - passed(prev.gates),
      ceiling_steps: LADDER.indexOf(state.ceiling) - LADDER.indexOf(prev.ceiling),
      criteria_changed: state.matrix
        .filter((r) =>
          options.some((o) => r.scores[o]?.score !== prevScores.get(r.criterion_id)?.[o]?.score),
        )
        .map((r) => r.criterion_id),
      gates_changed: state.gates.filter((g) => prevGates.get(g.id) !== g.status).map((g) => g.id),
    },
  }
}
