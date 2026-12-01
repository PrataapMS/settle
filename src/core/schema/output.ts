import { z } from 'zod'
import { FrameDraft } from './frame'
import { DecisionRecord } from './record'

// What the reasoning model returns (docs/05, Schemas). Mirror `schemas/frame-turn-output.schema.json`,
// `schemas/decision-turn-output.schema.json` and `schemas/route.schema.json`.

export const FrameTurnOutput = z.strictObject({ frame: FrameDraft, record: DecisionRecord })
export type FrameTurnOutput = z.infer<typeof FrameTurnOutput>

export const DecisionTurnOutput = z.strictObject({ record: DecisionRecord })
export type DecisionTurnOutput = z.infer<typeof DecisionTurnOutput>

export const ROUTES = [
  'new_decision',
  'adds_evidence',
  'changes_preference',
  'challenges_analysis',
  'meta',
  'too_vague',
  'off_topic',
] as const
export const RouteName = z.enum(ROUTES)
/** Routes that may produce a decision turn (rule 6); every other route leaves state unchanged. */
export const APPLIED_ROUTES: ReadonlySet<string> = new Set([
  'new_decision',
  'adds_evidence',
  'changes_preference',
  'challenges_analysis',
])
export type RouteName = z.infer<typeof RouteName>

const Confidence = z.number().min(0).max(1)

/** The fallback router's output. */
export const RouteOutput = z.strictObject({
  route: RouteName,
  confidence: Confidence,
  reason: z.string(),
})
export type RouteOutput = z.infer<typeof RouteOutput>

/** A route as logged: the router's `reason` is dropped and its source recorded (docs/06). */
export const LoggedRoute = z.strictObject({
  route: RouteName,
  confidence: Confidence,
  source: z.enum(['jev', 'model', 'rule', 'user']),
})
export type LoggedRoute = z.infer<typeof LoggedRoute>
