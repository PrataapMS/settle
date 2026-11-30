/**
 * Spike S1: structured output through OpenRouter.
 *
 * Sends the frame-turn prompt plus schema for a few decision openers to each model and records
 * parse, Zod and invariant success, latency, cost and the provider that served the call.
 *
 *   pnpm exec tsx spikes/s1.ts [--models a,b] [--runs 10] [--variants main,no_require,healing,zdr]
 *     [--mode json_schema|json_object] [--reasoning default|low|none] [--max-tokens 6000]
 *     [--only <provider slugs>] [--concurrency 3]
 *
 * Reads OPENROUTER_API_KEY from .dev.vars. Raw outputs go to spikes/out/ (gitignored); the
 * summary is printed as JSON for evals/reports/spike-s1.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from 'node:util'
import { z } from 'zod'

const ROOT = join(import.meta.dirname, '..')
const OUT = join(ROOT, 'spikes', 'out')

const OPENERS = [
  'Help me decide between renting a house or buying a house?',
  'I have a job offer from a startup paying 30% more than my current bank job, but with equity instead of a bonus. Should I take it?',
  'Should I do a full-time MBA next year or keep working and do a part-time one?',
  'We are thinking of moving from Bengaluru to Pune to be closer to my parents. Is it worth it?',
]

type Variant = 'main' | 'no_require' | 'healing' | 'zdr'
/** json_schema: strict structured output; json_object: JSON mode with the schema in the prompt. */
type Mode = 'json_schema' | 'json_object'

const { values: args } = parseArgs({
  options: {
    models: { type: 'string', default: 'anthropic/claude-sonnet-5.5,google/gemini-3.8-flash' },
    runs: { type: 'string', default: '10' },
    variants: { type: 'string', default: 'main' },
    concurrency: { type: 'string', default: '3' },
    mode: { type: 'string', default: 'json_schema' },
    reasoning: { type: 'string', default: 'default' },
    'max-tokens': { type: 'string', default: '6000' },
    only: { type: 'string' },
  },
})

function readKey(): string {
  const line = readFileSync(join(ROOT, '.dev.vars'), 'utf8')
    .split('\n')
    .find((l) => l.startsWith('OPENROUTER_API_KEY='))
  const key = line?.slice('OPENROUTER_API_KEY='.length).trim()
  if (!key) throw new Error('OPENROUTER_API_KEY missing from .dev.vars')
  return key
}

function prompt(name: string): string {
  const text = readFileSync(join(ROOT, 'prompts', name), 'utf8')
  return text.slice(text.indexOf('\n') + 1).trim()
}

const TODAY = new Date().toLocaleDateString('en-GB', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
})
const SYSTEM = `${prompt('shared-rules.md').replace('{{TODAY}}', TODAY)}\n\n${prompt('frame-turn.md')}`

const rawSchema = JSON.parse(
  readFileSync(join(ROOT, 'schemas', 'frame-turn-output.schema.json'), 'utf8'),
) as Record<string, unknown>
const SCHEMA = { ...rawSchema }
delete SCHEMA.$schema
delete SCHEMA.title
const Output = z.fromJSONSchema(SCHEMA)
const SCHEMA_IN_PROMPT = `\n\nReturn only one JSON object, no code fences, matching this JSON Schema:\n${JSON.stringify(SCHEMA)}`

// ---------------------------------------------------------------------------------------------
// Invariants (docs/03 Validation, docs/04 Invariants), just enough for the spike.

type Frame = {
  options: { id: string }[]
  criteria: { id: string; weight: number }[]
  inputs: { id: string; type: 'number' | 'boolean' | 'text' }[]
  metrics: { id: string; expr: string }[]
  gates: { id: string; subject: string; op: string; threshold: number; depends_on: string[] }[]
}
type Rec = {
  reply: string
  claim: string
  summary: string
  direction: string
  scores: { confidence: number; risk: number }
  inputs: { id: string; value: unknown }[]
  matrix: { criterion_id: string; scores: { option_id: string; score: number }[] }[]
  falsifiability: { break_conditions: { effect: string; option_id: string | null }[] }
  frame_proposal: unknown
}

