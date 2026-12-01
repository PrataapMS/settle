import { describe, expect, it } from 'vitest'
import { applyFrameEdit, applyProposal, splitProposal, validateFrame } from '@/core/frame'
import type {
  DecisionEntry,
  FrameDraft,
  FrameEditEntry,
  FrameProposal,
  LogEntry,
  State,
} from '@/core/schema'

const states = import.meta.glob<State>('/fixtures/*/expected/state-v*.json', {
  eager: true,
  import: 'default',
})
const logs = import.meta.glob<LogEntry[]>('/fixtures/*/expected/log.json', {
  eager: true,
  import: 'default',
})

function state(fixture: string, v: number): State {
  const s = states[`/fixtures/${fixture}/expected/state-v${v}.json`]
  if (!s) throw new Error(`missing ${fixture} v${v}`)
  return s
}

function withoutVersion({ frame_version: _, ...draft }: State['frame']): FrameDraft {
  return draft
}

/** A valid frame: the main fixture's v3 frame, after its auto-applied proposal. */
const base = (): FrameDraft => structuredClone(withoutVersion(state('rent-or-buy', 3).frame))

function errorsAfter(change: (f: FrameDraft) => void): string[] {
  const frame = base()
  change(frame)
  return validateFrame(frame)
}

describe('validateFrame', () => {
  it('accepts every fixture frame', () => {
    for (const s of Object.values(states)) expect(validateFrame(s.frame)).toEqual([])
  })

  it('needs 2 to 5 options with unique ids', () => {
    expect(errorsAfter((f) => void (f.options = f.options.slice(0, 1)))).toContain(
      '1 options; need 2 to 5',
    )
    expect(
      errorsAfter((f) => void (f.options = [...f.options, ...f.options, ...f.options])),
    ).toContain('6 options; need 2 to 5')
    expect(errorsAfter((f) => void (f.options[1]!.id = f.options[0]!.id))).toContain(
      'duplicate option id',
    )
  })

  it('needs 3 to 7 criteria with unique ids', () => {
    expect(errorsAfter((f) => void (f.criteria = f.criteria.slice(0, 2)))).toContain(
      '2 criteria; need 3 to 7',
    )
    expect(errorsAfter((f) => void (f.criteria[1]!.id = f.criteria[0]!.id))).toContain(
      'duplicate criterion id',
    )
  })

  it('needs non-negative integer weights summing to 100', () => {
    const shift = (a: number, b: number) => (f: FrameDraft) => {
      f.criteria[0]!.weight += a
      f.criteria[1]!.weight += b
    }
    expect(errorsAfter(shift(0.5, -0.5))).toContain('weights must be non-negative integers')
    expect(
      errorsAfter((f) => {
        f.criteria[1]!.weight += f.criteria[0]!.weight + 1
        f.criteria[0]!.weight = -1
      }),
    ).toContain('weights must be non-negative integers')
    expect(errorsAfter(shift(15, 0))).toContain('criteria weights sum to 115, not 100')
  })

  it('needs input and metric ids unique together', () => {
    expect(errorsAfter((f) => void (f.metrics[0]!.id = f.inputs[0]!.id))).toContain(
      'duplicate input or metric id',
    )
  })

  it('checks every metric expression', () => {
    const metric = (expr: string) => (f: FrameDraft) =>
      void f.metrics.push({ id: 'm_test', label: 'Test', unit: '', expr })
    expect(errorsAfter(metric('stay_years +'))).toContain('metric m_test: parse error at token 3')
    expect(errorsAfter(metric('sqrt(stay_years)'))).toContain(
      'metric m_test: unknown function sqrt',
    )
    expect(errorsAfter(metric('down_payment_covered * 2'))).toContain(
      'metric m_test uses non-numeric input down_payment_covered',
    )
    expect(errorsAfter(metric('mystery + 1'))).toContain(
      'metric m_test: unknown identifier mystery',
    )
  })

  it('allows only earlier metrics in an expression', () => {
    expect(
      errorsAfter((f) => {
        f.metrics[0]!.expr = `${f.metrics[1]!.id} + 1`
      }),
    ).toContain(`metric ${base().metrics[0]!.id}: unknown identifier ${base().metrics[1]!.id}`)
  })

  it('checks gates', () => {
    const gate = (change: (g: FrameDraft['gates'][number]) => void) => (f: FrameDraft) =>
      change(f.gates[0]!)
    const id = base().gates[0]!.id
    expect(errorsAfter((f) => void (f.gates[1]!.id = id))).toContain('duplicate gate id')
    expect(errorsAfter(gate((g) => void (g.id = 'afford')))).toContain(
      'gate afford: id must start with g_',
    )
    expect(errorsAfter(gate((g) => void (g.subject = 'down_payment_covered')))).toContain(
      `gate ${id}: subject down_payment_covered is not a numeric input or metric`,
    )
    expect(errorsAfter(gate((g) => void (g.op = '!=' as '==')))).toContain(
      `gate ${id}: op != not allowed`,
    )
    expect(errorsAfter(gate((g) => void (g.threshold = '35%' as unknown as number)))).toContain(
      `gate ${id}: threshold must be a number`,
    )
    expect(errorsAfter(gate((g) => void (g.depends_on = ['ghost'])))).toContain(
      `gate ${id}: depends_on unknown input ghost`,
    )
  })
})

