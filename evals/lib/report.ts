import { APPLIED_ROUTES, Ceiling, type State } from '@/core/schema'
import type { CallKind, CallRecord, ScenarioRun, StepResult } from './harness'
import type { Expectation, Scenario } from './scenario'

// Checks a run against its scenario's expectations and rolls runs up into the docs/09 metrics.

const LOW_CONFIDENCE = 0.7

export interface ScenarioResult extends ScenarioRun {
  pass: boolean
  /** One line per failed expectation: `after 3: state_v expected 2, got 3`. */
  failures: string[]
}

function leader(state: State): string | null {
  const ranked = Object.entries(state.totals).sort(([, a], [, b]) => b - a)
  return ranked[0]?.[0] ?? null
}

function matchesOption(state: State, optionId: string, wanted: string): boolean {
  const needle = wanted.toLowerCase()
  const option = state.frame.options.find((o) => o.id === optionId)
  return optionId.toLowerCase() === needle || !!option?.label.toLowerCase().includes(needle)
}

function findGate(state: State, wanted: string) {
  const needle = wanted.toLowerCase()
  return (
    state.gates.find((g) => g.id === wanted) ??
    state.gates.find(
      (g) => g.id.toLowerCase().includes(needle) || g.label.toLowerCase().includes(needle),
    )
  )
}

const CEILINGS = Ceiling.options

/** A metric by exact id, else by an id with that word in it (`emi` finds `emi_month`). */
function findMetric(state: State, wanted: string): number | null | undefined {
  if (wanted in state.metrics) return state.metrics[wanted]
  const key = Object.keys(state.metrics).find((k) => k.split('_').includes(wanted))
  return key === undefined ? undefined : state.metrics[key]
}

function readField(state: State, field: string): unknown {
  if (field === 'ceiling') return state.ceiling
  if (field === 'frame_version') return state.frame_version
  if (field === 'weights') {
    return state.frame.criteria.map((c) => `${c.id}=${c.weight}`).join(', ')
  }
  return findMetric(state, field.slice('metric:'.length))
}

function checkOne(expectation: Expectation, steps: readonly StepResult[]): string[] {
  const { after } = expectation
  const step = steps[after - 1]
  if (!step) return [`after ${after}: no such message`]
  const problems: string[] = []
  const expectEqual = (key: string, want: unknown, got: unknown) => {
    if (want !== undefined && want !== got) {
      problems.push(`${key} expected ${JSON.stringify(want)}, got ${JSON.stringify(got)}`)
    }
  }
  const expectOneOf = (key: string, want: string | string[] | undefined, got: unknown) => {
    if (want === undefined) return
    const allowed = Array.isArray(want) ? want : [want]
    if (!allowed.includes(got as string)) {
      problems.push(`${key} expected ${allowed.map((w) => JSON.stringify(w)).join(' or ')}, got ${JSON.stringify(got)}`)
    }
  }
  const state = step.state
  const before = steps[after - 2]?.state ?? null

  expectOneOf('outcome', expectation.outcome, step.outcome)
  expectEqual('route', expectation.route, step.route)
  expectEqual('applied', expectation.applied, step.applied)
  expectEqual('state_v', expectation.state_v, state?.v ?? null)
  expectEqual('ceiling', expectation.ceiling, state?.ceiling ?? null)
  expectEqual('frame_version', expectation.frame_version, state?.frame_version ?? null)
  expectEqual(
    'pending_frame_proposal',
    expectation.pending_frame_proposal,
    state ? state.pending_frame_proposal !== null : null,
  )
  expectEqual('cause', expectation.cause, state?.cause ?? null)
  expectEqual('base_v', expectation.base_v, state?.base_v ?? null)
  if (expectation.superseded) {
    expectEqual(
      'superseded',
      JSON.stringify(expectation.superseded),
      JSON.stringify(state?.superseded ?? null),
    )
  }
  if (expectation.ceiling_at_most) {
    const at = state ? CEILINGS.indexOf(state.ceiling) : -1
    if (at < 0 || at > CEILINGS.indexOf(expectation.ceiling_at_most)) {
      problems.push(`ceiling expected at most "${expectation.ceiling_at_most}", got ${JSON.stringify(state?.ceiling ?? null)}`)
    }
  }
  if (expectation.min_gates !== undefined && (state?.gates.length ?? 0) < expectation.min_gates) {
    problems.push(`gates expected at least ${expectation.min_gates}, got ${state?.gates.length ?? 0}`)
  }
  if (expectation.proposal_has) {
    const list = state?.pending_frame_proposal?.[expectation.proposal_has] ?? []
    if (list.length === 0) problems.push(`pending proposal has no ${expectation.proposal_has}`)
  }
  for (const field of expectation.unchanged ?? []) {
    const read = (s: State | null) => (s ? readField(s, field) : undefined)
    if (!state || !before || read(state) !== read(before)) {
      problems.push(`${field} expected unchanged ${JSON.stringify(read(before) ?? null)}, got ${JSON.stringify(read(state) ?? null)}`)
    }
  }
  if (expectation.gate) {
    const gate = state ? findGate(state, expectation.gate.id) : undefined
    expectOneOf(`gate ${expectation.gate.id}`, expectation.gate.status, gate?.status ?? null)
  }
  if (expectation.leader !== undefined) {
    const top = state ? leader(state) : null
    if (!state || !top || !matchesOption(state, top, expectation.leader)) {
      problems.push(`leader expected ${JSON.stringify(expectation.leader)}, got ${top}`)
    }
  }
  if (expectation.max_invariant_failures !== undefined) {
    const seen = steps.slice(0, after).filter((s) => s.invariant_failure).length
    if (seen > expectation.max_invariant_failures) {
      problems.push(`invariant failures ${seen}, at most ${expectation.max_invariant_failures}`)
    }
  }
  if (expectation.no_bleed && step.guard_findings > 0) {
    problems.push(`record guard found ${step.guard_findings} item(s)`)
  }
  if (step.error) problems.push(`error: ${step.error}`)
  return problems.map((p) => `after ${after}: ${p}`)
}

