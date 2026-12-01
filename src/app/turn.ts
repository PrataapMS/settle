import type { CallOpts, Gateway } from '@/api/client'
import { ruleRouter, type MetaCommand } from '@/api/rule-router'
import { replay, ReplayError, type NewEntry } from '@/core/replay'
import type {
  CallMeta,
  DecisionRecord,
  FrameEditChanges,
  FrameTurnOutput,
  LogEntry,
  LoggedRoute,
  PredictionStatus,
  RouteContext,
  RouteResponse,
  State,
  TurnPair,
} from '@/core/schema'
import type { Repository } from '@/store/repo'

// One user message end to end (docs/02, "One user message, end to end"). Nothing is written
// until the outcome is known; every outcome that needs the user returns to the UI first.

const APPLIED = new Set([
  'new_decision',
  'adds_evidence',
  'changes_preference',
  'challenges_analysis',
])
const LOW_CONFIDENCE = 0.7
const OVERRIDE: LoggedRoute = { route: 'adds_evidence', confidence: 1, source: 'user' }

export interface TurnDeps {
  gateway: Gateway
  repo: Repository
  /** The user's local time, ISO 8601 with offset; called once per entry written. */
  now: () => string
  newDecisionId: () => string
  /** The chosen reasoning model, if any (settings). */
  model?: () => string | null
  /** Progress for the pending card: the turn check, the model call, then the engine's checks. */
  onStage?: (stage: TurnStage) => void
}

export type TurnStage = 'checking' | 'reasoning' | 'validating'

/** A validated frame turn waiting for the frame review dialog. */
export interface PendingFrame {
  text: string
  route: LoggedRoute
  output: FrameTurnOutput
  meta: CallMeta
}

export type TurnOutcome =
  /** No decision yet and the message doesn't start one; nothing logged. */
  | { kind: 'too_vague' }
  | { kind: 'frame_review'; pending: PendingFrame }
  /** The first turn failed its checks; there is no decision, so nothing is logged. */
  | { kind: 'not_started'; reason: string; prose: string | null }
  | { kind: 'meta'; state: State; command: MetaCommand | null; answer: string | null }
  | { kind: 'clarify'; state: State }
  | { kind: 'confirm_low_confidence'; text: string; route: LoggedRoute }
  | { kind: 'confirm_rewind'; toV: number }
  | { kind: 'decision'; state: State }
  | { kind: 'failed'; state: State; reason: string; prose: string | null }

const logged = ({ route, confidence, source }: RouteResponse): LoggedRoute => ({
  route,
  confidence,
  source,
})

function lastRecord(log: readonly LogEntry[]): DecisionRecord | null {
  for (let i = log.length - 1; i >= 0; i--) {
    const entry = log[i]!
    if (entry.kind === 'decision') return entry.output.record
  }
  return null
}

function routeContext(state: State, log: readonly LogEntry[]): RouteContext {
  return {
    no_decision: false,
    title: state.title.slice(0, 200),
    options: state.frame.options.map((o) => o.label.slice(0, 200)).slice(0, 10),
    last_summary: state.summary.slice(0, 4000),
    open_questions: (lastRecord(log)?.needs_answers ?? []).map((q) => q.slice(0, 500)),
  }
}

/** The last two decision turns' messages and replies (docs/07, Context sent per turn). */
function recentTurns(log: readonly LogEntry[]): TurnPair[] {
  return log
    .filter((e) => e.kind === 'decision')
    .slice(-2)
    .map((e) => ({
      user: e.user_text.slice(0, 4000),
      settle: e.output.record.reply.slice(0, 4000),
    }))
}

/** Checks a first turn as the engine would replay it, without storing anything. */
function firstTurnProblem(pending: PendingFrame): string | null {
  try {
    replay([
      {
        seq: 1,
        decision_id: 'check',
        at: '2000-01-01T00:00:00Z',
        prev_hash: 'genesis',
        hash: '',
        kind: 'decision',
        user_text: pending.text,
        route: pending.route,
        model: pending.meta.model,
        prompt_version: pending.meta.prompt_version,
        output: pending.output,
      },
    ])
    return null
  } catch (error) {
    if (error instanceof ReplayError) return error.message
    throw error
  }
}

