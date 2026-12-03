import { z } from 'zod'
import { ApiError } from '../http'
import type { RequestLogLine } from '../log'

// OpenRouter client (docs/07). Upstream bodies, headers and messages never leave this module:
// failures become ApiErrors with fixed messages, or a `failed` result for the repair step.

export const OPENROUTER_URL = 'https://openrouter.ai/api/v1/chat/completions'
export const UPSTREAM_TIMEOUT_MS = 45_000
// Waits before the second and third attempt; jitter is added on top.
export const RETRY_DELAYS_MS: readonly number[] = [1_000, 3_000]

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface ChatRequest {
  model: string
  messages: readonly ChatMessage[]
  // A JSON schema for `response_format` (strict); the output is still validated with Zod.
  // Without one the model answers in prose.
  schema?: { name: string; schema: Record<string, unknown> }
  maxTokens: number
}

export interface Usage {
  prompt_tokens: number
  completion_tokens: number
  cost: number
}

// `length` and `incomplete` cover every finish_reason other than `stop` and `content_filter`.
export type FailureReason = 'length' | 'incomplete' | 'content_filter' | 'no_content'

export type ChatResult =
  | { ok: true; content: string; usage: Usage }
  | { ok: false; reason: FailureReason; content: string | null; usage: Usage }

export interface ClientOptions {
  apiKey: string | undefined
  logLine: RequestLogLine
  timeoutMs?: number
  retryDelaysMs?: readonly number[]
  appUrl?: string
}

const UpstreamResponse = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.string().nullable(),
        message: z.object({ content: z.string().nullable().optional() }),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: z.number().nonnegative(),
      completion_tokens: z.number().nonnegative(),
      cost: z.number().nonnegative().optional(),
    })
    .optional(),
})

const unavailable = () =>
  new ApiError(502, 'upstream_unavailable', 'The model is not responding. Try again.')
const timedOut = () =>
  new ApiError(504, 'upstream_timeout', 'The model took too long to answer. Try again.')
const serviceUnavailable = () =>
  new ApiError(503, 'service_unavailable', 'Settle is not available right now.')

class Retryable extends Error {
  override name = 'Retryable'
}

export function buildRequestBody(request: ChatRequest): Record<string, unknown> {
  return {
    model: request.model,
    messages: request.messages,
    ...(request.schema && {
      response_format: {
        type: 'json_schema',
        json_schema: { name: request.schema.name, strict: true, schema: request.schema.schema },
      },
    }),
    // require_parameters routes only to providers that honour every parameter, including the
    // schema; data_collection and zdr keep prompts out of storage and training. No
    // `temperature`: no endpoint of some allowlisted models lists it, so require_parameters
    // would leave no provider.
    provider: { require_parameters: true, data_collection: 'deny', zdr: true },
    max_tokens: request.maxTokens,
  }
}

/** One chat completion, retried on network errors, 408, 429 and 5xx. */
export async function createChatCompletion(
  request: ChatRequest,
  options: ClientOptions,
): Promise<ChatResult> {
  const { apiKey, logLine } = options
  if (!apiKey) {
    logLine.alert = 'misconfigured'
    logLine.error_detail = 'OPENROUTER_API_KEY: is not set'
    throw serviceUnavailable()
  }
  logLine.model = request.model

  const delays = options.retryDelaysMs ?? RETRY_DELAYS_MS
  const deadline = AbortSignal.timeout(options.timeoutMs ?? UPSTREAM_TIMEOUT_MS)
  const body = JSON.stringify(buildRequestBody(request))

  for (let attempt = 0; ; attempt += 1) {
    try {
      return await attemptOnce(body, apiKey, deadline, options)
    } catch (error) {
      if (deadline.aborted) {
        throw timedOut()
      }
      if (!(error instanceof Retryable)) {
        throw error
      }
      const delay = delays[attempt]
      if (delay === undefined) {
        throw unavailable()
      }
      try {
        await sleep(delay + Math.random() * delay * 0.25, deadline)
      } catch {
        throw timedOut()
      }
    }
  }
}

