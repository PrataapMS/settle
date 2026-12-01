import { createMockScript, type ScriptedConversation } from '@/core/mock'
import type { Gateway } from './client'

/** A Gateway answering from a fixture conversation, for tests and the no-network demo. */
export function createMockGateway(conversation: ScriptedConversation): Gateway {
  const script = createMockScript(conversation)
  return {
    config: () =>
      Promise.resolve({
        turnstile_site_key: 'mock',
        models: [{ id: 'mock/settle-demo', label: 'Demo model' }],
        jev_available: false,
        limits: { session_daily_calls: 1000, session_daily_usd: 1 },
      }),
    usage: () =>
      Promise.resolve({
        calls_left: 1000,
        calls_limit: 1000,
        budget_left_usd: 1,
        resets_at: '2099-01-01T00:00:00.000Z',
      }),
    route: (text, ctx) => Promise.resolve(script.route(text, ctx)),
    frameTurn: (text) => Promise.resolve(script.frameTurn(text)),
    decisionTurn: (text, _frame, state) => Promise.resolve(script.decisionTurn(text, state)),
    meta: (question) => Promise.resolve(script.meta(question)),
  }
}
