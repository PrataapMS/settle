import { describe, expect, it } from 'vitest'
import { invariants } from '@/core/invariants'
import type { DecisionRecord, FrameDraft, FrameProposal, LogEntry, State } from '@/core/schema'

const states = import.meta.glob<State>('/fixtures/*/expected/state-v*.json', {
  eager: true,
  import: 'default',
})
const logs = import.meta.glob<LogEntry[]>('/fixtures/*/expected/log.json', {
  eager: true,
  import: 'default',
})

/** Each version of both fixtures with the record it was computed from. */
function versions(): { name: string; state: State; record: DecisionRecord }[] {
  const out = []
  for (const [path, log] of Object.entries(logs)) {
    const fixture = path.split('/')[2]!
    let v = 0
    let record: DecisionRecord | undefined
    for (const entry of log) {
      if (entry.kind === 'decision') record = entry.output.record
      if (!['decision', 'frame_accept', 'frame_edit', 'rewind'].includes(entry.kind)) continue
      v++
      if (entry.kind === 'rewind') continue
      const state = states[`/fixtures/${fixture}/expected/state-v${v}.json`]!
      out.push({ name: `${fixture} v${v} (${entry.kind})`, state, record: record! })
    }
  }
  return out
}

describe('fixture turns', () => {
  it.each(versions().map((x) => [x.name, x] as const))(
    '%s passes every check, with the reference details',
    (_name, { state, record }) => {
      const held = state.cause === 'decision' ? state.pending_frame_proposal : null
      const results = invariants(state.frame, record, held)
      expect(results).toEqual(state.invariants)
      expect(results.every((r) => r.ok)).toBe(true)
    },
  )
})

const main = states['/fixtures/rent-or-buy/expected/state-v3.json']!
const mainLog = logs['/fixtures/rent-or-buy/expected/log.json']!
const mainRecord = mainLog.filter((e) => e.kind === 'decision').at(-1)!.output.record

/** Runs the checks after a change to the v3 frame and record; returns the failing ids. */
function failing(
  change: (frame: FrameDraft, record: DecisionRecord) => void,
  held: FrameProposal | null = null,
): Record<string, string> {
  const frame = structuredClone(main.frame)
  const record = structuredClone(mainRecord)
  change(frame, record)
  return Object.fromEntries(
    invariants(frame, record, held)
      .filter((r) => !r.ok)
      .map((r) => [r.id, r.detail]),
  )
}

describe('each check fails on its own case', () => {
  it('weights_sum_100', () => {
    expect(failing((f) => void (f.criteria[0]!.weight += 5))).toMatchObject({
      weights_sum_100: 'weights sum to 105',
    })
  })

  it('scores_in_range', () => {
    expect(failing((_f, r) => void (r.matrix[0]!.scores[0]!.score = 7))).toHaveProperty(
      'scores_in_range',
    )
    expect(failing((_f, r) => void (r.matrix[0]!.scores[0]!.score = 2.5))).toHaveProperty(
      'scores_in_range',
    )
  })

  it('matrix_complete', () => {
    expect(failing((_f, r) => void r.matrix.pop())).toHaveProperty('matrix_complete')
    expect(failing((_f, r) => void r.matrix[0]!.scores.pop())).toHaveProperty('matrix_complete')
    expect(failing((_f, r) => void r.matrix.push(r.matrix[0]!))).toHaveProperty('matrix_complete')
  })

  it('inputs_in_frame', () => {
    expect(
      failing((_f, r) => void r.inputs.push({ id: 'ghost', value: 1, source: 'user', note: '' })),
    ).toEqual({ inputs_in_frame: 'unknown inputs: ghost' })
  })

  it('input_types_match: a string value for a number input', () => {
    expect(
      failing(
        (_f, r) =>
          void r.inputs.push({
            id: 'purchase_price',
            value: '1.1 Cr',
            source: 'user',
            note: '',
          }),
      ),
    ).toEqual({ input_types_match: 'wrong value type for: purchase_price' })
  })

  it('input_types_match: booleans, text and non-finite numbers', () => {
    const value =
      (id: string, v: number | boolean | string) => (_f: FrameDraft, r: DecisionRecord) =>
        void r.inputs.push({ id, value: v, source: 'user', note: '' })
    expect(failing(value('down_payment_covered', 'yes'))).toHaveProperty('input_types_match')
    expect(failing(value('stay_years', true))).toHaveProperty('input_types_match')
    expect(failing(value('stay_years', Number.NaN))).toHaveProperty('input_types_match')
    expect(failing(value('down_payment_covered', true))).toEqual({})
  })

  it('option_refs_valid', () => {
    const condition =
      (effect: 'favours_option' | 'reduces_confidence', option: string | null) =>
      (_f: FrameDraft, r: DecisionRecord) =>
        void r.falsifiability.break_conditions.push({ event: 'x', effect, option_id: option })
    expect(failing(condition('favours_option', null))).toHaveProperty('option_refs_valid')
    expect(failing(condition('reduces_confidence', 'lease'))).toHaveProperty('option_refs_valid')
    expect(failing(condition('reduces_confidence', null))).toEqual({})
  })

  it('scores_0_100', () => {
    expect(failing((_f, r) => void (r.scores.risk = 101))).toHaveProperty('scores_0_100')
    expect(failing((_f, r) => void (r.scores.confidence = 40.5))).toHaveProperty('scores_0_100')
  })

  it('no_truncated_text', () => {
    expect(
      failing((_f, r) => {
        r.reply = 'Buying looks affordable but'
        r.direction = 'Hold off for now ' // trailing space alone is fine; no punctuation is not
      }),
    ).toEqual({ no_truncated_text: 'cut fields: reply, direction' })
    expect(failing((_f, r) => void (r.claim = 'It holds (for now) '))).toEqual({})
  })

  it('frame_valid', () => {
    expect(failing((f) => void (f.gates[0]!.id = 'afford'))).toMatchObject({
      frame_valid: 'gate afford: id must start with g_',
    })
  })

  it('proposal_valid: a held weight change that sums to 115', () => {
    const held: FrameProposal = {
      reason: 'More weight on flexibility.',
      add_inputs: [],
      add_metrics: [],
      add_gates: [],
      change_weights: [
        { criterion_id: main.frame.criteria[0]!.id, weight: main.frame.criteria[0]!.weight + 15 },
      ],
    }
    expect(failing(() => undefined, held)).toEqual({
      proposal_valid: 'criteria weights sum to 115, not 100',
    })
  })
})
