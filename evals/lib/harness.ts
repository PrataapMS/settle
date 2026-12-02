import type { Gateway } from '@/api/client'
import { createTurnRunner, type TurnOutcome } from '@/app/turn'
import type { CallMeta, LogEntry, RouteName, State } from '@/core/schema'
import { SettleDb } from '@/store/db'
import { createRepository } from '@/store/repo'
import type { Scenario } from './scenario'

// Drives one scenario through the app's turn runner (src/app/turn.ts) headlessly, the way the
// UI would: frames are accepted as proposed and rewinds confirmed. The caller provides the
// Gateway (live Worker or mock) and IndexedDB (fake-indexeddb under Node).

export type CallKind = 'route' | 'frame' | 'decision' | 'meta'

export interface CallRecord {
  call: CallKind
  ms: number
  /** Null when the call threw before returning (timeout, network). */
  model: string | null
  prompt_version: string | null
  cost: number
  /** The first attempt failed its checks and the one repair call ran. */
  repaired: boolean
  /** Frame and decision calls: the failure reason after the repair, if it still failed. */
  failed: string | null
  route?: RouteName
  confidence?: number
  /** The call threw instead of returning; it still counts towards latency. */
  error?: string
}

export interface StepResult {
  n: number
  outcome: TurnOutcome['kind'] | 'error'
  route: RouteName | null
  confidence: number | null
  applied: boolean
  /** The engine refused the output (client replay or the Worker's checks). */
  invariant_failure: boolean
  guard_findings: number
  state: State | null
  calls: CallRecord[]
  error: string | null
}

export interface ScenarioRun {
  id: string
  title: string
  steps: StepResult[]
}

interface HarnessDeps {
  gateway: Gateway
  /** Epoch ms. */
  clock: () => number
  /** A reasoning model from the allowlist; the Worker's default when absent. */
  model?: string
}

const isInvariantFailure = (reason: string) => reason.startsWith('invariants')

/** Wraps a Gateway so every model call is timed and recorded. */
function recording(gateway: Gateway, clock: () => number, calls: CallRecord[]): Gateway {
  async function record<T extends { meta: CallMeta }>(
    call: CallKind,
    request: () => Promise<T>,
    extra: (result: T) => Partial<CallRecord> = () => ({}),
  ): Promise<T> {
    const started = clock()
    let result: T
    try {
      result = await request()
    } catch (caught) {
      calls.push({
        call,
        ms: clock() - started,
        model: null,
        prompt_version: null,
        cost: 0,
        repaired: false,
        failed: null,
        error: caught instanceof Error ? `${caught.name}: ${caught.message}` : String(caught),
      })
      throw caught
    }
    calls.push({
      call,
      ms: clock() - started,
      model: result.meta.model,
      prompt_version: result.meta.prompt_version,
      cost: result.meta.usage.cost,
      repaired: result.meta.prompt_version.split('+').some((tag) => tag.startsWith('repair@')),
      failed: null,
      ...extra(result),
    })
    return result
  }
  const failure = (result: { ok: boolean; reason?: string }) => ({
    failed: result.ok ? null : (result.reason ?? 'failed'),
  })
  return {
    ...gateway,
    route: (text, ctx, signal) =>
      record(
        'route',
        () => gateway.route(text, ctx, signal),
        (r) => ({ route: r.route, confidence: r.confidence }),
      ),
    frameTurn: (text, opts) => record('frame', () => gateway.frameTurn(text, opts), failure),
    decisionTurn: (...args) => record('decision', () => gateway.decisionTurn(...args), failure),
    meta: (question, state, signal) => record('meta', () => gateway.meta(question, state, signal)),
  }
}

export async function runScenario(scenario: Scenario, deps: HarnessDeps): Promise<ScenarioRun> {
  const db = new SettleDb(`settle-eval-${scenario.id}-${crypto.randomUUID()}`)
  const repo = createRepository(db)
  const calls: CallRecord[] = []
  const runner = createTurnRunner({
    gateway: recording(deps.gateway, deps.clock, calls),
    repo,
    now: () => new Date(deps.clock()).toISOString(),
    newDecisionId: () => crypto.randomUUID(),
    clock: deps.clock,
    model: () => deps.model ?? null,
  })

  let decisionId: string | null = null
  const steps: StepResult[] = []
  try {
    for (const [index, text] of scenario.messages.entries()) {
      const before = decisionId ? (await repo.loadDecision(decisionId))?.log.length ?? 0 : 0
      const callsBefore = calls.length
      let outcome: StepResult['outcome']
      let notStarted: string | null = null
      let error: string | null = null
      try {
        const result = await runner.send(text, decisionId)
        if (result.kind === 'frame_review') {
          decisionId = await runner.confirmFrame(result.pending)
        } else if (result.kind === 'confirm_rewind' && decisionId) {
          await runner.rewind(decisionId, result.toV)
        } else if (result.kind === 'not_started') {
          notStarted = result.reason
        }
        outcome = result.kind
      } catch (caught) {
        outcome = 'error'
        error = caught instanceof Error ? `${caught.name}: ${caught.message}` : String(caught)
      }

      const loaded = decisionId ? await repo.loadDecision(decisionId) : null
      const added: LogEntry[] = loaded ? loaded.log.slice(before) : []
      const stepCalls = calls.slice(callsBefore)
      const routeCall = stepCalls.find((c) => c.call === 'route')
      const routed = added.find((e) => 'route' in e)
      const route = routed && 'route' in routed ? routed.route : null
      steps.push({
        n: index + 1,
        outcome,
        route: route?.route ?? routeCall?.route ?? null,
        confidence: route?.confidence ?? routeCall?.confidence ?? null,
        applied: added.some((e) => e.kind === 'decision'),
        invariant_failure:
          added.some((e) => e.kind === 'failed' && isInvariantFailure(e.reason)) ||
          (notStarted !== null && isInvariantFailure(notStarted)),
        guard_findings: added.reduce(
          (sum, e) => sum + (e.kind === 'decision' ? (e.guard_findings?.length ?? 0) : 0),
          0,
        ),
        state: loaded?.state ?? null,
        calls: stepCalls,
        error,
      })
    }
  } finally {
    db.close()
    await db.delete()
  }
  return { id: scenario.id, title: scenario.title, steps }
}