const FUNCTIONS: Record<string, number> = { pmt: 3, min: 2, max: 2 }

/** Parses an expression per the docs/03 grammar; returns the identifiers it references. */
function parseExpr(src: string): string[] {
  const tokens = src.match(/\d+(?:\.\d+)?|[a-z_][a-z0-9_]*|[-+*/(),]|\S/g) ?? []
  const ids: string[] = []
  let i = 0
  const peek = () => tokens[i]
  const take = (t?: string) => {
    const tok = tokens[i++]
    if (tok === undefined || (t !== undefined && tok !== t))
      throw new Error(`expected ${t ?? 'token'} at ${i}`)
    return tok
  }
  const expr = (): void => {
    term()
    while (peek() === '+' || peek() === '-') {
      take()
      term()
    }
  }
  const term = (): void => {
    factor()
    while (peek() === '*' || peek() === '/') {
      take()
      factor()
    }
  }
  const factor = (): void => {
    const tok = take()
    if (/^\d/.test(tok)) return
    if (tok === '-') return factor()
    if (tok === '(') return (expr(), void take(')'))
    if (!/^[a-z_]/.test(tok)) throw new Error(`unexpected ${tok}`)
    if (peek() !== '(') return void ids.push(tok)
    const arity = FUNCTIONS[tok]
    if (arity === undefined) throw new Error(`unknown function ${tok}`)
    take('(')
    let n = 1
    expr()
    while (peek() === ',') {
      take()
      expr()
      n++
    }
    take(')')
    if (n !== arity) throw new Error(`${tok} takes ${arity} arguments`)
  }
  expr()
  if (i !== tokens.length) throw new Error(`trailing ${tokens[i]}`)
  return ids
}

function unique(ids: string[]): boolean {
  return new Set(ids).size === ids.length
}

function validateFrame(f: Frame): string[] {
  const errors: string[] = []
  if (f.options.length < 2 || f.options.length > 5) errors.push('2 to 5 options')
  if (!unique(f.options.map((o) => o.id))) errors.push('option ids unique')
  if (f.criteria.length < 3 || f.criteria.length > 7) errors.push('3 to 7 criteria')
  if (!unique(f.criteria.map((c) => c.id))) errors.push('criterion ids unique')
  if (f.criteria.some((c) => !Number.isInteger(c.weight) || c.weight < 0))
    errors.push('weights non-negative integers')
  if (!unique([...f.inputs.map((x) => x.id), ...f.metrics.map((m) => m.id)]))
    errors.push('input and metric ids unique')
  const numeric = new Set(f.inputs.filter((x) => x.type === 'number').map((x) => x.id))
  for (const m of f.metrics) {
    try {
      for (const id of parseExpr(m.expr))
        if (!numeric.has(id))
          errors.push(`metric ${m.id}: ${id} is not a number input or earlier metric`)
    } catch (e) {
      errors.push(`metric ${m.id}: ${(e as Error).message}`)
    }
    numeric.add(m.id)
  }
  const inputIds = new Set(f.inputs.map((x) => x.id))
  if (!unique(f.gates.map((g) => g.id))) errors.push('gate ids unique')
  for (const g of f.gates) {
    if (!g.id.startsWith('g_')) errors.push(`gate ${g.id}: id starts with g_`)
    if (!numeric.has(g.subject)) errors.push(`gate ${g.id}: subject ${g.subject} not numeric`)
    for (const d of g.depends_on)
      if (!inputIds.has(d)) errors.push(`gate ${g.id}: depends_on ${d} not an input`)
  }
  return errors
}

const TERMINAL = /[.!?)”’"]$/

