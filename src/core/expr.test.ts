import { describe, expect, it } from 'vitest'
import { evaluate, ExprError, identifiers, parseExpr, pmt } from '@/core/expr'
import { round } from '@/core/numbers'
import type { State } from '@/core/schema'

const ev = (src: string, scope: Record<string, number | null> = {}) => evaluate(src, scope)

describe('evaluate', () => {
  it('follows operator precedence and left associativity', () => {
    expect(ev('1 + 2 * 3')).toBe(7)
    expect(ev('(1 + 2) * 3')).toBe(9)
    expect(ev('10 - 4 - 3')).toBe(3)
    expect(ev('24 / 4 / 2')).toBe(3)
    expect(ev('2 * 3 + 4 * 5')).toBe(26)
  })

  it('handles unary minus', () => {
    expect(ev('-3 + 5')).toBe(2)
    expect(ev('--3')).toBe(3)
    expect(ev('2 * -x', { x: 4 })).toBe(-8)
    expect(ev('-(1 + 2) * 2')).toBe(-6)
  })

  it('reads decimals and ignores whitespace', () => {
    expect(ev('  0.5*  4 ')).toBe(2)
    expect(ev('a/100', { a: 20 })).toBe(0.2)
  })

  it('calls min, max and pmt', () => {
    expect(ev('min(3, a)', { a: 2 })).toBe(2)
    expect(ev('max(3, a) + 1', { a: 2 })).toBe(4)
    expect(ev('pmt(0, 1, 1200)')).toBe(100)
  })

  it('computes the fixture EMI: ₹88 L at 8.5% over 20 years', () => {
    const scope = { purchase_price: 11000000, down_payment_pct: 20 }
    const principal = ev('purchase_price * (1 - down_payment_pct / 100)', scope)
    expect(principal).toBe(8800000)
    const emi = ev('pmt(loan_rate_pct, loan_years, loan_principal)', {
      loan_rate_pct: 8.5,
      loan_years: 20,
      loan_principal: principal,
    })
    expect(round(emi, 4)).toBe(76368.4445)
  })

  it('is null when any referenced value is null', () => {
    expect(ev('a + 1', { a: null })).toBeNull()
    expect(ev('min(a, 2)', { a: null })).toBeNull()
    expect(ev('0 * a', { a: null })).toBeNull()
  })

  it('is null on division by zero', () => {
    expect(ev('1 / 0')).toBeNull()
    expect(ev('a / (b - b)', { a: 1, b: 3 })).toBeNull()
  })

  it('is null for pmt over zero or negative years', () => {
    expect(pmt(8.5, 0, 1000)).toBeNull()
    expect(ev('pmt(8.5, -1, 1000)')).toBeNull()
  })

  it('refuses identifiers missing from the scope', () => {
    expect(() => ev('a + b', { a: 1 })).toThrow(new ExprError('unknown identifier b'))
  })
})

describe('parseExpr', () => {
  it.each([
    ['1 +', 'parse error at token 3'],
    ['(1 + 2', 'parse error at token 5'],
    ['1 2', 'unexpected trailing tokens'],
    ['a ^ 2', "unexpected character '^'"],
    ['Price * 2', "unexpected character 'P'"],
    ['sqrt(4)', 'unknown function sqrt'],
    ['pmt(1, 2)', 'pmt takes 3 arguments, got 2'],
    ['min(1, 2, 3)', 'min takes 2 arguments, got 3'],
    ['', 'parse error at token 1'],
    ['1..2', "unexpected character '.'"],
  ])('%j fails with %j', (src, message) => {
    expect(() => parseExpr(src)).toThrow(new ExprError(message))
  })

  it('never evaluates code', () => {
    expect(() => parseExpr('constructor.constructor("x")()')).toThrow(ExprError)
    expect(() => ev('constructor', {})).toThrow(new ExprError('unknown identifier constructor'))
  })
})

describe('identifiers', () => {
  it('lists the variables, not the function names, in first-use order', () => {
    expect(identifiers('pmt(rate, years, a + b) + min(a, c)')).toEqual([
      'rate',
      'years',
      'a',
      'b',
      'c',
    ])
  })
})

describe('fixture metrics', () => {
  const states = import.meta.glob<State>('/fixtures/*/expected/state-v*.json', {
    eager: true,
    import: 'default',
  })

  it.each(Object.entries(states))('%s matches the reference engine', (_path, state) => {
    const scope: Record<string, number | null> = {}
    for (const input of state.frame.inputs) {
      if (input.type !== 'number') continue
      const value = state.inputs[input.id]?.value
      scope[input.id] = typeof value === 'number' ? value : null
    }
    for (const metric of state.frame.metrics) {
      scope[metric.id] = round(evaluate(metric.expr, scope), 4)
      expect(scope[metric.id]).toBe(state.metrics[metric.id])
    }
  })
})
