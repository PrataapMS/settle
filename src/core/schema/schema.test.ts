import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import {
  DecisionRecord,
  DecisionTurnOutput,
  ExportFile,
  FrameDraft,
  FrameTurnOutput,
  LogEntry,
  RouteOutput,
  State,
} from '@/core/schema'

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

const schemaFiles = import.meta.glob<Json>('/schemas/*.schema.json', {
  eager: true,
  import: 'default',
})
const conversations = import.meta.glob<{ events: { kind: string; output?: unknown }[] }>(
  '/fixtures/*/conversation.json',
  { eager: true, import: 'default' },
)
const logs = import.meta.glob<unknown[]>('/fixtures/*/expected/log.json', {
  eager: true,
  import: 'default',
})
const states = import.meta.glob<unknown>(
  ['/fixtures/*/expected/state-v*.json', '/fixtures/*/expected/final-state.json'],
  { eager: true, import: 'default' },
)

const STRIPPED = new Set([
  '$schema',
  'title',
  'description',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'minItems',
  'maxItems',
  'minLength',
  'maxLength',
])

function isObject(value: Json | undefined): value is { [key: string]: Json } {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Normalises a JSON Schema for comparison (docs/05, Schemas): drops annotations and ranges,
 * rewrites a nullable `anyOf` as a type array, and sorts `required` and type arrays.
 */
function normalise(node: Json): Json {
  if (Array.isArray(node)) return node.map(normalise)
  if (!isObject(node)) return node
  const out: { [key: string]: Json } = {}
  for (const [key, value] of Object.entries(node)) {
    if (!STRIPPED.has(key)) out[key] = normalise(value)
  }
  const anyOf = out.anyOf
  if (Array.isArray(anyOf) && anyOf.every((branch) => isObject(branch) && 'type' in branch)) {
    delete out.anyOf
    const branches = anyOf as { [key: string]: Json }[]
    const types = branches.flatMap((branch) => branch.type as Json)
    const merged = branches.reduce<{ [key: string]: Json }>((acc, b) => ({ ...acc, ...b }), {})
    const enums = branches.flatMap((branch) =>
      Array.isArray(branch.enum) ? branch.enum : branch.type === 'null' ? [null] : [],
    )
    Object.assign(out, merged, { type: types })
    if (branches.some((branch) => Array.isArray(branch.enum))) out.enum = enums
  }
  if (Array.isArray(out.type)) out.type = [...(out.type as string[])].sort()
  if (Array.isArray(out.required)) out.required = [...(out.required as string[])].sort()
  return out
}

function jsonSchemaFile(name: string): Json {
  const schema = schemaFiles[`/schemas/${name}.schema.json`]
  if (schema === undefined) throw new Error(`missing schemas/${name}.schema.json`)
  return schema
}

describe('schema parity with /schemas', () => {
  const pairs: [string, z.ZodType][] = [
    ['frame', FrameDraft],
    ['record', DecisionRecord],
    ['frame-turn-output', FrameTurnOutput],
    ['decision-turn-output', DecisionTurnOutput],
    ['route', RouteOutput],
  ]

  it('covers every file in /schemas', () => {
    expect(Object.keys(schemaFiles).sort()).toEqual(
      pairs.map(([name]) => `/schemas/${name}.schema.json`).sort(),
    )
  })

  it.each(pairs)('%s matches', (name, schema) => {
    const fromZod = normalise(z.toJSONSchema(schema, { io: 'input' }) as Json)
    expect(fromZod).toEqual(normalise(jsonSchemaFile(name)))
  })
})

describe('fixtures parse', () => {
  it('finds both fixture folders', () => {
    expect(Object.keys(conversations)).toHaveLength(2)
    expect(Object.keys(logs)).toHaveLength(2)
    expect(Object.keys(states).length).toBeGreaterThan(10)
  })

  it.each(Object.entries(conversations))('every model output in %s', (_path, conversation) => {
    const outputs = conversation.events.filter((event) => event.kind === 'decision')
    expect(outputs.length).toBeGreaterThan(0)
    outputs.forEach((event, index) => {
      const schema = index === 0 ? FrameTurnOutput : DecisionTurnOutput
      expect(schema.safeParse(event.output).error).toBeUndefined()
    })
  })

  it.each(Object.entries(logs))('every entry of %s', (_path, log) => {
    for (const entry of log) expect(LogEntry.safeParse(entry).error).toBeUndefined()
  })

  it.each(Object.entries(states))('%s', (_path, state) => {
    expect(State.safeParse(state).error).toBeUndefined()
  })

  it('an export file built from a fixture', () => {
    const [log] = Object.values(logs)
    const [state] = Object.values(states)
    const file = {
      format: 'settle-decision',
      version: 1,
      exported_at: '2026-10-30T12:00:00Z',
      app_version: '0.1.0',
      decision: { id: 'dec_rent_or_buy', title: 'Rent or buy a house', created_at: 'x' },
      log,
      state,
      checks: [{ v: 1, i: 0 }],
    }
    expect(ExportFile.safeParse(file).error).toBeUndefined()
    expect(ExportFile.safeParse({ ...file, version: 2 }).success).toBe(false)
  })
})

describe('ranges the JSON schemas leave to Zod', () => {
  const [conversation] = Object.values(conversations)
  const first = FrameTurnOutput.parse(conversation?.events[0]?.output)

  function withRecord(change: (record: Record<string, unknown>) => void): boolean {
    const copy = structuredClone(first) as unknown as { record: Record<string, unknown> }
    change(copy.record)
    return FrameTurnOutput.safeParse(copy).success
  }

  function withFrame(change: (frame: Record<string, unknown>) => void): boolean {
    const copy = structuredClone(first) as unknown as { frame: Record<string, unknown> }
    change(copy.frame)
    return FrameTurnOutput.safeParse(copy).success
  }

  it('rejects matrix scores outside 1 to 5 or not integers', () => {
    for (const score of [0, 6, 7, 2.5]) {
      expect(
        withRecord((r) => {
          ;(r.matrix as { scores: { score: number }[] }[])[0]!.scores[0]!.score = score
        }),
      ).toBe(false)
    }
  })

  it('rejects confidence and risk outside 0 to 100', () => {
    expect(withRecord((r) => void ((r.scores as { risk: number }).risk = 101))).toBe(false)
    expect(withRecord((r) => void ((r.scores as { confidence: number }).confidence = -1))).toBe(
      false,
    )
    expect(withRecord((r) => void ((r.scores as { confidence: number }).confidence = 50.5))).toBe(
      false,
    )
  })

  it('rejects list lengths outside the contract', () => {
    expect(withRecord((r) => void (r.needs_answers = []))).toBe(false)
    expect(withRecord((r) => void (r.next_72h = ['one']))).toBe(false)
    expect(withRecord((r) => void (r.suggested_followups = ['a', 'b', 'c', 'd']))).toBe(false)
    expect(withFrame((f) => void (f.options = (f.options as unknown[]).slice(0, 1)))).toBe(false)
  })

  it('rejects a prediction window outside 24 to 720 hours', () => {
    expect(
      withRecord(
        (r) => void ((r.prediction as { check_after_hours: number }).check_after_hours = 12),
      ),
    ).toBe(false)
  })

  it('rejects negative or fractional weights', () => {
    expect(withFrame((f) => void ((f.criteria as { weight: number }[])[0]!.weight = -5))).toBe(
      false,
    )
    expect(withFrame((f) => void ((f.criteria as { weight: number }[])[0]!.weight = 12.5))).toBe(
      false,
    )
  })

  it('rejects engine-owned or unknown fields', () => {
    expect(withRecord((r) => void (r.totals = { rent: 70 }))).toBe(false)
    expect(withFrame((f) => void (f.frame_version = 1))).toBe(false)
  })

  it('accepts a string value for a number input (an invariant catches it, not Zod)', () => {
    expect(
      withRecord((r) => void (r.inputs = [{ id: 'x', value: '1.1 Cr', source: 'user', note: '' }])),
    ).toBe(true)
  })

  it('rejects a route confidence outside 0 to 1', () => {
    expect(RouteOutput.safeParse({ route: 'meta', confidence: 1.2, reason: 'x' }).success).toBe(
      false,
    )
    expect(RouteOutput.safeParse({ route: 'meta', confidence: 0.9, reason: 'x' }).success).toBe(
      true,
    )
  })
})
