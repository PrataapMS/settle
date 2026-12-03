import { describe, expect, it } from 'vitest'
import { turnProblems } from '@/core/check'
import { validateFrame } from '@/core/frame'
import { replay } from '@/core/replay'
import {
  FrameDraft,
  FrameTurnOutput,
  type DecisionEntry,
  type DecisionRecord,
  type LogEntry,
} from '@/core/schema'
import { STARTER_IDS, STARTERS, StarterId, starterFrame } from '@/core/starters'

const log = import.meta.glob<LogEntry[]>('/fixtures/rent-or-buy/expected/log.json', {
  eager: true,
  import: 'default',
})['/fixtures/rent-or-buy/expected/log.json']
const fixtureRecord = log?.find((e): e is DecisionEntry => e.kind === 'decision')?.output.record
if (!fixtureRecord) throw new Error('fixture missing')

/** A first-turn record for this frame: every criterion scored for every option, no inputs yet. */
function firstRecord(frame: FrameDraft): DecisionRecord {
  const record = structuredClone(fixtureRecord!)
  record.inputs = []
  record.matrix = frame.criteria.map((c) => ({
    criterion_id: c.id,
    scores: frame.options.map((o) => ({ option_id: o.id, score: 3, assumed: true })),
    basis: 'Not known yet.',
  }))
  record.falsifiability.break_conditions = []
  record.frame_proposal = null
  return record
}

const CURRENCY = /[₹$€£¥]|\b(INR|USD|EUR|GBP|rupees?|dollars?|euros?|pounds?)\b/i

describe('starter frames', () => {
  it('lists the four starters with a label each', () => {
    expect(STARTER_IDS).toEqual(['rent_or_buy', 'job_offer', 'major_purchase', 'tech_choice'])
    expect(StarterId.options).toEqual([...STARTER_IDS])
    expect(STARTER_IDS.map((id) => STARTERS[id].label)).toEqual([
      'Rent or buy',
      'Job offer',
      'Major purchase',
      'Technology choice',
    ])
    expect(StarterId.safeParse('demo').success).toBe(false)
  })

  describe.each(STARTER_IDS)('%s', (id) => {
    const frame = starterFrame(id)

    it('parses as a model-written frame and is valid', () => {
      expect(FrameDraft.parse(frame)).toEqual(frame)
      expect(validateFrame(frame)).toEqual([])
      expect(frame.criteria.reduce((sum, c) => sum + c.weight, 0)).toBe(100)
    })

    it('passes the checks a first turn must pass, and replays', () => {
      const output = FrameTurnOutput.parse({ frame, record: firstRecord(frame) })

      expect(turnProblems(output.frame, null, output.record)).toEqual([])
      const entry = {
        seq: 1,
        decision_id: 'dec_starter',
        at: '2026-12-01T10:00:00+05:30',
        prev_hash: 'genesis',
        hash: '',
        kind: 'decision',
        user_text: 'Starter check.',
        route: { route: 'new_decision', confidence: 1, source: 'model' },
        model: 'mock/settle-demo',
        prompt_version: 'test@1',
        output,
      } satisfies LogEntry
      expect(replay([entry]).state.v).toBe(1)
    })

    it('keeps money in `money` units until the user names a currency', () => {
      expect(frame.currency).toBeNull()
      const units = [...frame.inputs, ...frame.metrics].map((x) => x.unit)
      expect(units.filter((unit) => CURRENCY.test(unit))).toEqual([])
      expect(units.some((unit) => unit.startsWith('money'))).toBe(true)
    })

    it('guards against a costly mistake with at least one protective gate', () => {
      expect(frame.gates.some((g) => g.protective)).toBe(true)
      expect(frame.inputs.some((i) => i.required)).toBe(true)
    })
  })

  it.each(['rent_or_buy', 'major_purchase'] as const)(
    '%s models the loan the way the frame-turn prompt asks',
    (id) => {
      const frame = starterFrame(id)
      const input = (inputId: string) => frame.inputs.find((i) => i.id === inputId)
      const metric = (metricId: string) => frame.metrics.find((m) => m.id === metricId)

      expect(input('loan_rate_pct')).toMatchObject({ type: 'number', unit: '% a year' })
      expect(input('loan_years')).toMatchObject({ type: 'number', unit: 'years' })
      expect(metric('loan_principal')).toBeDefined()
      expect(metric('emi')?.expr).toBe('pmt(loan_rate_pct, loan_years, loan_principal)')
      const ratios = frame.metrics.filter((m) => m.unit === 'ratio').map((m) => m.id)
      expect(frame.gates.some((g) => g.protective && ratios.includes(g.subject))).toBe(true)
    },
  )

  it('hands out copies, so a caller cannot change a starter', () => {
    const copy = starterFrame('job_offer')
    copy.options[0]!.label = 'Changed'

    expect(starterFrame('job_offer').options[0]?.label).not.toBe('Changed')
  })
})
