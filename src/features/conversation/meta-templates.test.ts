import { describe, expect, it } from 'vitest'
import { replay } from '@/core/replay'
import { expectedLog } from '@/test/fixtures'
import { metaAnswer } from './meta-templates'

const { versions } = replay(expectedLog('rent-or-buy'))
const [v1, v2, v3] = versions as [(typeof versions)[0], (typeof versions)[0], (typeof versions)[0]]

describe('metaAnswer', () => {
  it('says the state is unchanged for /transparency', () => {
    expect(metaAnswer('transparency', v3, v2)).toMatch(/stays exactly as it was at v3/)
  })

  it('lists the assumptions', () => {
    const answer = metaAnswer('assumptions', v3, v2)
    expect(answer).toContain(`1. ${v3.assumptions[0]}`)
    expect(answer.split('\n').filter((l) => /^\d+\. /.test(l))).toHaveLength(v3.assumptions.length)
  })

  it('names the ceiling and each bound', () => {
    const answer = metaAnswer('clearance', v3, v2)
    expect(answer).toContain('The ceiling at v3 is Prepare.')
    expect(answer).toContain('Request go-ahead (you decide): Make an offer on the flat.')
  })

  it('summarises the change from the previous version, or calls v1 the baseline', () => {
    expect(metaAnswer('changes', v1, null)).toMatch(/first version, the baseline/)
    expect(metaAnswer('changes', v3, v2)).toBe(
      'From v2 to v3: confidence up 26 points, risk down 18 points, evidence up 63 points; totals Rent up 5, Buy up 9. The ceiling moves from Recommend to Prepare.',
    )
  })

  it('summarises the state with its log head', () => {
    expect(metaAnswer('state', v3, v2)).toContain(`Log head #${v3.log_head.slice(0, 12)}.`)
  })
})