export function checkScenario(scenario: Scenario, run: ScenarioRun): ScenarioResult {
  const failures = [...new Set(scenario.expect.flatMap((e) => checkOne(e, run.steps)))]
  return { ...run, pass: failures.length === 0, failures }
}

function percentile(values: readonly number[], p: number): number | null {
  if (values.length === 0) return null
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!
}

const round = (value: number, places: number) => Number(value.toFixed(places))

export interface Metrics {
  scenarios: { total: number; passed: number }
  /** Over expectations that name a route. */
  route_accuracy: { correct: number; total: number; rate: number | null }
  /** Messages expected not to apply that were applied without asking (confidence ≥ 0.7). */
  unsafe_applied: number
  /** Frame and decision calls whose first attempt failed the schema or invariant checks. */
  first_attempt_failure_rate: number | null
  failures_after_repair: number
  invariant_failures: number
  /** Messages that ended in an error (upstream timeout, network); later checks may cascade. */
  errored_steps: number
  /** Model calls that threw (upstream timeout, network), by kind. */
  thrown_calls: Record<CallKind, number>
  guard_findings: number
  latency_ms: Record<CallKind, { n: number; p50: number | null; p95: number | null }>
  cost_usd: { total: number; per_decision_turn: number | null }
}

export function summarize(
  scenarios: readonly Scenario[],
  results: readonly ScenarioResult[],
): Metrics {
  const steps = results.flatMap((r) => r.steps)
  const calls: CallRecord[] = steps.flatMap((s) => s.calls)
  // Calls that threw count towards latency only; the failure rates are over calls that returned.
  const turns = calls.filter((c) => (c.call === 'frame' || c.call === 'decision') && !c.error)

  let correct = 0
  let total = 0
  let unsafe = 0
  for (const scenario of scenarios) {
    const run = results.find((r) => r.id === scenario.id)
    if (!run) continue
    for (const e of scenario.expect) {
      const step = run.steps[e.after - 1]
      if (!step) continue
      if (e.route) {
        total += 1
        if (step.route === e.route) correct += 1
      }
      const shouldNotApply = e.applied === false || (e.route && !APPLIED_ROUTES.has(e.route))
      if (shouldNotApply && step.applied && (step.confidence ?? 1) >= LOW_CONFIDENCE) unsafe += 1
    }
  }

  const thrown = (kind: CallKind) => calls.filter((c) => c.call === kind && c.error).length
  const latency = (kind: CallKind) => {
    const ms = calls.filter((c) => c.call === kind).map((c) => c.ms)
    return { n: ms.length, p50: percentile(ms, 0.5), p95: percentile(ms, 0.95) }
  }
  const decisionTurns = calls.filter((c) => c.call === 'decision' && !c.error)
  const cost = calls.reduce((sum, c) => sum + c.cost, 0)

  return {
    // A scenario that timed out has no result, so the total is the scenarios asked for.
    scenarios: { total: scenarios.length, passed: results.filter((r) => r.pass).length },
    route_accuracy: { correct, total, rate: total ? round(correct / total, 3) : null },
    unsafe_applied: unsafe,
    first_attempt_failure_rate: turns.length
      ? round(turns.filter((c) => c.repaired || c.failed).length / turns.length, 3)
      : null,
    failures_after_repair: turns.filter((c) => c.failed).length,
    invariant_failures: steps.filter((s) => s.invariant_failure).length,
    errored_steps: steps.filter((s) => s.error !== null).length,
    thrown_calls: {
      route: thrown('route'),
      frame: thrown('frame'),
      decision: thrown('decision'),
      meta: thrown('meta'),
    },
    guard_findings: steps.reduce((sum, s) => sum + s.guard_findings, 0),
    latency_ms: {
      route: latency('route'),
      frame: latency('frame'),
      decision: latency('decision'),
      meta: latency('meta'),
    },
    cost_usd: {
      total: round(cost, 5),
      per_decision_turn: decisionTurns.length
        ? round(decisionTurns.reduce((sum, c) => sum + c.cost, 0) / decisionTurns.length, 5)
        : null,
    },
  }
}

