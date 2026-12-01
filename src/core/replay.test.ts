import { describe, expect, it } from 'vitest'
import { appendEntry, checkAt, replay, ReplayError, verifyChain } from '@/core/replay'
import type { NewEntry } from '@/core/replay'
import type { LogEntry, State } from '@/core/schema'

type Conversation = { decision_id: string; events: NewEntry[] }

const conversations = import.meta.glob<Conversation>('/fixtures/*/conversation.json', {
  eager: true,
  import: 'default',
})
const files = import.meta.glob<unknown>('/fixtures/*/expected/*.json', {
  eager: true,
  import: 'default',
})

const FIXTURES = ['rent-or-buy', 'rent-or-buy-edits'] as const

function conversation(fixture: string): Conversation {
  return conversations[`/fixtures/${fixture}/conversation.json`]!
}
function expectedLog(fixture: string): LogEntry[] {
  return files[`/fixtures/${fixture}/expected/log.json`] as LogEntry[]
}
function expectedState(fixture: string, name: string): State {
  return files[`/fixtures/${fixture}/expected/${name}.json`] as State
}

async function build(decisionId: string, events: readonly NewEntry[]): Promise<LogEntry[]> {
  let log: LogEntry[] = []
  for (const event of events) log = [...log, await appendEntry(log, decisionId, event)]
  return log
}

describe('appendEntry', () => {
  it.each(FIXTURES)('rebuilds %s log.json from its conversation', async (fixture) => {
    const { decision_id, events } = conversation(fixture)
    expect(await build(decision_id, events)).toEqual(expectedLog(fixture))
  })

  it('does not change the log it is given', async () => {
    const { decision_id, events } = conversation('rent-or-buy')
    const log = await build(decision_id, events.slice(0, 2))
    const copy = structuredClone(log)
    await appendEntry(log, decision_id, events[2]!)
    expect(log).toEqual(copy)
  })
})

describe('replay', () => {
  it.each(FIXTURES)('reproduces every state of %s', (fixture) => {
    const { versions, state } = replay(expectedLog(fixture))
    versions.forEach((s, i) => expect(s).toEqual(expectedState(fixture, `state-v${i + 1}`)))
    expect(state).toEqual(expectedState(fixture, 'final-state'))
  })

  it('creates the expected number of versions', () => {
    expect(replay(expectedLog('rent-or-buy')).versions).toHaveLength(3)
    expect(replay(expectedLog('rent-or-buy-edits')).versions).toHaveLength(10)
  })

  it('does not change the log', () => {
    const log = structuredClone(expectedLog('rent-or-buy-edits'))
    replay(log)
    expect(log).toEqual(expectedLog('rent-or-buy-edits'))
  })

  async function refused(fixture: string, extra: NewEntry): Promise<ReplayError> {
    const log = expectedLog(fixture)
    const next = await appendEntry(log, log[0]!.decision_id, extra)
    try {
      replay([...log, next])
    } catch (e) {
      if (e instanceof ReplayError) return e
      throw e
    }
    throw new Error('replay accepted the entry')
  }

  it('refuses a rewind to a superseded version', async () => {
    const e = await refused('rent-or-buy-edits', {
      kind: 'rewind',
      at: '2026-11-01T09:00:00+05:30',
      to_v: 3,
    })
    expect(e.seq).toBe(15)
    expect(e.message).toMatch('cannot rewind to a superseded version')
  })

  it('refuses a rewind to the current or a future version', async () => {
    const e = await refused('rent-or-buy', {
      kind: 'rewind',
      at: '2026-11-01T09:00:00+05:30',
      to_v: 3,
    })
    expect(e.message).toMatch('rewind target must be an earlier version')
  })

  it('refuses frame_edit while a proposal is pending', async () => {
    const e = await refused('rent-or-buy-edits', {
      kind: 'frame_edit',
      at: '2026-11-01T09:00:00+05:30',
      changes: { weights: [] },
    })
    expect(e.message).toMatch('accept or dismiss it first')
  })

  it('refuses frame_accept and frame_dismiss with nothing pending', async () => {
    const at = '2026-11-01T09:00:00+05:30'
    expect((await refused('rent-or-buy', { kind: 'frame_accept', at })).message).toMatch(
      'frame_accept without a pending proposal',
    )
    expect((await refused('rent-or-buy', { kind: 'frame_dismiss', at })).message).toMatch(
      'frame_dismiss without a pending proposal',
    )
  })

  it('refuses a grade for an unknown prediction', async () => {
    const e = await refused('rent-or-buy', {
      kind: 'grade',
      at: '2026-11-01T09:00:00+05:30',
      prediction_id: 'p9',
      status: 'held',
    })
    expect(e.message).toMatch('unknown prediction')
  })

  it('refuses a decision that fails an invariant', async () => {
    const log = expectedLog('rent-or-buy')
    const last = log.filter((e) => e.kind === 'decision').at(-1)!
    const { kind, at, user_text, route, model, prompt_version, output } = structuredClone(last)
    output.record.matrix.pop()
    const e = await refused('rent-or-buy', {
      kind,
      at,
      user_text,
      route,
      model,
      prompt_version,
      output,
    })
    expect(e.message).toMatch('matrix_complete')
  })

  it('refuses a log that does not start with a decision', async () => {
    const first = await appendEntry([], 'dec_x', {
      kind: 'meta',
      at: '2026-11-01T09:00:00+05:30',
      user_text: '/state',
      route: { route: 'meta', confidence: 1, source: 'rule' },
    })
    expect(() => replay([first])).toThrow('meta before the first decision')
    expect(() => replay([])).toThrow('empty log')
  })

  it('refuses entries out of order', () => {
    const log = expectedLog('rent-or-buy')
    expect(() => replay([log[0]!, log[2]!])).toThrow(ReplayError)
  })
})

describe('verifyChain', () => {
  it.each(FIXTURES)('accepts %s', async (fixture) => {
    expect(await verifyChain(expectedLog(fixture))).toBeNull()
  })

  it('finds a one-character change at its seq', async () => {
    const log = structuredClone(expectedLog('rent-or-buy-edits'))
    const entry = log[6]!
    if (entry.kind !== 'frame_dismiss') throw new Error('fixture changed')
    entry.at = entry.at.replace('1', '2')
    expect(await verifyChain(log)).toBe(7)
  })

  it('finds a change inside a model output', async () => {
    const log = structuredClone(expectedLog('rent-or-buy'))
    const entry = log[3]!
    if (entry.kind !== 'decision') throw new Error('fixture changed')
    entry.output.record.reply = entry.output.record.reply.replace('a', 'b')
    expect(await verifyChain(log)).toBe(4)
  })

  it('finds a removed entry at the first position that no longer chains', async () => {
    const log = expectedLog('rent-or-buy')
    expect(await verifyChain([...log.slice(0, 2), ...log.slice(3)])).toBe(3)
  })
})

describe('checkAt', () => {
  it('adds hours and writes UTC without milliseconds', () => {
    expect(checkAt('2026-10-30T10:12:00+05:30', 72)).toBe('2026-11-02T04:42:00Z')
    expect(checkAt('2026-10-30T23:59:59-08:00', 24)).toBe('2026-11-01T07:59:59Z')
  })
})
