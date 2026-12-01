import { z } from 'zod'
import { Ceiling, GateStatus, RouteName } from '@/core/schema'

// Scenario files (evals/scenarios/*.json, shape in evals/scenarios.md): a scripted conversation
// and what the log and state should look like after given messages.

export const Expectation = z.strictObject({
  /** 1-based index of the message this is checked after. */
  after: z.int().min(1),
  /** The turn outcome the UI would show, e.g. `confirm_low_confidence`. */
  outcome: z.string().optional(),
  route: RouteName.optional(),
  /** The message produced a new decision version (or, first, the accepted frame). */
  applied: z.boolean().optional(),
  state_v: z.int().min(1).optional(),
  ceiling: Ceiling.optional(),
  /** `id` matches the gate id exactly, or else appears in its id or label. */
  gate: z.strictObject({ id: z.string(), status: GateStatus }).optional(),
  /** The option with the highest total, by id or label (case-insensitive substring). */
  leader: z.string().optional(),
  /** Across the scenario so far. */
  max_invariant_failures: z.int().min(0).optional(),
  /** The record guard found nothing on this message's entries. */
  no_bleed: z.boolean().optional(),
  frame_version: z.int().min(1).optional(),
  pending_frame_proposal: z.boolean().optional(),
})
export type Expectation = z.infer<typeof Expectation>

export const Scenario = z.strictObject({
  id: z.string().regex(/^S\d{2}$/),
  title: z.string(),
  messages: z.array(z.string().min(1)).min(1),
  expect: z.array(Expectation),
})
export type Scenario = z.infer<typeof Scenario>
