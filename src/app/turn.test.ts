import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Gateway } from '@/api/client'
import { createMockGateway } from '@/api/mock'
import { canonical } from '@/core/canonical'
import { SettleDb } from '@/store/db'
import { createRepository, type Repository } from '@/store/repo'
import { conversation, expectedFinal, expectedLog } from '@/test/fixtures'
import { createTurnRunner, type TurnDeps, type TurnOutcome } from './turn'

const main = conversation('rent-or-buy')

let db: SettleDb
let repo: Repository

beforeEach(() => {
  db = new SettleDb(`settle-test-${crypto.randomUUID()}`)
  repo = createRepository(db)
})

afterEach(async () => {
  await db.delete()
})

/** A clock that returns the given times in order, and fails if asked for more. */
function clock(times: readonly string[]): () => string {
  const queue = [...times]
  return () => {
    const next = queue.shift()
    if (!next) throw new Error('clock: no more times')
    return next
  }
}

/** Epoch ms that advance 250 ms per reading, so every call takes 250 ms. */
function ticker(): () => number {
  let t = 1_000_000
  return () => (t += 250)
}

function runner(overrides: Partial<TurnDeps> = {}) {
  return createTurnRunner({
    gateway: createMockGateway(main),
    repo,
    now: clock(main.events.map((e) => e.at)),
    newDecisionId: () => main.decision_id,
    clock: ticker(),
    ...overrides,
  })
}

/** The mock gateway with a price on every call: 100 prompt tokens, 10 completion, $0.01. */
function priced(gateway: Gateway): Gateway {
  const usage = { prompt_tokens: 100, completion_tokens: 10, cost: 0.01 }
  const withUsage = <T extends { meta: { usage: unknown } }>(result: T): T => ({
    ...result,
    meta: { ...result.meta, model: 'test/model', usage },
  })
  return {
    ...gateway,
    route: async (...args) => withUsage(await gateway.route(...args)),
    frameTurn: async (...args) => withUsage(await gateway.frameTurn(...args)),
    decisionTurn: async (...args) => withUsage(await gateway.decisionTurn(...args)),
    meta: async (...args) => withUsage(await gateway.meta(...args)),
  }
}

const telemetry = () => db.telemetry.orderBy('id').toArray()

const userText = (i: number) => (main.events[i] as { user_text: string }).user_text

function expectKind<K extends TurnOutcome['kind']>(outcome: TurnOutcome, kind: K) {
  expect(outcome.kind).toBe(kind)
  return outcome as Extract<TurnOutcome, { kind: K }>
}

/** Starts the main fixture's decision through the frame review, unchanged. */
async function start(turns: ReturnType<typeof runner>): Promise<string> {
  const review = expectKind(await turns.send(userText(0), null), 'frame_review')
  return turns.confirmFrame(review.pending)
}