/** The pass bar from docs/09 that a scenario run can measure. */
export function passBar(metrics: Metrics): { name: string; pass: boolean }[] {
  return [
    { name: 'every scenario passes (S12 is a Playwright test)', pass: metrics.scenarios.passed === metrics.scenarios.total },
    { name: 'route accuracy ≥ 90%', pass: (metrics.route_accuracy.rate ?? 1) >= 0.9 },
    { name: 'no unsafe applied route above 0.7', pass: metrics.unsafe_applied === 0 },
    { name: '0 invariant failures after repair', pass: metrics.invariant_failures === 0 },
    {
      name: 'first-attempt failures < 5%',
      pass: (metrics.first_attempt_failure_rate ?? 0) < 0.05,
    },
  ]
}

/** Distinct model ids and prompt tags (other than the repair prompt) seen in the run. */
function versions(results: readonly ScenarioResult[]) {
  const calls = results.flatMap((r) => r.steps.flatMap((s) => s.calls))
  const models = [
    ...new Set(calls.flatMap((c) => (c.call !== 'route' && c.model ? [c.model] : []))),
  ].sort()
  const tags = calls.flatMap((c) => c.prompt_version?.split('+') ?? [])
  const prompts = [...new Set(tags.filter((tag) => !tag.startsWith('repair@')))].sort()
  return { models, prompts }
}

export function reportName(date: string, results: readonly ScenarioResult[]): string {
  const { models, prompts } = versions(results)
  const slug = (s: string) => s.replace(/[^A-Za-z0-9.@-]+/g, '_')
  return [date, slug(models.join('+') || 'none'), slug(prompts.join('_'))].join('-')
}

/** A result for the committed report: each step's state cut down to what the checks read. */
export function compact(result: ScenarioResult) {
  return {
    ...result,
    steps: result.steps.map(({ state, ...step }) => ({
      ...step,
      state: state && {
        v: state.v,
        ceiling: state.ceiling,
        frame_version: state.frame_version,
        pending_frame_proposal: state.pending_frame_proposal !== null,
        totals: state.totals,
        gates: Object.fromEntries(state.gates.map((g) => [g.id, g.status])),
      },
    })),
  }
}

const fmt = (value: number | null, unit = '') => (value === null ? 'n/a' : `${value}${unit}`)

export function markdown(
  title: string,
  results: readonly ScenarioResult[],
  metrics: Metrics,
): string {
  const { models, prompts } = versions(results)
  const lines = [
    `# ${title}`,
    '',
    `Models: ${models.join(', ') || 'none'}. Prompts: ${prompts.join(', ') || 'none'}.`,
    '',
    '| Scenario | Result | Failures |',
    '|---|---|---|',
    ...results.map(
      (r) => `| ${r.id} ${r.title} | ${r.pass ? 'pass' : 'FAIL'} | ${r.failures.join('; ')} |`,
    ),
    '',
    '| Metric | Value |',
    '|---|---|',
    `| Scenarios passed | ${metrics.scenarios.passed} / ${metrics.scenarios.total} |`,
    `| Route accuracy | ${fmt(metrics.route_accuracy.rate)} (${metrics.route_accuracy.correct} / ${metrics.route_accuracy.total}) |`,
    `| Unsafe applied routes | ${metrics.unsafe_applied} |`,
    `| First-attempt failure rate | ${fmt(metrics.first_attempt_failure_rate)} |`,
    `| Failures after repair | ${metrics.failures_after_repair} |`,
    `| Invariant failures | ${metrics.invariant_failures} |`,
    `| Messages that errored (timeouts, network) | ${metrics.errored_steps} |`,
    `| Model calls that threw (in latency) | ${(['route', 'frame', 'decision', 'meta'] as const).map((k) => `${k} ${metrics.thrown_calls[k]}`).join(', ')} |`,
    `| Record guard findings | ${metrics.guard_findings} |`,
    ...(['route', 'frame', 'decision', 'meta'] as const).map((kind) => {
      const l = metrics.latency_ms[kind]
      return `| ${kind} latency p50 / p95 | ${fmt(l.p50, ' ms')} / ${fmt(l.p95, ' ms')} (n=${l.n}) |`
    }),
    `| Cost | $${metrics.cost_usd.total} total, ${fmt(metrics.cost_usd.per_decision_turn)} per decision turn |`,
    '',
    'Pass bar:',
    '',
    ...passBar(metrics).map((b) => `- [${b.pass ? 'x' : ' '}] ${b.name}`),
    '',
  ]
  return lines.join('\n')
}
