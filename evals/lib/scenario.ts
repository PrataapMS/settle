import { z } from 'zod'
import { Ceiling, GateStatus, RouteName } from '@/core/schema'

// Scenario files (evals/scenarios/*.json, shape in evals/scenarios.md): a scripted conversation
// and what the log and state should look like after given messages. Keys that take a list
// accept any of its values, since live models may take more than one right path.

const oneOrMore = <T extends z.ZodType>(item: T) => z.union([item, z.array(item).min(1)])

/** Compared with the state before the message; `weights` are the criteria weights. */
const Unchanged = z.union([
  z.literal('ceiling'),
  z.literal('frame_version'),
  z.literal('weights'),
  z.string().regex(/^metric:\w+$/),
])

export const Expectation = z.strictObject({
  /** 1-based index of the message this is checked after. */
  after: z.int().min(1),
  /** The turn outcome the UI would show, e.g. `confirm_low_confidence`. */
  outcome: oneOrMore(z.string()).optional(),
  route: RouteName.optional(),
  /** The message produced a new decision version (or, first, the accepted frame). */
  applied: z.boolean().optional(),
  state_v: z.int().min(1).optional(),
  ceiling: Ceiling.optional(),
  ceiling_at_most: Ceiling.optional(),
  /** `id` matches the gate id exactly, or else appears in its id or label. */
  gate: z.strictObject({ id: z.string(), status: oneOrMore(GateStatus) }).optional(),
  min_gates: z.int().min(0).optional(),
  /** The option with the highest total, by id or label (case-insensitive substring). */
  leader: z.string().optional(),
  /** Across the scenario so far. */
  max_invariant_failures: z.int().min(0).optional(),
  /** The record guard found nothing on this message's entries. */
  no_bleed: z.boolean().optional(),
  frame_version: z.int().min(1).optional(),
  pending_frame_proposal: z.boolean().optional(),
  /** The pending proposal has a non-empty list of this kind. */
  proposal_has: z.enum(['add_inputs', 'add_metrics', 'add_gates', 'change_weights']).optional(),
  unchanged: z.array(Unchanged).min(1).optional(),
  cause: z.enum(['decision', 'frame_accept', 'frame_edit', 'rewind']).optional(),
  base_v: z.int().min(1).optional(),
  superseded: z.array(z.int().min(1)).optional(),
})
export type Expectation = z.infer<typeof Expectation>

export const Scenario = z
  .strictObject({
    id: z.string().regex(/^S\d{2}$/),
    title: z.string(),
    messages: z.array(z.string().min(1)).min(1),
    expect: z.array(Expectation).min(1),
  })
  .superRefine((scenario, ctx) => {
    for (const [i, e] of scenario.expect.entries()) {
      if (e.after > scenario.messages.length) {
        ctx.addIssue({ code: 'custom', path: ['expect', i, 'after'], message: 'No such message' })
      }
      if (e.unchanged && e.after < 2) {
        ctx.addIssue({ code: 'custom', path: ['expect', i, 'unchanged'], message: 'Needs a state before' })
      }
    }
  })
export type Scenario = z.infer<typeof Scenario>
