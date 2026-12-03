import { z } from 'zod'
import { DecisionTurnOutput, FrameTurnOutput, LoggedRoute } from './output'

// Log entries (docs/06, Log entry). The log is append-only and hash-chained; `hash` is the
// sha256 of the canonical entry without `hash`.

const base = {
  seq: z.int().min(1),
  decision_id: z.string(),
  /** ISO 8601 with offset, the user's local time. */
  at: z.string(),
  /** 'genesis' for seq 1. */
  prev_hash: z.string(),
  hash: z.string(),
}

export const GuardFinding = z.strictObject({
  path: z.string(),
  text: z.string(),
  probability: z.number().min(0).max(1),
})
export type GuardFinding = z.infer<typeof GuardFinding>

/** A user's edit of the frame (docs/03, Lifecycle). Every list is optional. */
export const FrameEditChanges = z
  .strictObject({
    weights: z.array(z.strictObject({ criterion_id: z.string(), weight: z.int().min(0).max(100) })),
    thresholds: z.array(z.strictObject({ gate_id: z.string(), threshold: z.number() })),
    protective: z.array(z.strictObject({ gate_id: z.string(), protective: z.boolean() })),
    required: z.array(z.strictObject({ input_id: z.string(), required: z.boolean() })),
    units: z.array(z.strictObject({ input_id: z.string(), unit: z.string() })),
    labels: z.array(
      z.strictObject({
        kind: z.enum(['option', 'criterion', 'input', 'metric', 'gate']),
        id: z.string(),
        label: z.string(),
      }),
    ),
  })
  .partial()
export type FrameEditChanges = z.infer<typeof FrameEditChanges>

export const DecisionEntry = z.strictObject({
  ...base,
  kind: z.literal('decision'),
  user_text: z.string(),
  route: LoggedRoute,
  /** Seq of the clarify entry the user overrode with "apply it anyway". */
  override_of: z.int().min(1).optional(),
  model: z.string(),
  /** Every prompt assembled, joined with '+', e.g. 'shared-rules@1+decision-turn@1'. */
  prompt_version: z.string(),
  output: z.union([FrameTurnOutput, DecisionTurnOutput]),
  guard_findings: z.array(GuardFinding).optional(),
})
export type DecisionEntry = z.infer<typeof DecisionEntry>

export const MetaEntry = z.strictObject({
  ...base,
  kind: z.literal('meta'),
  user_text: z.string(),
  route: LoggedRoute,
})
export type MetaEntry = z.infer<typeof MetaEntry>

export const ClarifyEntry = z.strictObject({
  ...base,
  kind: z.literal('clarify'),
  user_text: z.string(),
  route: LoggedRoute,
  /** The user answered "No, just a comment" to the low-confidence prompt. */
  user_choice: z.literal('comment').optional(),
})
export type ClarifyEntry = z.infer<typeof ClarifyEntry>

export const FailedEntry = z.strictObject({
  ...base,
  kind: z.literal('failed'),
  user_text: z.string(),
  route: LoggedRoute,
  reason: z.string(),
})
export type FailedEntry = z.infer<typeof FailedEntry>

export const PredictionStatus = z.enum(['open', 'held', 'missed'])
export type PredictionStatus = z.infer<typeof PredictionStatus>

export const GradeEntry = z.strictObject({
  ...base,
  kind: z.literal('grade'),
  prediction_id: z.string(),
  status: PredictionStatus,
})
export type GradeEntry = z.infer<typeof GradeEntry>

export const FrameAcceptEntry = z.strictObject({ ...base, kind: z.literal('frame_accept') })
export type FrameAcceptEntry = z.infer<typeof FrameAcceptEntry>

export const FrameDismissEntry = z.strictObject({ ...base, kind: z.literal('frame_dismiss') })
export type FrameDismissEntry = z.infer<typeof FrameDismissEntry>

export const FrameEditEntry = z.strictObject({
  ...base,
  kind: z.literal('frame_edit'),
  changes: FrameEditChanges,
})
export type FrameEditEntry = z.infer<typeof FrameEditEntry>

export const RewindEntry = z.strictObject({
  ...base,
  kind: z.literal('rewind'),
  to_v: z.int().min(1),
})
export type RewindEntry = z.infer<typeof RewindEntry>

export const LogEntry = z.discriminatedUnion('kind', [
  DecisionEntry,
  MetaEntry,
  ClarifyEntry,
  FailedEntry,
  GradeEntry,
  FrameAcceptEntry,
  FrameDismissEntry,
  FrameEditEntry,
  RewindEntry,
])
export type LogEntry = z.infer<typeof LogEntry>
export type EntryKind = LogEntry['kind']
