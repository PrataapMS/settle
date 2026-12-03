import type { z } from 'zod'
import {
  DecisionTurnOutput,
  ErrorEnvelope,
  FrameTurnOutput,
  MetaResponse,
  PublicConfig,
  RouteResponse,
  SessionResponse,
  TurnEnvelope,
  UsageSummary,
  type DecisionTurnRequest,
  type Frame,
  type FrameTurnRequest,
  type LoggedRoute,
  type RouteContext,
  type State,
  type TurnPair,
  type TurnResult,
} from '@/core/schema'
import type { StarterId } from '@/core/starters'

// Typed calls to the same-origin /api (docs/02). The browser sends data only; the Worker owns
// prompts, schemas, model parameters and keys.

export interface CallOpts {
  model?: string
  signal?: AbortSignal
}

interface FrameTurnOpts extends CallOpts {
  /** A starter frame to adapt; only its id is sent, the Worker holds the frames. */
  starter?: StarterId
}

/** `code` is a docs/02 error code, or `network` / `invalid_response` from this client. */
export class GatewayError extends Error {
  readonly status: number
  readonly code: string
  readonly retryAfterS: number | undefined
  readonly requestId: string | null

  constructor(
    status: number,
    code: string,
    message: string,
    retryAfterS?: number,
    requestId: string | null = null,
  ) {
    super(message)
    this.name = 'GatewayError'
    this.status = status
    this.code = code
    this.retryAfterS = retryAfterS
    this.requestId = requestId
  }
}

export interface ClientOptions {
  // Runs Turnstile (invisibly first) and resolves to its token; rejects if the user gives up.
  getTurnstileToken: () => Promise<string>
  fetch?: typeof fetch
}

export interface Gateway {
  config(signal?: AbortSignal): Promise<PublicConfig>
  usage(signal?: AbortSignal): Promise<UsageSummary>
  route(
    text: string,
    ctx: RouteContext,
    signal?: AbortSignal,
    opts?: { jev?: boolean },
  ): Promise<RouteResponse>
  frameTurn(text: string, opts?: FrameTurnOpts): Promise<TurnResult<FrameTurnOutput>>
  decisionTurn(
    text: string,
    frame: Frame,
    state: State,
    recent: TurnPair[],
    route: LoggedRoute,
    opts?: CallOpts,
  ): Promise<TurnResult<DecisionTurnOutput>>
  meta(question: string, state: State, signal?: AbortSignal): Promise<MetaResponse>
}

interface Call {
  path: string
  body?: unknown
  signal?: AbortSignal | undefined
}

export function createGateway(options: ClientOptions): Gateway {
  const doFetch = options.fetch ?? ((input, init) => fetch(input, init))
  // Concurrent 401s share one Turnstile run and one new session.
  let renewing: Promise<void> | null = null

  async function send<T>(schema: z.ZodType<T>, call: Call): Promise<T> {
    let response: Response
    try {
      response = await doFetch(call.path, {
        method: call.body === undefined ? 'GET' : 'POST',
        headers: call.body === undefined ? {} : { 'Content-Type': 'application/json' },
        body: call.body === undefined ? null : JSON.stringify(call.body),
        credentials: 'same-origin',
        signal: call.signal ?? null,
      })
    } catch (error) {
      if (call.signal?.aborted) throw error
      throw new GatewayError(0, 'network', 'Settle could not be reached. Check your connection.')
    }

    const requestId = response.headers.get('X-Request-Id')
    let json: unknown
    try {
      json = await response.json()
    } catch (error) {
      if (call.signal?.aborted) throw error
      json = undefined
    }

    if (!response.ok) {
      const envelope = ErrorEnvelope.safeParse(json)
      if (!envelope.success) {
        throw new GatewayError(
          response.status,
          'invalid_response',
          'Unexpected answer.',
          undefined,
          requestId,
        )
      }
      const { code, message, retry_after_s: retryAfterS } = envelope.data.error
      throw new GatewayError(response.status, code, message, retryAfterS, requestId)
    }

    const parsed = schema.safeParse(json)
    if (!parsed.success) {
      throw new GatewayError(
        response.status,
        'invalid_response',
        'Unexpected answer.',
        undefined,
        requestId,
      )
    }
    return parsed.data
  }

  async function renewSession(signal: AbortSignal | undefined): Promise<void> {
    renewing ??= (async () => {
      try {
        const token = await options.getTurnstileToken()
        await send(SessionResponse, {
          path: '/api/session',
          body: { turnstile_token: token },
          signal,
        })
      } finally {
        renewing = null
      }
    })()
    return renewing
  }

  // Docs/02: a missing or expired session re-runs Turnstile, mints a session and retries once.
  async function sendWithSession<T>(schema: z.ZodType<T>, call: Call): Promise<T> {
    try {
      return await send(schema, call)
    } catch (error) {
      if (!(error instanceof GatewayError) || error.code !== 'session_required') throw error
    }
    await renewSession(call.signal)
    return send(schema, call)
  }

  async function turn<T>(
    path: string,
    body: unknown,
    output: z.ZodType<T>,
    signal: AbortSignal | undefined,
  ): Promise<TurnResult<T>> {
    const envelope = await sendWithSession(TurnEnvelope, { path, body, signal })
    if (!envelope.ok) return envelope
    // Defence in depth: the Worker validated the output; a mismatch here is a failed turn.
    const checked = output.safeParse(envelope.output)
    if (!checked.success) {
      return { ok: false, reason: 'client_schema', prose: null, meta: envelope.meta }
    }
    return { ...envelope, output: checked.data }
  }

  return {
    config: (signal) => send(PublicConfig, { path: '/api/config', signal }),
    usage: (signal) => sendWithSession(UsageSummary, { path: '/api/usage', signal }),
    route: (text, ctx, signal, opts = {}) =>
      sendWithSession(RouteResponse, {
        path: '/api/route',
        body: { text, ctx, ...(opts.jev ? { jev: true } : {}) },
        signal,
      }),
    frameTurn: (text, opts = {}) => {
      const body: FrameTurnRequest = withModel(
        opts.starter === undefined ? { text } : { text, starter: opts.starter },
        opts,
      )
      return turn('/api/frame-turn', body, FrameTurnOutput, opts.signal)
    },
    decisionTurn: (text, frame, state, recent, route, opts = {}) => {
      const body: DecisionTurnRequest = withModel({ text, frame, state, recent, route }, opts)
      return turn('/api/decision-turn', body, DecisionTurnOutput, opts.signal)
    },
    meta: (question, state, signal) =>
      sendWithSession(MetaResponse, { path: '/api/meta', body: { question, state }, signal }),
  }
}

function withModel<T extends object>(body: T, opts: CallOpts): T & { model?: string } {
  return opts.model === undefined ? body : { ...body, model: opts.model }
}
