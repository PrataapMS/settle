import { describe, expect, it } from 'vitest'
import { canonical } from '@/core/canonical'
import { entryHash, sha256Hex } from '@/core/hash'
import type { LogEntry } from '@/core/schema'

type Vector = { name: string; value: unknown; canonical: string; sha256: string }

const [vectors] = Object.values(
  import.meta.glob<{ cases: Vector[] }>('/fixtures/canonical-vectors.json', {
    eager: true,
    import: 'default',
  }),
)
const logs = import.meta.glob<LogEntry[]>('/fixtures/*/expected/log.json', {
  eager: true,
  import: 'default',
})

describe('canonical', () => {
  it('has the vectors', () => {
    expect(vectors?.cases.length).toBeGreaterThanOrEqual(20)
  })

  it.each(vectors?.cases.map((c) => [c.name, c] as const) ?? [])('%s', async (_name, c) => {
    expect(canonical(c.value)).toBe(c.canonical)
    expect(await sha256Hex(c.canonical)).toBe(c.sha256)
  })

  it('sorts keys by UTF-16 code units, with no whitespace', () => {
    expect(canonical({ b: [1, { d: true, c: null }], a: 'x', é: 1, Z: 2 })).toBe(
      '{"Z":2,"a":"x","b":[1,{"c":null,"d":true}],"é":1}',
    )
  })

  it('skips undefined object members, as JSON does', () => {
    expect(canonical({ a: 1, b: undefined })).toBe('{"a":1}')
  })

  it('refuses values JSON cannot represent', () => {
    for (const bad of [Number.NaN, Infinity, -Infinity, undefined, 1n, () => 1, [undefined]]) {
      expect(() => canonical(bad)).toThrow()
    }
  })
})

describe('entryHash', () => {
  it.each(Object.entries(logs))('reproduces every hash in %s', async (_path, log) => {
    let prev = 'genesis'
    for (const entry of log) {
      const { hash, ...rest } = entry
      expect(rest.prev_hash).toBe(prev)
      expect(await entryHash(rest)).toBe(hash)
      prev = hash
    }
  })

  it('changes when one character changes', async () => {
    const [log] = Object.values(logs)
    const { hash, ...rest } = log![0]!
    expect(await entryHash({ ...rest, at: rest.at.replace('0', '1') })).not.toBe(hash)
  })
})
