import { createMockScript, type MockScript, type ScriptedConversation } from '@/core/mock'

// LLM_MODE=mock (`pnpm dev:mock`, development only): answers from the rent-or-buy fixture, so
// the app runs end to end with no keys and no model calls. Loaded only in mock mode.

let script: Promise<MockScript> | null = null

export function mockScript(): Promise<MockScript> {
  script ??= import('../../fixtures/rent-or-buy/conversation.json').then((module) =>
    createMockScript(module.default as unknown as ScriptedConversation),
  )
  return script
}
