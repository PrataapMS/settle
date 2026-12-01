import { describe, expect, it } from 'vitest'
import { round } from '@/core/numbers'

describe('round', () => {
  it('rounds half away from zero', () => {
    expect(round(2.5, 0)).toBe(3)
    expect(round(-2.5, 0)).toBe(-3)
    expect(round(0.125, 2)).toBe(0.13)
    expect(round(-0.125, 2)).toBe(-0.13)
  })

  it('keeps the requested places', () => {
    expect(round(76368.44451234, 4)).toBe(76368.4445)
    expect(round(0.30000000000000004, 2)).toBe(0.3)
    expect(round(71.6, 0)).toBe(72)
  })

  it('never returns negative zero', () => {
    expect(Object.is(round(-0.00001, 2), 0)).toBe(true)
    expect(Object.is(round(-0, 0), 0)).toBe(true)
  })

  it('passes null through', () => {
    expect(round(null, 4)).toBeNull()
  })
})
