import { describe, expect, it } from 'vitest'
import { turnProblems } from '@/core/check'
import type { DecisionEntry, DecisionRecord, FrameTurnOutput, LogEntry, State } from '@/core/schema'

const files = import.meta.glob<unknown>('/fixtures/rent-or-buy/expected/*.json', {
  eager: true,
  import: 'default',
})
const log = files['/fixtures/rent-or-buy/expected/log.json'] as LogEntry[]
const stateV2 = files['/fixtures/rent-or-buy/expected/state-v2.json'] as State
const decisions = log.filter((e): e is DecisionEntry => e.kind === 'decision')
const frameTurn = decisions[0]?.output as FrameTurnOutput
const v3Record = decisions[2]?.output.record as DecisionRecord

describe('turnProblems', () => {
  it('passes the fixture frame turn and the v2 → v3 decision turn', () => {
    expect(turnProblems(frameTurn.frame, null, frameTurn.record)).toEqual([])
    expect(turnProblems(stateV2.frame, stateV2.pending_frame_proposal, v3Record)).toEqual([])
  })

  it('lists each failed check with its id and detail', () => {
    const record = structuredClone(v3Record)
    record.matrix[0]!.scores[0]!.score = 6
    record.reply = 'Cut off mid'

    expect(turnProblems(stateV2.frame, null, record)).toEqual([
      'scores_in_range: every score is an integer from 1 to 5',
      'no_truncated_text: cut fields: reply',
    ])
  })

  it('checks inputs against the frame with the auto-applied proposal parts', () => {
    const record = structuredClone(v3Record)
    const input = {
      id: 'hoa_fee',
      label: 'HOA fee',
      type: 'number' as const,
      unit: '₹/month',
      required: false,
    }
    record.inputs = [
      ...record.inputs,
      { id: 'hoa_fee', value: 3000, source: 'user' as const, note: 'From the society.' },
    ]

    expect(turnProblems(stateV2.frame, null, record)).toEqual([
      'inputs_in_frame: unknown inputs: hoa_fee',
    ])

    record.frame_proposal = {
      reason: 'A new running cost.',
      add_inputs: [input],
      add_metrics: [],
      add_gates: [],
      change_weights: [],
    }
    expect(turnProblems(stateV2.frame, null, record)).toEqual([])
  })

  it('checks a held weight change as if applied', () => {
    const record = structuredClone(v3Record)
    const [criterion] = stateV2.frame.criteria
    record.frame_proposal = {
      reason: 'Cost matters more.',
      add_inputs: [],
      add_metrics: [],
      add_gates: [],
      change_weights: [{ criterion_id: criterion!.id, weight: criterion!.weight + 5 }],
    }

    expect(turnProblems(stateV2.frame, null, record)).toEqual([
      expect.stringMatching(/^proposal_valid: /),
    ])
  })
})
