import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ReplayError } from '@/core/replay'
import type { State } from '@/core/schema'
import { conversation } from '@/test/fixtures'
import { SettleDb } from './db'
import { createRepository, type Repository } from './repo'

const FIXTURE = 'rent-or-buy-edits'
// What a rewind changes against the version it restores (docs/04, Rewind).
const REWIND_FIELDS = [
  'v',
  'cause',
  'base_v',
  'superseded',
  'updated_at',
  'log_head',
  'predictions',
  'calibration',
  'system_confidence',
  'deltas',
] as const

let db: SettleDb
let repo: Repository
const versions: State[] = []

beforeEach(async () => {
  db = new SettleDb(`settle-test-${crypto.randomUUID()}`)
  repo = createRepository(db)
  versions.length = 0
  // Drive the fixture through the repository, using `rewind` for its rewind entries.
  const { decision_id, events } = conversation(FIXTURE)
  const [first, ...rest] = events
  versions.push(await repo.createDecision(decision_id, [first!]))
  for (const event of rest) {
    const state =
      event.kind === 'rewind'
        ? await repo.rewind(decision_id, event.to_v, event.at)
        : await repo.appendEntry(decision_id, event)
    if (state.v > versions.length) versions.push(state)
  }
})

afterEach(async () => {
  await db.delete()
})

const without = (state: State) => {
  const copy: Partial<State> = structuredClone(state)
  for (const field of REWIND_FIELDS) delete copy[field]
  return copy
}

describe('rewind', () => {
  it('restores v2 as v5', () => {
    const [v2, v5] = [versions[1]!, versions[4]!]

    expect(v5).toMatchObject({ v: 5, cause: 'rewind', base_v: 2, superseded: [3, 4] })
    expect(without(v5)).toEqual(without(v2))
  })

  it('supersedes 3, 4, 7, 8 and 9 after the second rewind and brings the proposal back', () => {
    const v10 = versions[9]!

    expect(v10.superseded).toEqual([3, 4, 7, 8, 9])
    expect(v10.pending_frame_proposal).not.toBeNull()
    expect(v10.pending_frame_proposal).toEqual(versions[5]!.pending_frame_proposal)
  })

  it('refuses a superseded version and stores nothing', async () => {
    const id = conversation(FIXTURE).decision_id
    const before = await repo.loadDecision(id)

    await expect(repo.rewind(id, 3, '2026-10-30T12:00:00+05:30')).rejects.toThrow(
      new ReplayError(before!.log.length + 1, 'cannot rewind to a superseded version'),
    )
    expect(await repo.loadDecision(id)).toEqual(before)
  })

  it('lets the next decision build on the restored version', async () => {
    const { decision_id, events } = conversation(FIXTURE)
    // The fixture's turn after its first rewind is a decision on top of v5.
    const firstRewind = events.findIndex((e) => e.kind === 'rewind')
    expect(events[firstRewind + 1]?.kind).toBe('decision')
    expect(versions[5]).toMatchObject({ v: 6, cause: 'decision' })
    expect((await repo.loadDecision(decision_id))?.state.v).toBe(10)
  })
})

describe('checklist ticks', () => {
  it('ticks and unticks per decision, version and item', async () => {
    const id = conversation(FIXTURE).decision_id

    expect(await repo.toggleCheck(id, 2, 1)).toBe(true)
    expect(await repo.toggleCheck(id, 2, 0)).toBe(true)
    expect(await repo.toggleCheck(id, 3, 0)).toBe(true)
    expect(await repo.checkedItems(id, 2)).toEqual([0, 1])

    expect(await repo.toggleCheck(id, 2, 1)).toBe(false)
    expect(await repo.checkedItems(id, 2)).toEqual([0])
    expect(await repo.checkedItems(id, 3)).toEqual([0])
    expect(await repo.checkedItems('dec_other', 2)).toEqual([])
  })
})
