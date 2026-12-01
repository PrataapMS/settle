import { describe, expect, it } from 'vitest'
import { splitProposal } from '@/core/frame'
import type { DecisionRecord, LogEntry, State } from '@/core/schema'
import { calibration, computeState, REPLAY_FIELDS } from '@/core/state'

const states = import.meta.glob<State>('/fixtures/*/expected/state-v*.json', {
  eager: true,
  import: 'default',
})
const logs = import.meta.glob<LogEntry[]>('/fixtures/*/expected/log.json', {
  eager: true,
  import: 'default',
})

function expected(fixture: string, v: number): State {
  const s = states[`/fixtures/${fixture}/expected/state-v${v}.json`]
  if (!s) throw new Error(`missing ${fixture} v${v}`)
  return s
}

function withoutReplayFields(state: State): Partial<State> {
  const copy: Partial<State> = { ...state }
  for (const field of REPLAY_FIELDS) delete copy[field]
  return copy
}

type Case = { fixture: string; v: number; entry: LogEntry; record: DecisionRecord }

/** Every version created by a decision, frame_accept or frame_edit entry, with its last record. */
function cases(): Case[] {
  const out: Case[] = []
  for (const [path, log] of Object.entries(logs)) {
    const fixture = path.split('/')[2]!
    let v = 0
    let record: DecisionRecord | undefined
    for (const entry of log) {
      if (entry.kind === 'decision') record = entry.output.record
      if (['decision', 'frame_accept', 'frame_edit', 'rewind'].includes(entry.kind)) v++
      if (!['decision', 'frame_accept', 'frame_edit'].includes(entry.kind)) continue
      out.push({ fixture, v, entry, record: record! })
    }
  }
  return out
}

describe('computeState', () => {
  const all = cases()

  it('covers the main fixture and the edits fixture', () => {
    expect(all.filter((c) => c.fixture === 'rent-or-buy').map((c) => c.v)).toEqual([1, 2, 3])
    expect(all.filter((c) => c.fixture === 'rent-or-buy-edits').map((c) => c.v)).toEqual([
      1, 2, 3, 4, 6, 7, 8, 9,
    ])
  })

  it.each(all.map((c) => [`${c.fixture} v${c.v} (${c.entry.kind})`, c] as const))(
    '%s matches the reference engine',
    (_name, { fixture, v, entry, record }) => {
      const want = expected(fixture, v)
      const prev = v > 1 ? expected(fixture, v - 1) : null
      let newGateIds: string[] = []
      if (entry.kind === 'decision' && record.frame_proposal) {
        newGateIds = splitProposal(record.frame_proposal).auto?.add_gates.map((g) => g.id) ?? []
      } else if (entry.kind === 'frame_accept') {
        newGateIds = prev!.pending_frame_proposal!.add_gates.map((g) => g.id)
      }
      const got = computeState({
        frame: want.frame,
        inputs: want.inputs,
        record,
        prev,
        v,
        at: entry.at,
        predictions: want.predictions,
        newGateIds: new Set(newGateIds),
        cause:
          entry.kind === 'decision' ? 'decision' : (entry.kind as 'frame_accept' | 'frame_edit'),
      })
      expect(got).toEqual(withoutReplayFields(want))
    },
  )
})

describe('calibration', () => {
  it('counts graded predictions', () => {
    const p = (status: 'open' | 'held' | 'missed') => ({
      id: 'p1',
      made_in: 1,
      text: 'x',
      check_at: '2026-11-02T04:42:00Z',
      status,
    })
    expect(calibration([p('open')])).toEqual({ resolved: 0, held: 0, missed: 0, graded_by: 'none' })
    expect(calibration([p('held'), p('missed'), p('held'), p('open')])).toEqual({
      resolved: 3,
      held: 2,
      missed: 1,
      graded_by: 'user',
    })
  })
})