function invariants(f: Frame, r: Rec): string[] {
  const failed: string[] = []
  const fail = (id: string, detail?: string) => failed.push(detail ? `${id}: ${detail}` : id)
  if (f.criteria.reduce((s, c) => s + c.weight, 0) !== 100) fail('weights_sum_100')
  const optionIds = new Set(f.options.map((o) => o.id))
  const allScores = r.matrix.flatMap((m) => m.scores)
  if (allScores.some((s) => !Number.isInteger(s.score) || s.score < 1 || s.score > 5))
    fail('scores_in_range')
  const crit = r.matrix.map((m) => m.criterion_id)
  const complete =
    unique(crit) &&
    crit.length === f.criteria.length &&
    f.criteria.every((c) => crit.includes(c.id)) &&
    r.matrix.every(
      (m) =>
        m.scores.length === optionIds.size &&
        unique(m.scores.map((s) => s.option_id)) &&
        m.scores.every((s) => optionIds.has(s.option_id)),
    )
  if (!complete) fail('matrix_complete')
  const inputType = new Map(f.inputs.map((x) => [x.id, x.type]))
  for (const x of r.inputs) {
    const t = inputType.get(x.id)
    if (!t) fail('inputs_in_frame', x.id)
    else if (
      x.value !== null &&
      !(t === 'number'
        ? typeof x.value === 'number' && Number.isFinite(x.value)
        : t === 'boolean'
          ? typeof x.value === 'boolean'
          : typeof x.value === 'string')
    )
      fail('input_types_match', `${x.id} (${t}) = ${JSON.stringify(x.value)}`)
  }
  for (const b of r.falsifiability.break_conditions) {
    const needs = b.effect === 'favours_option' || b.effect === 'flips_decision'
    if ((needs && b.option_id === null) || (b.option_id !== null && !optionIds.has(b.option_id)))
      fail('option_refs_valid', `${b.effect} ${b.option_id}`)
  }
  for (const k of ['confidence', 'risk'] as const) {
    const v = r.scores[k]
    if (!Number.isInteger(v) || v < 0 || v > 100) fail('scores_0_100', k)
  }
  for (const k of ['reply', 'claim', 'summary', 'direction'] as const)
    if (!TERMINAL.test(r[k].trim())) fail('no_truncated_text', k)
  for (const e of validateFrame(f)) fail('frame_valid', e)
  if (r.frame_proposal !== null) fail('frame_proposal_null')
  return failed
}

// ---------------------------------------------------------------------------------------------

type Result = {
  model: string
  mode: Mode
  reasoning: string
  variant: Variant
  opener: number
  status: number
  provider: string | null
  finish_reason: string | null
  latency_ms: number
  prompt_tokens: number | null
  completion_tokens: number | null
  reasoning_tokens: number | null
  cost: number | null
  parse_ok: boolean
  zod_ok: boolean
  invariants_ok: boolean
  failures: string[]
  error: string | null
}

type Completion = {
  provider?: string
  choices?: { finish_reason?: string; message?: { content?: string | null } }[]
  usage?: {
    prompt_tokens?: number
    completion_tokens?: number
    completion_tokens_details?: { reasoning_tokens?: number }
    cost?: number
  }
  error?: { code?: number; message?: string }
}

