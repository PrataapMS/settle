import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { appendEntry, type NewEntry } from '@/core/replay'
import type { LogEntry } from '@/core/schema'
import { versionViews } from '@/core/view'
import { conversation } from '@/test/fixtures'
import { SettleDb } from './db'
import { createRepository } from './repo'

// docs/09 and P6.6: 100 decisions of 30 entries each stay fast to list and open.

const DECISIONS = 100
const ENTRIES = 30

/** The edits fixture (15 entries, with rewinds and frame changes) padded with meta turns. */
function thirtyEvents(): NewEntry[] {
  const { events } = conversation('rent-or-buy-edits')
  const padding = Array.from({ length: ENTRIES - events.length }, (_, i) => ({
    kind: 'meta' as const,
    at: `2026-11-03T10:${String(i).padStart(2, '0')}:00+05:30`,
    user_text: '/state',
    route: { route: 'meta' as const, confidence: 0.99, source: 'rule' as const },
  }))
  return [...events, ...padding]
}

const db = new SettleDb(`settle-scale-${crypto.randomUUID()}`)
const repo = createRepository(db)
let sample: LogEntry[] = []

const time = async <T>(work: () => Promise<T> | T): Promise<[T, number]> => {
  const started = performance.now()
  const result = await work()
  return [result, performance.now() - started]
}

beforeAll(async () => {
  const events = thirtyEvents()
  for (let d = 0; d < DECISIONS; d++) {
    await repo.createDecision(`dec_${String(d).padStart(3, '0')}`, events)
  }
  sample = (await repo.loadDecision('dec_050'))!.log
}, 120_000)

afterAll(async () => {
  await db.delete()
})

describe(`${DECISIONS} decisions × ${ENTRIES} entries`, () => {
  it('stores every entry', async () => {
    expect(sample).toHaveLength(ENTRIES)
    expect(await db.log.count()).toBe(DECISIONS * ENTRIES)
  })

  it('lists all decisions quickly', async () => {
    const [rows, ms] = await time(() => repo.listDecisions())
    expect(rows).toHaveLength(DECISIONS)
    expect(ms).toBeLessThan(500)
  })

  it('opens a decision from its cached state quickly', async () => {
    const [loaded, ms] = await time(() => repo.loadDecision('dec_099'))
    expect(loaded?.log).toHaveLength(ENTRIES)
    expect(ms).toBeLessThan(200)
  })

  it('builds every version view of a 30-entry log quickly', async () => {
    const [views, ms] = await time(() => versionViews(sample))
    expect(views.length).toBeGreaterThan(5)
    expect(ms).toBeLessThan(100)
  })

  it('appends a turn to a long log quickly', async () => {
    const log = (await repo.loadDecision('dec_000'))!.log
    const event: NewEntry = {
      kind: 'meta',
      at: '2026-11-04T10:00:00+05:30',
      user_text: '/assumptions',
      route: { route: 'meta', confidence: 0.99, source: 'rule' },
    }
    const [state, ms] = await time(() => repo.appendEntry('dec_000', event))
    expect(state.log_head).toBe((await appendEntry(log, 'dec_000', event)).hash)
    expect(ms).toBeLessThan(300)
  })
})
