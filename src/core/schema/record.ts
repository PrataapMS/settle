import { z } from 'zod'
import { Criterion, GateDef, InputDef, MetricDef } from './frame'

// One decision record, as the model writes it each turn (docs/05). Mirrors
// `schemas/record.schema.json`. Ranges the JSON schema can't carry under the strict
// structured-output subset are enforced here; cross-references (ids in the frame, option ids in
// break conditions, terminal punctuation) are invariants.

/** The action ladder, lowest to highest (docs/04, Action ceiling). */
export const LADDER = ['observe', 'recommend', 'simulate', 'prepare', 'request_warrant'] as const
export const LadderLevel = z.enum(LADDER)
export type LadderLevel = z.infer<typeof LadderLevel>

export const InputSource = z.enum(['user', 'document', 'assumed'])
export type InputSource = z.infer<typeof InputSource>

/** An input value; its type is checked against the frame by the `input_types_match` invariant. */
export const InputValue = z.union([z.number(), z.boolean(), z.string(), z.null()])
export type InputValue = z.infer<typeof InputValue>

export const RecordInput = z.strictObject({
  id: z.string(),
  value: InputValue,
  source: InputSource,
  note: z.string(),
})
export type RecordInput = z.infer<typeof RecordInput>

export const MatrixScore = z.strictObject({
  option_id: z.string(),
  score: z.int().min(1).max(5),
  assumed: z.boolean(),
})
export type MatrixScore = z.infer<typeof MatrixScore>

export const MatrixRow = z.strictObject({
  criterion_id: z.string(),
  scores: z.array(MatrixScore),
  basis: z.string(),
})
export type MatrixRow = z.infer<typeof MatrixRow>

export const BreakEffect = z.enum([
  'reduces_confidence',
  'increases_confidence',
  'favours_option',
  'flips_decision',
])
export type BreakEffect = z.infer<typeof BreakEffect>

export const WeightChange = z.strictObject({
  criterion_id: z.string(),
  weight: Criterion.shape.weight,
})
export type WeightChange = z.infer<typeof WeightChange>

export const FrameProposal = z.strictObject({
  reason: z.string(),
  add_inputs: z.array(InputDef),
  add_metrics: z.array(MetricDef),
  add_gates: z.array(GateDef),
  change_weights: z.array(WeightChange),
})
export type FrameProposal = z.infer<typeof FrameProposal>

export const RecordStatus = z.enum(['partial', 'evolving', 'ready'])
export type RecordStatus = z.infer<typeof RecordStatus>

export const StakesRegister = z.enum([
  'conversational',
  'personal-low',
  'personal-financial-high',
  'work-high',
  'health-safety-high',
])
export type StakesRegister = z.infer<typeof StakesRegister>

export const Scores = z.strictObject({
  confidence: z.int().min(0).max(100),
  risk: z.int().min(0).max(100),
})
export type Scores = z.infer<typeof Scores>

export const Risk = z.strictObject({
  irreversibility_window: z.enum(['reversible', 'recoverable_with_cost', 'costly', 'irreversible']),
  failure_mode: z.string(),
})
export type Risk = z.infer<typeof Risk>

export const Coherence = z.strictObject({
  level: z.enum(['high', 'medium', 'low']),
  reason: z.string(),
})
export type Coherence = z.infer<typeof Coherence>

export const DecisionRecord = z.strictObject({
  status: RecordStatus,
  stakes_register: StakesRegister,
  verdict: z.string(),
  summary: z.string(),
  reply: z.string(),
  claim: z.string(),
  direction: z.string(),
  scores: Scores,
  risk: Risk,
  evidence: z.strictObject({ observed: z.string(), inferred: z.string() }),
  inputs: z.array(RecordInput),
  matrix: z.array(MatrixRow),
  sensitivity: z.string(),
  needs_answers: z.array(z.string()).min(1).max(4),
  key_variables: z.array(z.string()),
  blocking_unknowns: z.array(z.string()),
  adversarial: z.strictObject({ risk: z.string(), exploit_surface: z.string() }),
  falsifiability: z.strictObject({
    assumptions: z.array(z.string()),
    break_conditions: z.array(
      z.strictObject({
        event: z.string(),
        effect: BreakEffect,
        option_id: z.string().nullable(),
      }),
    ),
    what_would_change_this: z.string(),
  }),
  reality: z.strictObject({
    resists: z.string(),
    resources: z.string(),
    dependencies: z.string(),
    executable_under_constraints: z.boolean(),
  }),
  action_bounds: z.array(z.strictObject({ level: LadderLevel, action: z.string() })),
  next_72h: z.array(z.string()).min(2).max(5),
  flourishing: z.strictObject({
    direction: z.string(),
    leverage: z.string(),
    stability: z.string(),
    agency_rebalance: z.string(),
    trajectory_shift: z.string(),
  }),
  forward_disclosure: z.strictObject({
    note: z.string(),
    gap_category: z.enum(['evidence', 'structure', 'preference', 'constraint']),
  }),
  prediction: z.strictObject({
    text: z.string(),
    check_after_hours: z.int().min(24).max(720),
  }),
  coherence: Coherence,
  frame_proposal: FrameProposal.nullable(),
  suggested_followups: z.array(z.string()).min(1).max(3),
})
export type DecisionRecord = z.infer<typeof DecisionRecord>