async function call(
  key: string,
  model: string,
  mode: Mode,
  variant: Variant,
  opener: number,
): Promise<Result> {
  const provider: Record<string, unknown> = { data_collection: 'deny' }
  if (variant !== 'no_require') provider.require_parameters = true
  if (variant === 'zdr') provider.zdr = true
  if (args.only) provider.only = args.only.split(',')
  const body: Record<string, unknown> = {
    model,
    messages: [
      { role: 'system', content: mode === 'json_object' ? SYSTEM + SCHEMA_IN_PROMPT : SYSTEM },
      { role: 'user', content: OPENERS[opener] },
    ],
    response_format:
      mode === 'json_object'
        ? { type: 'json_object' }
        : {
            type: 'json_schema',
            json_schema: { name: 'settle_frame_turn', strict: true, schema: SCHEMA },
          },
    provider,
    // No temperature: Claude 5.x endpoints don't list it, so require_parameters finds none.
    max_tokens: Number(args['max-tokens']),
  }
  if (args.reasoning !== 'default') body.reasoning = { effort: args.reasoning }
  if (variant === 'healing') body.plugins = [{ id: 'response-healing' }]

  const result: Result = {
    model,
    mode,
    reasoning: args.reasoning,
    variant,
    opener,
    status: 0,
    provider: null,
    finish_reason: null,
    latency_ms: 0,
    prompt_tokens: null,
    completion_tokens: null,
    reasoning_tokens: null,
    cost: null,
    parse_ok: false,
    zod_ok: false,
    invariants_ok: false,
    failures: [],
    error: null,
  }
  const started = performance.now()
  let text = ''
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        'X-OpenRouter-Title': 'Settle spike S1',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120_000),
    })
    text = await res.text()
    result.latency_ms = Math.round(performance.now() - started)
    result.status = res.status
    const json = JSON.parse(text) as Completion
    if (json.error) throw new Error(`${json.error.code ?? res.status}: ${json.error.message ?? ''}`)
    result.provider = json.provider ?? null
    result.finish_reason = json.choices?.[0]?.finish_reason ?? null
    result.prompt_tokens = json.usage?.prompt_tokens ?? null
    result.completion_tokens = json.usage?.completion_tokens ?? null
    result.reasoning_tokens = json.usage?.completion_tokens_details?.reasoning_tokens ?? null
    result.cost = json.usage?.cost ?? null
    if (result.finish_reason !== 'stop')
      result.failures.push(`finish_reason ${result.finish_reason}`)
    const content = json.choices?.[0]?.message?.content ?? ''
    let output: unknown
    try {
      output = JSON.parse(content)
      result.parse_ok = true
    } catch {
      result.failures.push('json_parse')
      return result
    }
    const parsed = Output.safeParse(output)
    if (!parsed.success) {
      result.failures.push(
        ...parsed.error.issues.slice(0, 5).map((i) => `zod ${i.path.join('.')}: ${i.message}`),
      )
      return result
    }
    result.zod_ok = true
    const out = parsed.data as { frame: Frame; record: Rec }
    const failed = invariants(out.frame, out.record)
    result.failures.push(...failed)
    result.invariants_ok = failed.length === 0
  } catch (e) {
    result.latency_ms ||= Math.round(performance.now() - started)
    result.error = (e as Error).message.slice(0, 300)
  } finally {
    const name = `${model.replace('/', '_')}-${mode}-${args.reasoning}-${variant}-${opener}-${Date.now()}.json`
    writeFileSync(join(OUT, name), text)
  }
  return result
}

async function pool<T>(jobs: (() => Promise<T>)[], size: number): Promise<T[]> {
  const out: T[] = []
  let next = 0
  await Promise.all(
    Array.from({ length: size }, async () => {
      while (next < jobs.length) {
        const job = jobs[next++]
        out.push(await job())
      }
    }),
  )
  return out
}

async function main(): Promise<void> {
  mkdirSync(OUT, { recursive: true })
  const key = readKey()
  const models = args.models.split(',')
  const runs = Number(args.runs)
  const variants = args.variants.split(',') as Variant[]
  const mode = args.mode as Mode
  const jobs = models.flatMap((model) =>
    variants.flatMap((variant) =>
      Array.from({ length: runs }, (_, i) => () => {
        const opener = i % OPENERS.length
        return call(key, model, mode, variant, opener).then((r) => {
          console.error(
            `${model} ${mode} r=${args.reasoning} ${variant} #${i} opener=${opener} ${r.status} ${r.provider ?? '-'} ${r.latency_ms}ms ` +
              `$${r.cost ?? '?'} parse=${r.parse_ok} zod=${r.zod_ok} inv=${r.invariants_ok} ` +
              `${r.error ?? r.failures.join('; ')}`,
          )
          return r
        })
      }),
    ),
  )
  const results = await pool(jobs, Number(args.concurrency))
  writeFileSync(join(OUT, `results-${Date.now()}.json`), JSON.stringify(results, null, 2))
  process.stdout.write(`${JSON.stringify(results)}\n`)
}

await main()
