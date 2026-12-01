import { describe, expect, it } from 'vitest'
import { replay } from '@/core/replay'
import { expectedLog } from '@/test/fixtures'
import { duePredictions } from './due-predictions'

const log = expectedLog('rent-or-buy')
const beforeGrade = log.slice(0, -1)
const { state } = replay(beforeGrade)

describe('duePredictions', () => {
  it('is empty before any check date', () => {
    expect(duePredictions(state, beforeGrade, Date.parse('2026-10-31T00:00:00Z'))).toEqual([])
  })

  it('lists open predictions once their check date passes', () => {
    const due = duePredictions(state, beforeGrade, Date.parse('2026-11-02T05:10:00Z'))
    expect(due.map((p) => p.id)).toEqual(['p1', 'p2'])
  })

  it('drops a prediction once it has any grade', () => {
    const full = replay(log).state
    const due = duePredictions(full, log, Date.parse('2026-12-01T00:00:00Z'))
    expect(due.map((p) => p.id)).toEqual(['p1', 'p3'])
  })
})
