import type { NewEntry } from './replay'
import type {
  CallMeta,
  DecisionTurnOutput,
  FrameTurnOutput,
  RouteContext,
  RouteResponse,
  State,
  TurnResult,
} from './schema'

// A scripted stand-in for the model, built from a fixture conversation (docs/09, Mock). Pure, so
// the browser's mock gateway and the Worker's mock mode (`pnpm dev:mock`) share it.

export type ScriptedConversation = { events: readonly NewEntry[] }

type DecisionEvent = Extract<NewEntry, { kind: 'decision' }>
type RoutedEvent = Extract<NewEntry, { user_text: string; route: unknown }>

const FREE: CallMeta['usage'] = { prompt_tokens: 0, completion_tokens: 0, cost: 0 }
const MOCK_MODEL = 'mock/settle-demo'

export interface MockScript {
  route(text: string, ctx: RouteContext): RouteResponse
  frameTurn(text: string): TurnResult<FrameTurnOutput>
  decisionTurn(text: string, state: State): TurnResult<DecisionTurnOutput>
  meta(question: string): { answer: string; meta: CallMeta }
}

/**
 * Messages from the script get the scripted route and output, so a fixture replays exactly.
 * Any other message gets a plausible route, and decision turns take the script's outputs in
 * version order (v1 → the second decision, …) until they run out.
 */
export function createMockScript({ events }: ScriptedConversation): MockScript {
  const decisions = events.filter((e): e is DecisionEvent => e.kind === 'decision')
  const first = decisions[0]
  if (!first || !('frame' in first.output)) throw new Error('mock: script needs a frame turn')
  const frameOutput = first.output
  const byText = new Map<string, RoutedEvent>()
  for (const event of events) {
    if ('user_text' in event && 'route' in event && !byText.has(event.user_text)) {
      byText.set(event.user_text, event)
    }
  }
  const meta = (event: DecisionEvent | undefined): CallMeta => ({
    model: event?.model ?? MOCK_MODEL,
    prompt_version: event?.prompt_version ?? 'mock@1',
    usage: FREE,
  })

  return {
    route(text, ctx) {
      const scripted = byText.get(text)
      if (scripted && scripted.route.source !== 'rule' && scripted.route.source !== 'user') {
        const { route, confidence, source } = scripted.route
        return { route, confidence, source, reason: 'Scripted.', meta: meta(undefined) }
      }
      const vague = text.trim().split(/\s+/).length < 4
      const route = vague ? 'too_vague' : ctx.no_decision ? 'new_decision' : 'adds_evidence'
      return {
        route,
        confidence: 0.9,
        source: 'model',
        reason: vague ? 'Too short to act on.' : 'Adds detail to the decision.',
        meta: meta(undefined),
      }
    },

    frameTurn() {
      return { ok: true, output: structuredClone(frameOutput), meta: meta(first) }
    },

    decisionTurn(text, state) {
      const scripted = byText.get(text)
      const event =
        scripted?.kind === 'decision' && !('frame' in scripted.output)
          ? scripted
          : decisions[state.v]
      if (!event || 'frame' in event.output) {
        return {
          ok: false,
          reason: 'mock_exhausted',
          prose: 'The demo model has no more scripted turns for this decision.',
          meta: meta(undefined),
        }
      }
      return { ok: true, output: structuredClone(event.output), meta: meta(event) }
    },

    meta() {
      return {
        answer: 'This is the demo model, so it can only answer from the decision panel.',
        meta: meta(undefined),
      }
    },
  }
}
