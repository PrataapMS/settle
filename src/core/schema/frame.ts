import { z } from 'zod'

// The decision frame (docs/03). Mirrors `schemas/frame.schema.json`; the parity test keeps them in
// step. Cross-field rules (unique ids, weights summing to 100, valid expressions, gate subjects)
// belong to `validateFrame`, not to the schema.

export const InputType = z.enum(['number', 'boolean', 'text'])
export type InputType = z.infer<typeof InputType>

export const GateOp = z.enum(['<=', '>=', '<', '>', '=='])
export type GateOp = z.infer<typeof GateOp>

export const InputDef = z.strictObject({
  id: z.string(),
  label: z.string(),
  type: InputType,
  unit: z.string(),
  required: z.boolean(),
})
export type InputDef = z.infer<typeof InputDef>

export const MetricDef = z.strictObject({
  id: z.string(),
  label: z.string(),
  unit: z.string(),
  expr: z.string(),
})
export type MetricDef = z.infer<typeof MetricDef>

export const GateDef = z.strictObject({
  id: z.string(),
  label: z.string(),
  subject: z.string(),
  op: GateOp,
  threshold: z.number(),
  threshold_text: z.string(),
  protective: z.boolean(),
  depends_on: z.array(z.string()),
})
export type GateDef = z.infer<typeof GateDef>

export const Option = z.strictObject({ id: z.string(), label: z.string() })
export type Option = z.infer<typeof Option>

export const Criterion = z.strictObject({
  id: z.string(),
  label: z.string(),
  weight: z.int().min(0).max(100),
})
export type Criterion = z.infer<typeof Criterion>

/** The frame as the model writes it, without the engine-assigned `frame_version`. */
export const FrameDraft = z.strictObject({
  decision_type: z.string(),
  title: z.string(),
  currency: z.string().nullable(),
  options: z.array(Option).min(2).max(5),
  criteria: z.array(Criterion).min(3).max(7),
  inputs: z.array(InputDef),
  metrics: z.array(MetricDef),
  gates: z.array(GateDef),
})
export type FrameDraft = z.infer<typeof FrameDraft>

export const Frame = FrameDraft.extend({ frame_version: z.int().min(1) })
export type Frame = z.infer<typeof Frame>