const PROPOSAL: FrameProposal = {
  reason: 'Track growth.',
  add_inputs: [{ id: 'growth', label: 'Growth', type: 'number', unit: '%', required: false }],
  add_metrics: [{ id: 'growth_x2', label: 'Double', unit: '%', expr: 'growth * 2' }],
  add_gates: [
    {
      id: 'g_growth',
      label: 'Growth',
      subject: 'growth',
      op: '>=',
      threshold: 3,
      threshold_text: 'At least 3%',
      protective: false,
      depends_on: ['growth'],
    },
    {
      id: 'g_growth_safe',
      label: 'Growth safe',
      subject: 'growth',
      op: '<=',
      threshold: 12,
      threshold_text: 'At most 12%',
      protective: true,
      depends_on: ['growth'],
    },
  ],
  change_weights: [{ criterion_id: 'flexibility', weight: 30 }],
}

describe('splitProposal', () => {
  it('applies additive parts now and holds weights and protective gates', () => {
    const { auto, held } = splitProposal(PROPOSAL)
    expect(auto).toEqual({
      add_inputs: PROPOSAL.add_inputs,
      add_metrics: PROPOSAL.add_metrics,
      add_gates: [PROPOSAL.add_gates[0]],
      change_weights: [],
    })
    expect(held).toEqual({
      reason: 'Track growth.',
      add_inputs: [],
      add_metrics: [],
      add_gates: [PROPOSAL.add_gates[1]],
      change_weights: PROPOSAL.change_weights,
    })
  })

  it('returns null for an empty part', () => {
    expect(splitProposal({ ...PROPOSAL, change_weights: [], add_gates: [] }).held).toBeNull()
    expect(
      splitProposal({ ...PROPOSAL, add_inputs: [], add_metrics: [], add_gates: [] }).auto,
    ).toBeNull()
  })
})

describe('applyProposal', () => {
  it('reproduces the auto-applied proposal in the main fixture (v2 to v3)', () => {
    const log = logs['/fixtures/rent-or-buy/expected/log.json']!
    const third = log.filter((e): e is DecisionEntry => e.kind === 'decision')[2]!
    const { auto } = splitProposal(third.output.record.frame_proposal!)
    const after = applyProposal(state('rent-or-buy', 2).frame, auto!)
    expect(withoutVersion(after)).toEqual(withoutVersion(state('rent-or-buy', 3).frame))
  })

  it('reproduces frame_accept in the edits fixture (v8 to v9)', () => {
    const v8 = state('rent-or-buy-edits', 8)
    const after = applyProposal(v8.frame, v8.pending_frame_proposal!)
    expect(withoutVersion(after)).toEqual(withoutVersion(state('rent-or-buy-edits', 9).frame))
  })

  it('leaves its input unchanged', () => {
    const frame = base()
    const copy = structuredClone(frame)
    applyProposal(frame, PROPOSAL)
    expect(frame).toEqual(copy)
  })
})

describe('applyFrameEdit', () => {
  it('reproduces the frame_edit in the edits fixture (v3 to v4)', () => {
    const log = logs['/fixtures/rent-or-buy-edits/expected/log.json']!
    const edit = log.find((e): e is FrameEditEntry => e.kind === 'frame_edit')!
    const after = applyFrameEdit(state('rent-or-buy-edits', 3).frame, edit.changes)
    expect(withoutVersion(after)).toEqual(withoutVersion(state('rent-or-buy-edits', 4).frame))
  })

  it('refuses unknown ids', () => {
    expect(() =>
      applyFrameEdit(base(), { labels: [{ kind: 'gate', id: 'g_x', label: 'X' }] }),
    ).toThrow('frame_edit refers to unknown id g_x')
  })
})
