import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { canonical } from '@/core/canonical'
import { appendEntry, replay } from '@/core/replay'
import type { NewEntry } from '@/core/replay'
import type { LogEntry } from '@/core/schema'

// Golden tests (docs/09): replay each fixture's conversation through the engine and compare every
// produced file with fixtures/*/expected/*.json as canonical JSON. A failure means the engine
// disagrees with tools/reference_engine.py; fix the engine, never the expected files.

const FIXTURES = join(import.meta.dirname, '..', '..', 'fixtures')

type Conversation = { decision_id: string; events: NewEntry[] }

const load = (...path: string[]): unknown =>
  JSON.parse(readFileSync(join(FIXTURES, ...path), 'utf8')) as unknown

/**
 * Canonical JSON parsed back: equal to the expected file exactly when the canonical bytes are
 * equal, and Vitest prints a field-by-field diff when they are not.
 */
const asCanonical = (value: unknown): unknown => JSON.parse(canonical(value)) as unknown

async function replayFromEvents({ decision_id, events }: Conversation) {
  const log: LogEntry[] = []
  for (const event of events) log.push(await appendEntry(log, decision_id, event))
  return { log, ...replay(log) }
}

const dirs = readdirSync(FIXTURES, { withFileTypes: true })
  .filter((d) => d.isDirectory())
  .map((d) => d.name)
  .sort()

describe('golden fixtures', () => {
  it('finds both fixture folders', () => {
    expect(dirs).toEqual(expect.arrayContaining(['rent-or-buy', 'rent-or-buy-edits']))
  })

  describe.each(dirs)('%s', (dir) => {
    const expectedFiles = readdirSync(join(FIXTURES, dir, 'expected'))
    const stateFiles = expectedFiles.filter((f) => /^state-v\d+\.json$/.test(f))
    const run = replayFromEvents(load(dir, 'conversation.json') as Conversation)

    it('log.json', async () => {
      const { log } = await run
      expect(asCanonical(log)).toEqual(load(dir, 'expected', 'log.json'))
    })

    it('produces one state per expected state file', async () => {
      const { versions } = await run
      expect(versions.map((s) => `state-v${s.v}.json`).sort()).toEqual([...stateFiles].sort())
    })

    it.each(stateFiles)('%s', async (file) => {
      const { versions } = await run
      const v = Number(/\d+/.exec(file)![0])
      expect(asCanonical(versions[v - 1])).toEqual(load(dir, 'expected', file))
    })

    it('final-state.json', async () => {
      const { state } = await run
      expect(asCanonical(state)).toEqual(load(dir, 'expected', 'final-state.json'))
    })
  })
})
