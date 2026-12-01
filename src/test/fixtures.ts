import type { NewEntry } from '@/core/replay'
import type { LogEntry, State } from '@/core/schema'
import type { Repository } from '@/store/repo'

// The golden fixtures (fixtures/*/), for tests that drive them through the app's layers.

export type Conversation = { decision_id: string; title: string; events: NewEntry[] }

const conversations = import.meta.glob<Conversation>('/fixtures/*/conversation.json', {
  eager: true,
  import: 'default',
})
const expected = import.meta.glob<unknown>('/fixtures/*/expected/{log,final-state}.json', {
  eager: true,
  import: 'default',
})

export const FIXTURES = ['rent-or-buy', 'rent-or-buy-edits'] as const
export type Fixture = (typeof FIXTURES)[number]

export const conversation = (fixture: Fixture) =>
  conversations[`/fixtures/${fixture}/conversation.json`]!
export const expectedLog = (fixture: Fixture) =>
  expected[`/fixtures/${fixture}/expected/log.json`] as LogEntry[]
export const expectedFinal = (fixture: Fixture) =>
  expected[`/fixtures/${fixture}/expected/final-state.json`] as State

/** Stores a fixture through the repository, one entry at a time, as the app would. */
export async function storeFixture(
  repo: Repository,
  fixture: Fixture,
  count?: number,
): Promise<string> {
  const { decision_id, events } = conversation(fixture)
  const [first, ...rest] = events.slice(0, count)
  await repo.createDecision(decision_id, [first!])
  for (const event of rest) await repo.appendEntry(decision_id, event)
  return decision_id
}
