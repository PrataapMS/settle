import {
  APPLIED_ROUTES,
  RouteOutput,
  type CallMeta,
  type RouteContext,
  type RouteResponse,
} from '@/core/schema'
import routeSchema from '../../schemas/route.schema.json'
import type { RequestLogLine } from '../log'
import { createChatCompletion } from './openrouter'
import { routerMessages } from './prompts'

// The turn check (docs/07): Jev when the user turned it on and the deployment allows it, else
// (or when Jev is slow or fails) a small fixed model. Every non-"/" message goes here. Its answer
// only picks a route; the browser asks the user below 0.7 confidence (docs/02).

export const ROUTER_MODEL = 'google/gemini-3.1-flash-lite'
// TypeSafe's Jev, served through OpenRouter: it picks a model per request, at a variable price.
export const JEV_MODEL = 'typesafe/jev-router'
// Above Jev's p95 in the router eval (3.7 s); past it the fallback model answers instead.
export const JEV_TIMEOUT_MS = 5_000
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
  // Ask Jev first; the caller has checked that the user and the deployment allow it.
  jev?: boolean
  // Overrides the fallback model (router eval only).
  model?: string
}

interface Attempt {
  parsed: RouteOutput | null
  meta: CallMeta
}

async function attempt(
  text: string,
  ctx: RouteContext,
  model: string,
  options: RouterOptions,
  timeoutMs?: number,
): Promise<Attempt> {
  const assembled = routerMessages(text, ctx)
  const result = await createChatCompletion(
    { model, messages: assembled.messages, schema: ROUTE_SCHEMA, maxTokens: ROUTER_MAX_TOKENS },
    {
      apiKey: options.apiKey,
      logLine: options.logLine,
      ...(timeoutMs === undefined ? {} : { timeoutMs, retryDelaysMs: [] }),
    },
  )
  const meta = { model, prompt_version: assembled.promptVersion, usage: result.usage }
  if (!result.ok) return { parsed: null, meta }
  try {
    const output = RouteOutput.safeParse(JSON.parse(result.content))
    return { parsed: output.success ? output.data : null, meta }
  } catch {
    return { parsed: null, meta }
  }
}

/**
 * Classifies one message. Jev, when asked for, gets one try within its deadline; an error, a
 * timeout or an unusable answer falls back to the router model, and the costs add up. An
 * output that still can't be used becomes `too_vague` at confidence 0: a route that never
 * changes state, so the user sees the clarify card and can apply it anyway.
 */
export async function classify(
  text: string,
  ctx: RouteContext,
  options: RouterOptions,
): Promise<RouteResponse> {
  let jevCost = 0
  if (options.jev) {
    try {
      const jev = await attempt(text, ctx, JEV_MODEL, options, JEV_TIMEOUT_MS)
      if (jev.parsed) {
        options.logLine.router_source = 'jev'
        return { ...allowedFor(ctx, jev.parsed), source: 'jev', meta: jev.meta }
      }
      jevCost = jev.meta.usage.cost
    } catch {
      // Slow or failing: the fallback answers. A missing key fails again there, with its alert.
    }
  }

  options.logLine.router_source = 'model'
  const fallback = await attempt(text, ctx, options.model ?? ROUTER_MODEL, options)
  const meta = {
    ...fallback.meta,
    usage: { ...fallback.meta.usage, cost: fallback.meta.usage.cost + jevCost },
  }
  if (!fallback.parsed) {
    options.logLine.turn_outcome = 'failed'
    const reason = 'Settle could not tell what this message changes.'
    return { route: 'too_vague', confidence: 0, reason, source: 'model', meta }
  }
  return { ...allowedFor(ctx, fallback.parsed), source: 'model', meta }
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
