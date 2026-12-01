import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ReplayError, type NewEntry } from '@/core/replay'
import type { LogEntry, State } from '@/core/schema'
import { SettleDb } from './db'
import { ConflictError, createRepository, type Repository } from './repo'

type Conversation = { decision_id: string; events: NewEntry[] }

const conversations = import.meta.glob<Conversation>('/fixtures/*/conversation.json', {
  eager: true,
  import: 'default',
})
const expected = import.meta.glob<unknown>('/fixtures/*/expected/{log,final-state}.json', {
  eager: true,
  import: 'default',
})

const FIXTURES = ['rent-or-buy', 'rent-or-buy-edits'] as const
const conversation = (fixture: string) => conversations[`/fixtures/${fixture}/conversation.json`]!
const expectedLog = (fixture: string) =>
  expected[`/fixtures/${fixture}/expected/log.json`] as LogEntry[]
const expectedFinal = (fixture: string) =>
  expected[`/fixtures/${fixture}/expected/final-state.json`] as State

let db: SettleDb
let repo: Repository

beforeEach(() => {
  db = new SettleDb(`settle-test-${crypto.randomUUID()}`)
  repo = createRepository(db)
})

afterEach(async () => {
  await db.delete()
})

/** Stores a fixture through the repository, one entry at a time, as the app would. */
async function store(fixture: string, count?: number): Promise<string> {
  const { decision_id, events } = conversation(fixture)
  const [first, ...rest] = events.slice(0, count)
  await repo.createDecision(decision_id, [first!])
  for (const event of rest) await repo.appendEntry(decision_id, event)
  return decision_id
}

describe('repository', () => {
  it.each(FIXTURES)('stores %s and reproduces its log and final state', async (fixture) => {
    const id = await store(fixture)

    const loaded = await repo.loadDecision(id)
    expect(loaded?.log).toEqual(expectedLog(fixture))
    expect(loaded?.state).toEqual(expectedFinal(fixture))
    expect(loaded?.row).toMatchObject({ id, title: expectedFinal(fixture).title, archived: false })
  })

  it('creates a decision from several entries in one step', async () => {
    const { decision_id, events } = conversation('rent-or-buy-edits')
    const firstFour = events.slice(0, 4)
    expect(firstFour.at(-1)?.kind).toBe('frame_edit')

    const state = await repo.createDecision(decision_id, firstFour)

    expect(state.v).toBe(4)
    expect((await repo.loadDecision(decision_id))?.log).toEqual(
      expectedLog('rent-or-buy-edits').slice(0, 4),
    )
  })

  it('refuses a second decision with the same id', async () => {
    const id = await store('rent-or-buy', 1)
    const { events } = conversation('rent-or-buy')

    await expect(repo.createDecision(id, [events[0]!])).rejects.toBeInstanceOf(ConflictError)
  })

  it('writes nothing when the engine refuses an entry', async () => {
    const id = await store('rent-or-buy', 1)
    const before = await repo.loadDecision(id)

    // Rewinding to a version that doesn't exist is refused by replay.
    await expect(
      repo.appendEntry(id, { kind: 'rewind', at: '2026-10-30T11:00:00+05:30', to_v: 9 }),
    ).rejects.toBeInstanceOf(ReplayError)

    expect(await repo.loadDecision(id)).toEqual(before)
  })

  it('refuses an append when another write moved the chain head', async () => {
    const id = await store('rent-or-buy', 1)
    const { events } = conversation('rent-or-buy')

    const results = await Promise.allSettled([
      repo.appendEntry(id, events[1]!),
      repo.appendEntry(id, events[1]!),
    ])

    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected'])
    const rejected = results.find((r) => r.status === 'rejected')
    expect(rejected?.reason).toBeInstanceOf(ConflictError)
    expect((await repo.loadDecision(id))?.log).toHaveLength(2)
  })

  it('rebuilds a cached state that is behind the log', async () => {
    const id = await store('rent-or-buy')
    const stale = (await repo.loadDecision(id))!.state
    await db.decisions.update(id, { state: { ...stale, log_head: 'stale', v: 1 } })

    const loaded = await repo.loadDecision(id)

    expect(loaded?.state).toEqual(expectedFinal('rent-or-buy'))
    expect((await db.decisions.get(id))?.state).toEqual(expectedFinal('rent-or-buy'))
  })

  it('rebuilds a cached state that is not a valid state', async () => {
    const id = await store('rent-or-buy')
    await db.decisions.update(id, { state: { broken: true } as unknown as State })

    expect((await repo.loadDecision(id))?.state).toEqual(expectedFinal('rent-or-buy'))
  })

  it('returns null for an unknown decision', async () => {
    expect(await repo.loadDecision('dec_missing')).toBeNull()
  })

  it('lists decisions with the most recently updated first', async () => {
    const older = await store('rent-or-buy-edits', 1)
    const newer = await store('rent-or-buy', 2)
    await db.decisions.update(older, { updated_at: 0 })

    expect((await repo.listDecisions()).map((row) => row.id)).toEqual([newer, older])
  })

  it('deletes a decision with its log, ticks and telemetry, leaving others', async () => {
    const id = await store('rent-or-buy')
    const other = await store('rent-or-buy-edits', 1)
    for (const decision_id of [id, other]) {
      await db.checks.add({ decision_id, v: 1, i: 0 })
      await db.telemetry.add({
        decision_id,
        at: 0,
        model: 'm',
        prompt_tokens: 1,
        completion_tokens: 1,
        cost: 0,
        latency_ms: 1,
      })
    }

    await repo.deleteDecision(id)

    expect(await repo.loadDecision(id)).toBeNull()
    expect(await db.log.where('decision_id').equals(id).count()).toBe(0)
    expect(await db.checks.toArray()).toEqual([{ decision_id: other, v: 1, i: 0 }])
    expect(await db.telemetry.where('decision_id').equals(id).count()).toBe(0)
    expect(await repo.loadDecision(other)).not.toBeNull()
  })
})
