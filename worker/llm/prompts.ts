import type { Frame, LoggedRoute, RouteContext, State, TurnPair } from '@/core/schema'
import { starterFrame, type StarterId } from '@/core/starters'
import decisionTurnFile from '../../prompts/decision-turn.md?raw'
import frameTurnFile from '../../prompts/frame-turn.md?raw'
import metaFile from '../../prompts/meta.md?raw'
import repairFile from '../../prompts/repair.md?raw'
import routerFile from '../../prompts/router.md?raw'
import sharedRulesFile from '../../prompts/shared-rules.md?raw'
import type { ChatMessage } from './openrouter'

// Prompt assembly (prompts/README.md). The system message holds only prompts and data the
// Worker rebuilt from validated input; the user's text is always its own user message.

interface Prompt {
  tag: string
  body: string
}

export interface Assembled {
  messages: ChatMessage[]
  // Every prompt used, joined with '+', e.g. 'shared-rules@1+decision-turn@1'.
  promptVersion: string
}

const TAG_LINE = /^\[([a-z-]+@\d+)\]\s*$/m

/** Splits a prompt file into its version tag (first line) and the text after it. */
export function parsePrompt(file: string): Prompt {
  const match = TAG_LINE.exec(file)
  if (!match || match.index !== 0 || !match[1]) {
    throw new Error('A prompt file must start with its version tag, e.g. [router@1]')
  }
  return { tag: match[1], body: file.slice(match[0].length).trim() }
}

// repair.md: the prompt is the part between the two `---` rules; the rest documents it.
function repairPrompt(file: string): Prompt {
  const { tag, body } = parsePrompt(file)
  const parts = body.split(/^---\s*$/m)
  const prompt = parts[1]?.trim()
  if (parts.length !== 3 || !prompt) throw new Error('repair.md must have one --- section')
  return { tag, body: prompt }
}

// meta.md documents the templated answers; the model prompt starts at its own tag line.
function metaAnswerPrompt(file: string): Prompt {
  const start = file.search(/^\[meta-answer@\d+\]\s*$/m)
  if (start < 0) throw new Error('meta.md has no [meta-answer@n] prompt')
  return parsePrompt(file.slice(start))
}

// frame-turn.md: the prompt, the starter section and the closing line, split by `---` rules.
// The starter section is sent only when the user picked a starter frame.
function frameTurnPrompt(file: string): Prompt & { starter: string; closing: string } {
  const { tag, body } = parsePrompt(file)
  const parts = body.split(/^---\s*$/m).map((part) => part.trim())
  const [main, starter, closing] = parts
  if (parts.length !== 3 || !main || !starter || !closing) {
    throw new Error('frame-turn.md must have a starter section between two --- rules')
  }
  return { tag, body: main, starter, closing }
}

const SHARED_RULES = parsePrompt(sharedRulesFile)
const FRAME_TURN = frameTurnPrompt(frameTurnFile)
const DECISION_TURN = parsePrompt(decisionTurnFile)
const ROUTER = parsePrompt(routerFile)
const REPAIR = repairPrompt(repairFile)
const META_ANSWER = metaAnswerPrompt(metaFile)

/**
 * Replaces every {{KEY}} in one pass, so a value that itself contains "{{...}}" (user text,
 * model text) is never substituted again. A placeholder without a value is a bug.
 */
export function fill(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{\{([A-Z_]+)\}\}/g, (_match, key: string) => {
    const value = values[key]
    if (value === undefined) throw new Error(`No value for placeholder {{${key}}}`)
    return value
  })
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
]

/** `30 October 2026`, in UTC: the Worker doesn't know the user's time zone. */
export function formatToday(nowMs: number): string {
  const date = new Date(nowMs)
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`
}

/** The state the model sees: without `invariants`, `frame` and `matrix[].basis` (docs/06). */
export function stateContext(state: State): Record<string, unknown> {
  const context: Record<string, unknown> = {
    ...state,
    matrix: state.matrix.map(({ basis: _basis, ...row }) => row),
  }
  delete context.invariants
  delete context.frame
  return context
}

function recentTurns(recent: readonly TurnPair[]): string {
  if (recent.length === 0) return 'None yet.'
  return recent.map((turn) => `User: ${turn.user}\nSettle: ${turn.settle}`).join('\n\n')
}

function system(prompts: readonly Prompt[], values: Record<string, string>): ChatMessage {
  return { role: 'system', content: fill(prompts.map((p) => p.body).join('\n\n'), values) }
}

function version(prompts: readonly Prompt[]): string {
  return prompts.map((p) => p.tag).join('+')
}

/** The first turn; a starter frame, if picked, goes in the system message as a suggestion. */
export function frameTurnMessages(text: string, nowMs: number, starter?: StarterId): Assembled {
  const turn: Prompt = {
    tag: FRAME_TURN.tag,
    body: [FRAME_TURN.body, ...(starter ? [FRAME_TURN.starter] : []), FRAME_TURN.closing].join(
      '\n\n',
    ),
  }
  const prompts = [SHARED_RULES, turn]
  const values: Record<string, string> = { TODAY: formatToday(nowMs) }
  if (starter) values.STARTER_FRAME = JSON.stringify(starterFrame(starter))
  return {
    messages: [system(prompts, values), { role: 'user', content: text }],
    promptVersion: version(prompts),
  }
}

export interface DecisionTurnInput {
  text: string
  frame: Frame
  state: State
  recent: readonly TurnPair[]
  route: LoggedRoute
}

export function decisionTurnMessages(input: DecisionTurnInput, nowMs: number): Assembled {
  const prompts = [SHARED_RULES, DECISION_TURN]
  return {
    messages: [
      system(prompts, {
        TODAY: formatToday(nowMs),
        ROUTE: input.route.route,
        FRAME_JSON: JSON.stringify(input.frame),
        STATE_JSON: JSON.stringify(stateContext(input.state)),
        RECENT_TURNS: recentTurns(input.recent),
      }),
      { role: 'user', content: input.text },
    ],
    promptVersion: version(prompts),
  }
}

/**
 * The one repair attempt: the failed call's messages, the model's invalid output as the
 * assistant turn, then the repair prompt listing each problem.
 */
export function repairMessages(
  failed: Assembled,
  invalidOutput: string | null,
  errors: readonly string[],
): Assembled {
  return {
    messages: [
      ...failed.messages,
      { role: 'assistant', content: invalidOutput ?? '' },
      {
        role: 'user',
        content: fill(REPAIR.body, { ERRORS: errors.map((error) => `- ${error}`).join('\n') }),
      },
    ],
    promptVersion: `${failed.promptVersion}+${REPAIR.tag}`,
  }
}

export function routerMessages(text: string, ctx: RouteContext): Assembled {
  const values = ctx.no_decision
    ? { TITLE: 'none', OPTIONS: 'none', LAST_SUMMARY: 'none', OPEN_QUESTIONS: 'none' }
    : {
        TITLE: ctx.title,
        OPTIONS: ctx.options.join(', ') || 'none',
        LAST_SUMMARY: ctx.last_summary || 'none',
        OPEN_QUESTIONS: ctx.open_questions.join('; ') || 'none',
      }
  return {
    messages: [system([ROUTER], values), { role: 'user', content: text }],
    promptVersion: ROUTER.tag,
  }
}

export function metaMessages(question: string, state: State): Assembled {
  return {
    messages: [
      system([META_ANSWER], { STATE_JSON: JSON.stringify(stateContext(state)) }),
      { role: 'user', content: question },
    ],
    promptVersion: META_ANSWER.tag,
  }
}