describe('turn orchestrator', () => {
  it('drives the main fixture to its expected log and final state', async () => {
    const turns = runner()

    const id = await start(turns)
    expectKind(await turns.send(userText(1), id), 'decision')
    expectKind(await turns.send(userText(2), id), 'clarify')
    expectKind(await turns.send(userText(3), id), 'decision')
    const meta = expectKind(await turns.send('/transparency', id), 'meta')
    await turns.grade(id, 'p2', 'held')

    expect(meta.command).toBe('transparency')
    const stored = await repo.loadDecision(id)
    // Byte for byte as canonical JSON, the form the hashes cover (log.json has sorted keys).
    expect(canonical(stored?.log)).toBe(canonical(expectedLog('rent-or-buy')))
    expect(stored?.state).toEqual(expectedFinal('rent-or-buy'))
  })

  it('writes nothing for a vague first message', async () => {
    const turns = runner()

    expect(await turns.send('hmm', null)).toEqual({ kind: 'too_vague' })
    expect(await repo.listDecisions()).toEqual([])
  })

  it('writes nothing when the first turn fails its checks', async () => {
    const gateway = createMockGateway(main)
    const broken: Gateway = {
      ...gateway,
      frameTurn: async (text, opts) => {
        const result = await gateway.frameTurn(text, opts)
        if (result.ok) result.output.frame.criteria[0]!.weight += 15
        return result
      },
    }

    const outcome = await runner({ gateway: broken }).send(userText(0), null)

    expect(expectKind(outcome, 'not_started').reason).toMatch(/weights_sum_100/)
    expect(await repo.listDecisions()).toEqual([])
  })

  it('sends a starter with the first message only, and logs nothing about it', async () => {
    const gateway = createMockGateway(main)
    const starters: unknown[] = []
    const watched: Gateway = {
      ...gateway,
      frameTurn: (text, opts) => {
        starters.push(opts?.starter)
        return gateway.frameTurn(text, opts)
      },
    }
    const turns = runner({ gateway: watched })

    const review = expectKind(
      await turns.send(userText(0), null, { starter: 'rent_or_buy' }),
      'frame_review',
    )
    const id = await turns.confirmFrame(review.pending)
    expectKind(await turns.send(userText(1), id, { starter: 'rent_or_buy' }), 'decision')

    expect(starters).toEqual(['rent_or_buy'])
    expect(JSON.stringify((await repo.loadDecision(id))?.log)).not.toContain('starter')
  })

  it('logs the first turn plus a frame edit when the user changed the frame', async () => {
    const turns = runner({ now: clock(['2026-10-30T10:12:00+05:30', '2026-10-30T10:13:00+05:30']) })
    const review = expectKind(await turns.send(userText(0), null), 'frame_review')

    const id = await turns.confirmFrame(review.pending, {
      labels: [{ kind: 'option', id: 'rent', label: 'Keep renting' }],
    })

    const stored = await repo.loadDecision(id)
    expect(stored?.log.map((e) => e.kind)).toEqual(['decision', 'frame_edit'])
    expect(stored?.state.v).toBe(2)
  })

  it('asks before applying a low-confidence route, then logs a comment', async () => {
    const gateway = createMockGateway(main)
    const unsure: Gateway = {
      ...gateway,
      route: async (text, ctx) => ({ ...(await gateway.route(text, ctx)), confidence: 0.58 }),
    }
    const turns = runner({ gateway: unsure })
    const id = await start(turns)

    const asked = expectKind(await turns.send(userText(1), id), 'confirm_low_confidence')
    const comment = await turns.resolveLowConfidence(id, asked.text, asked.route, false)

    const { log } = (await repo.loadDecision(id))!
    expect(expectKind(comment, 'clarify').state.v).toBe(1)
    expect(log.at(-1)).toMatchObject({ kind: 'clarify', user_choice: 'comment' })
  })

  it('applies a low-confidence route when the user says yes, as source "user"', async () => {
    const gateway = createMockGateway(main)
    const unsure: Gateway = {
      ...gateway,
      route: async (text, ctx) => ({ ...(await gateway.route(text, ctx)), confidence: 0.58 }),
    }
    const turns = runner({ gateway: unsure })
    const id = await start(turns)

    const asked = expectKind(await turns.send(userText(1), id), 'confirm_low_confidence')
    const applied = await turns.resolveLowConfidence(id, asked.text, asked.route, true)

    expect(expectKind(applied, 'decision').state.v).toBe(2)
    expect((await repo.loadDecision(id))!.log.at(-1)).toMatchObject({
      route: { route: 'adds_evidence', confidence: 0.58, source: 'user' },
    })
  })

  it('keeps the version on a vague message and applies it on "apply it anyway"', async () => {
    const turns = runner()
    const id = await start(turns)
    expectKind(await turns.send(userText(1), id), 'decision')

    const clarify = expectKind(await turns.send(userText(2), id), 'clarify')
    const seq = (await repo.loadDecision(id))!.log.length
    const override = await turns.applyAnyway(id, seq)

    expect(clarify.state.v).toBe(2)
    expect(expectKind(override, 'decision').state.v).toBe(3)
    expect((await repo.loadDecision(id))!.log.at(-1)).toMatchObject({
      kind: 'decision',
      route: { route: 'adds_evidence', confidence: 1, source: 'user' },
      override_of: seq,
    })
  })

  it('logs a failed turn when the output breaks an invariant, and keeps the version', async () => {
    const gateway = createMockGateway(main)
    const broken: Gateway = {
      ...gateway,
      decisionTurn: async (...args) => {
        const result = await gateway.decisionTurn(...args)
        if (result.ok) result.output.record.scores.confidence = 140
        return result
      },
    }
    const turns = runner({ gateway: broken })
    const id = await start(turns)

    const outcome = expectKind(await turns.send(userText(1), id), 'failed')

    expect(outcome.reason).toMatch(/^invariants: /)
    expect(outcome.prose).toBeTruthy()
    expect(outcome.state.v).toBe(1)
    expect((await repo.loadDecision(id))!.log.at(-1)).toMatchObject({ kind: 'failed' })
  })

  it('logs a failed turn the Worker reported, with its prose for the card', async () => {
    const gateway = createMockGateway({ events: main.events.slice(0, 1) })
    const turns = runner({ gateway })
    const id = await start(turns)

    const outcome = expectKind(
      await turns.send('We would stay at least seven years here.', id),
      'failed',
    )

    expect(outcome).toMatchObject({ reason: 'mock_exhausted', state: { v: 1 } })
  })

  it('retries a failed turn with its message and route', async () => {
    let broken = true
    const gateway = createMockGateway(main)
    const flaky: Gateway = {
      ...gateway,
      decisionTurn: async (...args) =>
        broken
          ? {
              ok: false,
              reason: 'schema',
              prose: null,
              meta: (await gateway.route('x', { no_decision: true })).meta,
            }
          : gateway.decisionTurn(...args),
    }
    const turns = runner({ gateway: flaky })
    const id = await start(turns)
    expectKind(await turns.send(userText(1), id), 'failed')
    broken = false

    const retried = await turns.retry(id, 2)

    expect(expectKind(retried, 'decision').state.v).toBe(2)
    expect((await repo.loadDecision(id))!.log.at(-1)).toMatchObject({
      kind: 'decision',
      user_text: userText(1),
      route: { route: 'adds_evidence', confidence: 0.84, source: 'jev' },
    })
  })

  it('reports each stage of a decision turn', async () => {
    const stages: string[] = []
    const turns = runner({ onStage: (stage) => stages.push(stage) })
    const id = await start(turns)
    stages.length = 0

    await turns.send(userText(1), id)

    expect(stages).toEqual(['checking', 'reasoning', 'validating'])
  })

  it('asks before a /rewind and writes nothing until confirmed', async () => {
    const turns = runner()
    const id = await start(turns)
    expectKind(await turns.send(userText(1), id), 'decision')

    expect(await turns.send('/rewind v1', id)).toEqual({ kind: 'confirm_rewind', toV: 1 })
    expect((await repo.loadDecision(id))!.state.v).toBe(2)

    const rewound = await turns.rewind(id, 1)
    expect(rewound).toMatchObject({ v: 3, cause: 'rewind', base_v: 1 })
  })

  it('answers a free-form meta question without changing the version', async () => {
    const gateway = createMockGateway(main)
    const metaRoute: Gateway = {
      ...gateway,
      route: async (text, ctx) => {
        const routed = await gateway.route(text, ctx)
        return ctx.no_decision ? routed : { ...routed, route: 'meta' }
      },
    }
    const turns = runner({ gateway: metaRoute })
    const id = await start(turns)

    const outcome = expectKind(await turns.send('Why is risk so high?', id), 'meta')

    expect(outcome.answer).toBeTruthy()
    expect(outcome.state.v).toBe(1)
  })

  describe('telemetry', () => {
    it('writes a row per model call, holding the first two until the frame is accepted', async () => {
      const gateway = createMockGateway(main)
      const metaRoute: Gateway = {
        ...gateway,
        route: async (text, ctx) => {
          const routed = await gateway.route(text, ctx)
          return text.startsWith('Why') ? { ...routed, route: 'meta' } : routed
        },
      }
      const turns = runner({ gateway: priced(metaRoute) })

      const review = expectKind(await turns.send(userText(0), null), 'frame_review')
      expect(await telemetry()).toEqual([])
      const id = await turns.confirmFrame(review.pending)
      await turns.send(userText(1), id)
      await turns.send('Why is risk so high?', id)
      await turns.send('/transparency', id)

      const rows = await telemetry()
      expect(rows.map((row) => row.call)).toEqual([
        'route',
        'frame',
        'route',
        'decision',
        'route',
        'meta',
      ])
      expect(rows[0]).toEqual({
        id: 1,
        decision_id: id,
        call: 'route',
        at: 1_000_250,
        model: 'test/model',
        prompt_tokens: 100,
        completion_tokens: 10,
        cost: 0.01,
        latency_ms: 250,
      })
      expect(rows.every((row) => row.decision_id === id && row.latency_ms === 250)).toBe(true)
    })

    it('drops the held rows when no decision starts', async () => {
      const gateway = createMockGateway(main)
      const broken: Gateway = {
        ...gateway,
        frameTurn: async (text, opts) => {
          const result = await gateway.frameTurn(text, opts)
          if (result.ok) result.output.frame.criteria[0]!.weight += 15
          return result
        },
      }

      await runner().send('hmm', null)
      await runner({ gateway: broken }).send(userText(0), null)

      expect(await telemetry()).toEqual([])
    })

    it('records a failed decision turn, which still cost a call', async () => {
      const gateway = createMockGateway({ events: main.events.slice(0, 1) })
      const turns = runner({ gateway: priced(gateway) })
      const id = await start(turns)

      await turns.send('We would stay at least seven years here.', id)

      expect((await telemetry()).map((row) => [row.call, row.cost])).toEqual([
        ['route', 0.01],
        ['frame', 0.01],
        ['route', 0.01],
        ['decision', 0.01],
      ])
    })

    it('never fails a turn when telemetry cannot be stored', async () => {
      const turns = runner({
        repo: {
          ...repo,
          addTelemetry: () => Promise.reject(new Error('quota')),
        },
      })
      const id = await start(turns)

      expectKind(await turns.send(userText(1), id), 'decision')
    })
  })
})