async function attemptOnce(
  body: string,
  apiKey: string,
  signal: AbortSignal,
  options: ClientOptions,
): Promise<ChatResult> {
  const { logLine } = options
  let response: Response
  try {
    response = await fetch(OPENROUTER_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-OpenRouter-Title': 'Settle',
        ...(options.appUrl ? { 'HTTP-Referer': options.appUrl } : {}),
      },
      body,
      signal,
    })
  } catch {
    // Network failure or the deadline; the caller tells them apart.
    throw new Retryable()
  }

  logLine.upstream_status = response.status
  if (!response.ok) {
    // Drain the body so the connection is released; its content is never read.
    await response.body?.cancel()
    throw errorForStatus(response.status, logLine)
  }

  let raw: unknown = undefined
  try {
    raw = JSON.parse(await readBody(response, signal))
  } catch (error) {
    // A broken or invalid body is malformed below; the deadline is the caller's timeout.
    if (signal.aborted) throw error
  }
  const result = UpstreamResponse.safeParse(raw)
  if (!result.success) {
    logLine.alert = 'upstream_malformed'
    throw unavailable()
  }
  const parsed = result.data

  const usage: Usage = {
    prompt_tokens: parsed.usage?.prompt_tokens ?? 0,
    completion_tokens: parsed.usage?.completion_tokens ?? 0,
    cost: parsed.usage?.cost ?? 0,
  }
  logLine.prompt_tokens = (logLine.prompt_tokens ?? 0) + usage.prompt_tokens
  logLine.completion_tokens = (logLine.completion_tokens ?? 0) + usage.completion_tokens
  logLine.cost_usd = (logLine.cost_usd ?? 0) + usage.cost

  const [choice] = parsed.choices
  const content = choice?.message.content ?? null
  // Truncated output can still parse with trailing fields missing, so only `stop` is accepted.
  if (choice?.finish_reason === 'content_filter') {
    return { ok: false, reason: 'content_filter', content: null, usage }
  }
  if (choice?.finish_reason !== 'stop') {
    const reason = choice?.finish_reason === 'length' ? 'length' : 'incomplete'
    return { ok: false, reason, content, usage }
  }
  if (content === null || content.trim() === '') {
    return { ok: false, reason: 'no_content', content: null, usage }
  }
  return { ok: true, content, usage }
}

/**
 * Reads the body, rejecting when the deadline fires. OpenRouter sends the headers at once and
 * keep-alive whitespace until the model finishes, and the fetch signal doesn't stop a body read.
 */
async function readBody(response: Response, signal: AbortSignal): Promise<string> {
  const reader = (response.body as ReadableStream<Uint8Array> | null)?.getReader()
  if (!reader) return ''
  let onAbort = () => {}
  const aborted = new Promise<never>((_resolve, reject) => {
    onAbort = () => {
      reader.cancel().catch(() => undefined)
      reject(new Error('aborted'))
    }
  })
  aborted.catch(() => undefined)
  if (signal.aborted) onAbort()
  signal.addEventListener('abort', onAbort, { once: true })
  try {
    const decoder = new TextDecoder()
    let text = ''
    for (;;) {
      const { done, value } = await Promise.race([reader.read(), aborted])
      if (done) return text + decoder.decode()
      text += decoder.decode(value, { stream: true })
    }
  } finally {
    signal.removeEventListener('abort', onAbort)
  }
}

function errorForStatus(status: number, logLine: RequestLogLine): Error {
  if (status === 408 || status === 429 || status >= 500) {
    return new Retryable()
  }
  if (status === 401 || status === 402) {
    // Settle's key is wrong or out of credits: an operator problem, not the user's.
    logLine.alert = 'upstream_auth'
    return serviceUnavailable()
  }
  // 400, 403, 404 and the rest: the request was refused (schema, parameters, moderation).
  logLine.alert = 'upstream_rejected'
  return unavailable()
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('aborted'))
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('aborted'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}
