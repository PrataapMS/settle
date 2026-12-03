import type { z } from 'zod'
import type { CallMeta, FailedTurn } from '@/core/schema'
import type { RequestContext } from '../context'
import { createChatCompletion, type ChatResult, type Usage } from './openrouter'
import { repairMessages, type Assembled } from './prompts'

// The reasoner (docs/02, steps A and B3): one model call, then JSON, Zod and the engine's
// invariants; on any failure one repair call with the problems listed; then ok or failed.

export const TURN_MAX_TOKENS = 8000
// Frame and decision turns run 20 to 45 s on the default model; the router and meta keep 45 s.
export const TURN_TIMEOUT_MS = 90_000
const MAX_LISTED_PROBLEMS = 12
const MAX_REASON_CHARS = 300

export interface TurnSpec<T> {
  model: string
  assembled: Assembled
  schema: { name: string; schema: Record<string, unknown> }
  output: z.ZodType<T>
  // The engine's checks on a schema-valid output, as `id: detail` lines.
  check: (output: T) => string[]
}

export type TurnBody<T> = { ok: true; output: T; meta: CallMeta } | FailedTurn

type Verdict<T> =
  | { ok: true; output: T }
  | {
      ok: false
      category: string
      problems: string[]
      repairable: boolean
      content: string | null
      prose: string | null
    }

const CALL_PROBLEMS: Record<Exclude<ChatResult, { ok: true }>['reason'], string> = {
  length:
    'The output was cut off at the length limit. Return the complete JSON; say less where you can.',
  incomplete: 'The output stopped before it was complete. Return the complete JSON.',
  no_content: 'The output was empty. Return the complete JSON.',
  content_filter: 'The output was blocked by a content filter.',
}

/** `record.matrix[2].scores[1].score`, as the repair prompt's examples write paths. */
function jsonPath(path: readonly PropertyKey[]): string {
  return path
    .map((key, i) => (typeof key === 'number' ? `[${key}]` : `${i === 0 ? '' : '.'}${String(key)}`))
    .join('')
}

function replyOf(json: unknown): string | null {
  if (typeof json !== 'object' || json === null || !('record' in json)) return null
  const record = json.record
  if (typeof record !== 'object' || record === null || !('reply' in record)) return null
  return typeof record.reply === 'string' && record.reply.trim() !== '' ? record.reply : null
}

function judge<T>(result: ChatResult, spec: TurnSpec<T>): Verdict<T> {
  if (!result.ok) {
    return {
      ok: false,
      category: result.reason,
      problems: [CALL_PROBLEMS[result.reason]],
      repairable: result.reason !== 'content_filter',
      content: result.content,
      prose: null,
    }
  }
  let json: unknown
  try {
    json = JSON.parse(result.content)
  } catch {
    const problems = ['The output is not valid JSON. Return only the JSON object.']
    return {
      ok: false,
      category: 'invalid_json',
      problems,
      repairable: true,
      content: result.content,
      prose: null,
    }
  }
  const failed = (category: string, problems: string[]): Verdict<T> => ({
    ok: false,
    category,
    problems: problems.slice(0, MAX_LISTED_PROBLEMS),
    repairable: true,
    content: result.content,
    prose: replyOf(json),
  })

  const parsed = spec.output.safeParse(json)
  if (!parsed.success) {
    return failed(
      'schema',
      parsed.error.issues.map((issue) => `\`${jsonPath(issue.path)}\`: ${issue.message}`),
    )
  }
  const problems = spec.check(parsed.data)
  return problems.length ? failed('invariants', problems) : { ok: true, output: parsed.data }
}

function addUsage(total: Usage, usage: Usage): Usage {
  return {
    prompt_tokens: total.prompt_tokens + usage.prompt_tokens,
    completion_tokens: total.completion_tokens + usage.completion_tokens,
    cost: total.cost + usage.cost,
  }
}

/**
 * Runs a frame or decision turn. Upstream errors propagate as ApiErrors (settled to $0 by
 * withGuards); a model output that fails after the repair is a `failed` body with its prose.
 */
export async function reason<T>(
  context: Pick<RequestContext, 'config' | 'logLine'>,
  spec: TurnSpec<T>,
): Promise<{ body: TurnBody<T>; costUsd: number }> {
  const call = (assembled: Assembled) =>
    createChatCompletion(
      {
        model: spec.model,
        messages: assembled.messages,
        schema: spec.schema,
        maxTokens: TURN_MAX_TOKENS,
      },
      {
        apiKey: context.config.secrets.openRouterApiKey,
        logLine: context.logLine,
        timeoutMs: TURN_TIMEOUT_MS,
      },
    )

  let assembled = spec.assembled
  let result = await call(assembled)
  let usage = result.usage
  let verdict = judge(result, spec)

  if (!verdict.ok && verdict.repairable) {
    assembled = repairMessages(assembled, verdict.content, verdict.problems)
    result = await call(assembled)
    usage = addUsage(usage, result.usage)
    const repaired = judge(result, spec)
    // Keep the first attempt's prose if the repair produced none.
    verdict = repaired.ok || repaired.prose ? repaired : { ...repaired, prose: verdict.prose }
    context.logLine.turn_outcome = verdict.ok ? 'repaired' : 'failed'
  } else {
    context.logLine.turn_outcome = verdict.ok ? 'ok' : 'failed'
  }

  const meta: CallMeta = { model: spec.model, prompt_version: assembled.promptVersion, usage }
  if (verdict.ok) {
    return { body: { ok: true, output: verdict.output, meta }, costUsd: usage.cost }
  }
  const reason = `${verdict.category}: ${verdict.problems.join('; ')}`.slice(0, MAX_REASON_CHARS)
  return { body: { ok: false, reason, prose: verdict.prose, meta }, costUsd: usage.cost }
}