export function createTurnRunner({
  gateway,
  repo,
  now,
  newDecisionId,
  model,
  onStage = () => {},
}: TurnDeps) {
  const callOpts = (signal?: AbortSignal): CallOpts => {
    const chosen = model?.() ?? null
    return { ...(chosen ? { model: chosen } : {}), ...(signal ? { signal } : {}) }
  }
  const append = (decisionId: string, event: NewEntry) => repo.appendEntry(decisionId, event)

  async function load(decisionId: string) {
    const loaded = await repo.loadDecision(decisionId)
    if (!loaded) throw new Error(`No decision ${decisionId}`)
    return loaded
  }

  /** Steps B3 to B8: the decision turn, client checks, then one entry either way. */
  async function decisionTurn(
    decisionId: string,
    text: string,
    route: LoggedRoute,
    overrideOf?: number,
    signal?: AbortSignal,
  ): Promise<TurnOutcome> {
    const { state, log } = await load(decisionId)
    onStage('reasoning')
    const result = await gateway.decisionTurn(
      text,
      state.frame,
      state,
      recentTurns(log),
      route,
      callOpts(signal),
    )
    const failed = async (reason: string, prose: string | null): Promise<TurnOutcome> => ({
      kind: 'failed',
      state: await append(decisionId, {
        kind: 'failed',
        at: now(),
        user_text: text,
        route,
        reason,
      }),
      reason,
      prose,
    })
    if (!result.ok) return failed(result.reason, result.prose)

    onStage('validating')
    const at = now()
    try {
      const next = await append(decisionId, {
        kind: 'decision',
        at,
        user_text: text,
        route,
        ...(overrideOf === undefined ? {} : { override_of: overrideOf }),
        model: result.meta.model,
        prompt_version: result.meta.prompt_version,
        output: result.output,
        ...(result.guard_findings ? { guard_findings: result.guard_findings } : {}),
      })
      return { kind: 'decision', state: next }
    } catch (error) {
      // Step B5: the engine's invariants refused the output, so it is logged as failed.
      if (!(error instanceof ReplayError)) throw error
      const reason = `invariants: ${error.message}`
      return {
        kind: 'failed',
        state: await append(decisionId, { kind: 'failed', at, user_text: text, route, reason }),
        reason,
        prose: result.output.record.reply,
      }
    }
  }

  return {
    /** Handles one message, for the open decision or (null) a new thread. */
    async send(
      rawText: string,
      decisionId: string | null,
      signal?: AbortSignal,
    ): Promise<TurnOutcome> {
      const text = rawText.trim()
      if (decisionId === null) {
        onStage('checking')
        const routed = await gateway.route(text, { no_decision: true }, signal)
        if (routed.route !== 'new_decision') return { kind: 'too_vague' }
        onStage('reasoning')
        const result = await gateway.frameTurn(text, callOpts(signal))
        if (!result.ok) return { kind: 'not_started', reason: result.reason, prose: result.prose }
        onStage('validating')
        const pending = { text, route: logged(routed), output: result.output, meta: result.meta }
        const problem = firstTurnProblem(pending)
        if (problem)
          return { kind: 'not_started', reason: problem, prose: result.output.record.reply }
        return { kind: 'frame_review', pending }
      }

      if (text.startsWith('/')) {
        const rule = ruleRouter(text)
        if (rule?.kind === 'rewind') return { kind: 'confirm_rewind', toV: rule.toV }
        if (rule?.kind === 'meta') {
          const state = await append(decisionId, {
            kind: 'meta',
            at: now(),
            user_text: text,
            route: rule.route,
          })
          return { kind: 'meta', state, command: rule.command, answer: null }
        }
      }

      const { state, log } = await load(decisionId)
      onStage('checking')
      const routed = await gateway.route(text, routeContext(state, log), signal)
      const route = logged(routed)
      if (routed.route === 'meta') {
        const { answer } = await gateway.meta(text, state, signal)
        const next = await append(decisionId, { kind: 'meta', at: now(), user_text: text, route })
        return { kind: 'meta', state: next, command: null, answer }
      }
      if (!APPLIED.has(routed.route)) {
        const next = await append(decisionId, {
          kind: 'clarify',
          at: now(),
          user_text: text,
          route,
        })
        return { kind: 'clarify', state: next }
      }
      if (routed.confidence < LOW_CONFIDENCE) return { kind: 'confirm_low_confidence', text, route }
      return decisionTurn(decisionId, text, route, undefined, signal)
    },

    /** "Start with this frame": creates the decision, with the user's edits if any. */
    async confirmFrame(pending: PendingFrame, changes?: FrameEditChanges): Promise<string> {
      const decisionId = newDecisionId()
      const events: NewEntry[] = [
        {
          kind: 'decision',
          at: now(),
          user_text: pending.text,
          route: pending.route,
          model: pending.meta.model,
          prompt_version: pending.meta.prompt_version,
          output: pending.output,
        },
      ]
      if (changes && Object.values(changes).some((list) => list.length > 0)) {
        events.push({ kind: 'frame_edit', at: now(), changes })
      }
      await repo.createDecision(decisionId, events)
      return decisionId
    },

    /** The low-confidence prompt: "Yes, apply it" or "No, just a comment". */
    async resolveLowConfidence(
      decisionId: string,
      text: string,
      route: LoggedRoute,
      apply: boolean,
    ): Promise<TurnOutcome> {
      if (apply) return decisionTurn(decisionId, text, { ...route, source: 'user' })
      const state = await append(decisionId, {
        kind: 'clarify',
        at: now(),
        user_text: text,
        route,
        user_choice: 'comment',
      })
      return { kind: 'clarify', state }
    },

    /** "It is relevant: apply it anyway" on a clarify card. */
    async applyAnyway(decisionId: string, clarifySeq: number): Promise<TurnOutcome> {
      const entry = (await load(decisionId)).log[clarifySeq - 1]
      if (entry?.kind !== 'clarify') throw new Error(`Entry ${clarifySeq} is not a clarify card`)
      return decisionTurn(decisionId, entry.user_text, OVERRIDE, clarifySeq)
    },

    /** Retry on a failed card: the same message and route, as a new decision turn. */
    async retry(decisionId: string, failedSeq: number): Promise<TurnOutcome> {
      const entry = (await load(decisionId)).log[failedSeq - 1]
      if (entry?.kind !== 'failed') throw new Error(`Entry ${failedSeq} is not a failed turn`)
      return decisionTurn(decisionId, entry.user_text, entry.route)
    },

    rewind: (decisionId: string, toV: number) => repo.rewind(decisionId, toV, now()),

    grade: (decisionId: string, predictionId: string, status: PredictionStatus) =>
      append(decisionId, { kind: 'grade', at: now(), prediction_id: predictionId, status }),

    acceptProposal: (decisionId: string) => append(decisionId, { kind: 'frame_accept', at: now() }),

    dismissProposal: (decisionId: string) =>
      append(decisionId, { kind: 'frame_dismiss', at: now() }),

    editFrame: (decisionId: string, changes: FrameEditChanges) =>
      append(decisionId, { kind: 'frame_edit', at: now(), changes }),
  }
}

export type TurnRunner = ReturnType<typeof createTurnRunner>
