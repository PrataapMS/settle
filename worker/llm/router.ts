import { APPLIED_ROUTES, RouteOutput, type RouteContext, type RouteResponse } from '@/core/schema'
import routeSchema from '../../schemas/route.schema.json'
import type { RequestLogLine } from '../log'
import { createChatCompletion } from './openrouter'
import { routerMessages } from './prompts'

// The turn check's model fallback (docs/07): until Jev ships, every non-"/" message goes here.
// Its answer only picks a route; the browser asks the user below 0.7 confidence (docs/02).

export const ROUTER_MODEL = 'google/gemini-3.1-flash-lite'
export const ROUTER_MAX_TOKENS = 300

const ROUTE_SCHEMA = (() => {
  const schema: Record<string, unknown> = { ...routeSchema }
  delete schema.$schema
  delete schema.title
  return { name: 'settle_route', schema }
})()

export interface RouterOptions {
  apiKey: string | undefined
  logLine: RequestLogLine
  model?: string
}

/**
 * Classifies one message. An output that can't be used becomes `too_vague` at confidence 0:
 * a route that never changes state, so the user sees the clarify card and can apply it anyway.
 */
export async function classify(
  text: string,
  ctx: RouteContext,
  options: RouterOptions,
): Promise<RouteResponse> {
  const model = options.model ?? ROUTER_MODEL
  const assembled = routerMessages(text, ctx)
  const result = await createChatCompletion(
    { model, messages: assembled.messages, schema: ROUTE_SCHEMA, maxTokens: ROUTER_MAX_TOKENS },
    { apiKey: options.apiKey, logLine: options.logLine },
  )
  const meta = { model, prompt_version: assembled.promptVersion, usage: result.usage }

  let parsed: RouteOutput | null = null
  if (result.ok) {
    try {
      const output = RouteOutput.safeParse(JSON.parse(result.content))
      if (output.success) parsed = output.data
    } catch {
      parsed = null
    }
  }
  if (!parsed) {
    options.logLine.turn_outcome = 'failed'
    const reason = 'Settle could not tell what this message changes.'
    return { route: 'too_vague', confidence: 0, reason, source: 'model', meta }
  }
  return { ...allowedFor(ctx, parsed), source: 'model', meta }
}

/**
 * Without a decision only `new_decision` and `too_vague` make sense: a message that would apply
 * starts a decision, anything else is too vague. With one, `new_decision` means the message is
 * about some other decision (router@1).
 */
function allowedFor(ctx: RouteContext, output: RouteOutput): RouteOutput {
  if (ctx.no_decision) {
    return { ...output, route: APPLIED_ROUTES.has(output.route) ? 'new_decision' : 'too_vague' }
  }
  return output.route === 'new_decision' ? { ...output, route: 'off_topic' } : output
}
