import { z } from 'zod'
import { Frame, GateOp } from './frame'
import { PredictionStatus } from './log'
import {
  Coherence,
  FrameProposal,
  InputSource,
  InputValue,
  LadderLevel,
  RecordStatus,
  Risk,
  Scores,
} from './record'

// The derived state (docs/04, docs/06): what `replay(log)` produces for each version. Every
// computed field here is engine-owned; see `fixtures/*/expected/state-v*.json` for examples.

/** The ceiling never reaches `request_warrant`; that rung always needs the user. */
export const Ceiling = z.enum(['observe', 'recommend', 'simulate', 'prepare'])
export type Ceiling = z.infer<typeof Ceiling>

export const GateStatus = z.enum(['unknown', 'partial', 'pass', 'fail'])
export type GateStatus = z.infer<typeof GateStatus>

export const InvariantId = z.enum([
  'weights_sum_100',
  'scores_in_range',
  'matrix_complete',
  'inputs_in_frame',
  'input_types_match',
  'option_refs_valid',
  'scores_0_100',
  'no_truncated_text',
  'frame_valid',
  'proposal_valid',
])
export type InvariantId = z.infer<typeof InvariantId>

export const InvariantResult = z.strictObject({
  id: InvariantId,
  ok: z.boolean(),
  detail: z.string(),
})
export type InvariantResult = z.infer<typeof InvariantResult>

/** An input's current value; null until the input is first reported. */
export const InputState = z
  .strictObject({
    value: InputValue,
    source: InputSource,
    note: z.string(),
    since_v: z.int().min(1),
  })
  .nullable()
export type InputState = z.infer<typeof InputState>

export const GateState = z.strictObject({
  id: z.string(),
  label: z.string(),
  subject: z.string(),
  op: GateOp,
  threshold: z.number(),
  threshold_text: z.string(),
  protective: z.boolean(),
  value: z.number().nullable(),
  status: GateStatus,
  is_new: z.boolean(),
})
export type GateState = z.infer<typeof GateState>

export const MatrixRowState = z.strictObject({
  criterion_id: z.string(),
  label: z.string(),
  weight: z.int(),
  /** Keyed by option id. */
  scores: z.record(z.string(), z.strictObject({ score: z.int(), assumed: z.boolean() })),
  basis: z.string(),
})
export type MatrixRowState = z.infer<typeof MatrixRowState>

export const Prediction = z.strictObject({
  id: z.string(),
  made_in: z.int().min(1),
  text: z.string(),
  /** UTC ISO 8601. */
  check_at: z.string(),
  status: PredictionStatus,
})
export type Prediction = z.infer<typeof Prediction>

export const Calibration = z.strictObject({
  resolved: z.int(),
  held: z.int(),
  missed: z.int(),
  graded_by: z.enum(['user', 'none']),
})
export type Calibration = z.infer<typeof Calibration>

export const BoundStatus = z.enum(['within', 'above', 'needs_user'])
export type BoundStatus = z.infer<typeof BoundStatus>

export const Deltas = z.strictObject({
  confidence: z.int(),
  risk: z.int(),
  evidence_strength: z.number(),
  /** Keyed by option id. */
  totals: z.record(z.string(), z.number()),
  gates_passed: z.int(),
  ceiling_steps: z.int(),
  criteria_changed: z.array(z.string()),
  gates_changed: z.array(z.string()),
})
export type Deltas = z.infer<typeof Deltas>

export const State = z.strictObject({
  format: z.literal('settle-state'),
  version: z.literal(1),
  decision_id: z.string(),
  title: z.string(),
  v: z.int().min(1),
  cause: z.enum(['decision', 'frame_accept', 'frame_edit', 'rewind']),
  /** The restored version for a rewind; null otherwise. */
  base_v: z.int().min(1).nullable(),
  superseded: z.array(z.int().min(1)),
  frame_version: z.int().min(1),
  frame: Frame,
  pending_frame_proposal: FrameProposal.nullable(),
  updated_at: z.string(),
  status: RecordStatus,
  verdict: z.string(),
  summary: z.string(),
  direction: z.string(),
  belief: z.strictObject({
    text: z.string(),
    since_v: z.int().min(1),
    history: z.array(z.strictObject({ v: z.int().min(1), text: z.string() })),
  }),
  /** Keyed by input id. */
  inputs: z.record(z.string(), InputState),
  /** Keyed by metric id; null when an input is missing or a division by zero occurs. */
  metrics: z.record(z.string(), z.number().nullable()),
  scores: Scores,
  risk: Risk,
  matrix: z.array(MatrixRowState),
  /** Keyed by option id. */
  totals: z.record(z.string(), z.number()),
  gates: z.array(GateState),
  evidence: z.strictObject({ known: z.int(), required: z.int(), strength: z.number() }),
  assumptions: z.array(z.string()),
  predictions: z.array(Prediction),
  calibration: Calibration,
  ceiling: Ceiling,
  action_bounds: z.array(
    z.strictObject({ level: LadderLevel, action: z.string(), status: BoundStatus }),
  ),
  system_confidence: z.enum(['stable', 'evolving']),
  coherence: Coherence,
  /** Null on v1. */
  deltas: Deltas.nullable(),
  invariants: z.array(InvariantResult),
  /** Hash of the last log entry this state reflects. */
  log_head: z.string(),
})
export type State = z.infer<typeof State>
