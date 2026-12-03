import type { z } from 'zod'
import { turnProblems } from '@/core/check'
import {
  APPLIED_ROUTES,
  DecisionTurnOutput,
  DecisionTurnRequest,
  FrameTurnOutput,
  FrameTurnRequest,
} from '@/core/schema'
import decisionTurnSchema from '../../schemas/decision-turn-output.schema.json'
import frameTurnSchema from '../../schemas/frame-turn-output.schema.json'
import type { AppConfig } from '../config'
import { withGuards } from '../guards'
import { ApiError, jsonResponse } from '../http'
import { mockScript } from '../llm/mock'
import { decisionTurnMessages, frameTurnMessages } from '../llm/prompts'
import { reason } from '../llm/reasoner'

// docs/10, Input limits: frame and state together.
const MAX_FRAME_AND_STATE_BYTES = 48 * 1024

/** The schema file as the model sees it: without `$schema` and `title`. */
function forModel(name: string, file: Record<string, unknown>) {
  const schema = { ...file }
  delete schema.$schema
  delete schema.title
  return { name, schema }
}

const FRAME_TURN_SCHEMA = forModel('settle_frame_turn', frameTurnSchema)
const DECISION_TURN_SCHEMA = forModel('settle_decision_turn', decisionTurnSchema)

function parseBody<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body)
  if (!parsed.success) {
    throw new ApiError(400, 'invalid_request', 'The request does not match the API.')
  }
  return parsed.data
}

/** The browser may pick a model, but only from the allowlist; the first entry is the default. */
function chooseModel(config: AppConfig, requested: string | undefined): string {
  const fallback = config.models[0]?.id
  const model = requested ?? fallback
  if (!model || !config.models.some((m) => m.id === model)) {
    throw new ApiError(400, 'invalid_request', 'Choose a model from the list.')
  }
  return model
}

/** POST /api/frame-turn: the first turn of a new decision. */
export const postFrameTurn = withGuards('frame_turn', async ({ body, config, logLine, nowMs }) => {
  const request = parseBody(FrameTurnRequest, body)
  if (config.llmMode === 'mock') {
    return { response: jsonResponse((await mockScript()).frameTurn(request.text)), costUsd: 0 }
  }
  const { body: turn, costUsd } = await reason(
    { config, logLine },
    {
      model: chooseModel(config, request.model),
      assembled: frameTurnMessages(request.text, nowMs, request.starter),
      schema: FRAME_TURN_SCHEMA,
      output: FrameTurnOutput,
      check: (output) => turnProblems(output.frame, null, output.record),
    },
  )
  return { response: jsonResponse(turn), costUsd, completed: turn.ok }
})

/** POST /api/decision-turn: a later turn the router applied. */
export const postDecisionTurn = withGuards(
  'decision_turn',
  async ({ body, config, logLine, nowMs }) => {
    const request = parseBody(DecisionTurnRequest, body)
    const size = new TextEncoder().encode(JSON.stringify([request.frame, request.state])).length
    if (size > MAX_FRAME_AND_STATE_BYTES) {
      throw new ApiError(413, 'too_large', 'This decision is too large to send.')
    }
    if (!APPLIED_ROUTES.has(request.route.route)) {
      throw new ApiError(400, 'invalid_request', 'Only applied routes produce a decision turn.')
    }
    if (config.llmMode === 'mock') {
      const turn = (await mockScript()).decisionTurn(request.text, request.state)
      return { response: jsonResponse(turn), costUsd: 0 }
    }
    const { body: turn, costUsd } = await reason(
      { config, logLine },
      {
        model: chooseModel(config, request.model),
        assembled: decisionTurnMessages(request, nowMs),
        schema: DECISION_TURN_SCHEMA,
        output: DecisionTurnOutput,
        check: (output) =>
          turnProblems(request.frame, request.state.pending_frame_proposal, output.record),
      },
    )
    return { response: jsonResponse(turn), costUsd, completed: turn.ok }
  },
)
