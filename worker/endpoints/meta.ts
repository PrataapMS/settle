import { MetaRequest, type MetaResponse } from '@/core/schema'
import { withGuards } from '../guards'
import { ApiError, jsonResponse } from '../http'
import { mockScript } from '../llm/mock'
import { createChatCompletion } from '../llm/openrouter'
import { metaMessages } from '../llm/prompts'

// Reasoning models spend part of this on reasoning before a 3-paragraph answer.
export const META_MAX_TOKENS = 3000
// docs/10, Input limits: the state is capped like frame and state on a decision turn.
const MAX_STATE_BYTES = 48 * 1024
const NO_ANSWER =
  'Settle could not answer that just now. Try again, or type /transparency to see what you can inspect.'

/** POST /api/meta: a read-only answer about the analysis. Nothing it returns changes state. */
export const postMeta = withGuards('meta', async ({ body, config, logLine }) => {
  const parsed = MetaRequest.safeParse(body)
  if (!parsed.success) {
    throw new ApiError(400, 'invalid_request', 'The request does not match the API.')
  }
  const { question, state } = parsed.data
  if (new TextEncoder().encode(JSON.stringify(state)).length > MAX_STATE_BYTES) {
    throw new ApiError(413, 'too_large', 'This decision is too large to send.')
  }
  if (config.llmMode === 'mock') {
    return { response: jsonResponse((await mockScript()).meta(question)), costUsd: 0 }
  }

  const model = config.models[0]?.id
  if (!model) throw new ApiError(503, 'service_unavailable', 'Settle is not available right now.')
  const assembled = metaMessages(question, state)
  const result = await createChatCompletion(
    { model, messages: assembled.messages, maxTokens: META_MAX_TOKENS },
    { apiKey: config.secrets.openRouterApiKey, logLine },
  )
  logLine.turn_outcome = result.ok ? 'ok' : 'failed'
  // A cut-off or filtered answer is replaced, but its cost is still metered.
  const answer: MetaResponse = {
    answer: result.ok ? result.content.trim() : NO_ANSWER,
    meta: { model, prompt_version: assembled.promptVersion, usage: result.usage },
  }
  return { response: jsonResponse(answer), costUsd: result.usage.cost }
})
