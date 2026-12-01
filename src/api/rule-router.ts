import type { LoggedRoute } from '@/core/schema'

// `/commands`, routed in the browser with no network call (docs/02, step B1).

export const META_COMMANDS = [
  'transparency',
  'assumptions',
  'clearance',
  'changes',
  'state',
] as const
export type MetaCommand = (typeof META_COMMANDS)[number]

export type RuleResult =
  { kind: 'meta'; command: MetaCommand; route: LoggedRoute } | { kind: 'rewind'; toV: number }

const RULE_META: LoggedRoute = { route: 'meta', confidence: 0.99, source: 'rule' }

/** A known command, or null so the message goes to the model router. */
export function ruleRouter(text: string): RuleResult | null {
  const [head = '', ...rest] = text.trim().toLowerCase().split(/\s+/)
  const command = head.slice(1)
  if (command === 'rewind') {
    const match = /^v?(\d+)$/.exec(rest[0] ?? '')
    return match && rest.length === 1 ? { kind: 'rewind', toV: Number(match[1]) } : null
  }
  if (rest.length === 0 && (META_COMMANDS as readonly string[]).includes(command)) {
    return { kind: 'meta', command: command as MetaCommand, route: RULE_META }
  }
  return null
}
