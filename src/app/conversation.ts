import { createContext, useContext } from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import type { Gateway } from '@/api/client'
import type { FrameEditChanges, LoggedRoute, PredictionStatus } from '@/core/schema'
import type { StarterId } from '@/core/starters'
import { localIso } from '@/lib/time'
import type { Repository } from '@/store/repo'
import type { SettingsStore } from '@/store/settings'
import { errorInfo, type ErrorInfo } from './errors'
import { createTurnRunner, type PendingFrame, type TurnOutcome, type TurnStage } from './turn'

// What the conversation shows beyond the log: the turn in flight, the dialogs it opens and the
// replies that are never logged (docs/02: nothing is written until the outcome is known).

export interface ConversationDeps {
  gateway: Gateway
  repo: Repository
  settings: SettingsStore
  now?: () => string
  newDecisionId?: () => string
  /** Epoch ms, for retry countdowns and telemetry. */
  clock?: () => number
}

/** A reply shown once, for a message that wrote nothing (no decision yet, or an error). */
export type Notice =
  | { kind: 'too_vague'; text: string }
  | { kind: 'not_started'; text: string; prose: string | null }
  | { kind: 'error'; text: string; error: ErrorInfo; at: number }

export interface ConversationState {
  draft: string
  /** The starter frame picked for the next new decision; cleared once its frame turn starts. */
  starter: StarterId | null
  /** The message in flight and how far it got; null when idle. */
  pending: { text: string; stage: TurnStage } | null
  notice: Notice | null
  frameReview: PendingFrame | null
  lowConfidence: { text: string; route: LoggedRoute } | null
  rewindTo: number | null
  /** Free-form meta answers and failed-turn prose by entry seq; not logged, so lost on reload. */
  answers: Record<number, string>
  failedProse: Record<number, string>
  /** The entry to move focus to after a turn (docs/08, Accessibility). */
  focusSeq: number | null
  /** Sending is refused (daily quota or global budget) until `until` (epoch ms). */
  blocked: { error: ErrorInfo; until: number } | null
  /** The connection to /api, for settings and usage. */
  gateway: Gateway

  setDraft: (draft: string) => void
  setStarter: (starter: StarterId | null) => void
  send: (text?: string) => Promise<void>
  confirmFrame: (changes?: FrameEditChanges) => Promise<void>
  cancelFrame: () => void
  resolveLowConfidence: (apply: boolean) => Promise<void>
  applyAnyway: (clarifySeq: number) => Promise<void>
  retry: (failedSeq: number) => Promise<void>
  confirmRewind: (confirmed: boolean) => Promise<void>
  /** "Restore this version" from the panel: asks first, like /rewind. */
  askRewind: (toV: number) => void
  grade: (predictionId: string, status: PredictionStatus) => Promise<void>
  acceptProposal: () => Promise<void>
  dismissProposal: () => Promise<void>
  editFrame: (changes: FrameEditChanges) => Promise<void>
  dismissNotice: () => void
}

export function createConversationStore({
  gateway,
  repo,
  settings,
  now = () => localIso(),
  newDecisionId = () => `dec_${crypto.randomUUID()}`,
  clock = () => Date.now(),
}: ConversationDeps) {
  const current = () => settings.getState().current_decision

  return createStore<ConversationState>()((set, get) => {
    // Opening another decision drops the cards that belonged to the previous one.
    settings.subscribe((next, prev) => {
      if (next.current_decision !== prev.current_decision) {
        set({
          starter: null,
          notice: null,
          lowConfidence: null,
          rewindTo: null,
          answers: {},
          failedProse: {},
        })
      }
    })

    const runner = createTurnRunner({
      // The turn check asks for Jev when the user turned it on (Settings).
      gateway: {
        ...gateway,
        route: (text, ctx, signal) =>
          gateway.route(text, ctx, signal, { jev: settings.getState().jev_enabled }),
      },
      repo,
      now,
      newDecisionId,
      clock,
      model: () => settings.getState().model,
      onStage: (stage) => {
        const pending = get().pending
        if (pending) set({ pending: { ...pending, stage } })
        // The frame turn has started, so the starter is spent (it stays for a too-vague message).
        if (stage === 'reasoning' && current() === null) set({ starter: null })
      },
    })

    /** Runs one step with the pending card up, then records what the UI must show next. */
    async function run(text: string, step: () => Promise<TurnOutcome | void>): Promise<void> {
      set({ pending: { text, stage: 'checking' }, notice: null })
      try {
        const outcome = await step()
        if (outcome) await apply(text, outcome)
      } catch (error) {
        const info = errorInfo(error)
        const at = clock()
        set({ notice: { kind: 'error', text, error: info, at } })
        if (info.blocksSending) {
          set({ blocked: { error: info, until: at + (info.retryAfterS ?? 3600) * 1000 } })
        }
      } finally {
        set({ pending: null })
      }
    }

    async function apply(text: string, outcome: TurnOutcome): Promise<void> {
      const id = current()
      const lastSeq = async () => (id ? ((await repo.loadDecision(id))?.log.length ?? null) : null)
      switch (outcome.kind) {
        case 'too_vague':
          set({ notice: { kind: 'too_vague', text } })
          return
        case 'not_started':
          set({ notice: { kind: 'not_started', text, prose: outcome.prose } })
          return
        case 'frame_review':
          set({ frameReview: outcome.pending })
          return
        case 'confirm_low_confidence':
          set({ lowConfidence: { text: outcome.text, route: outcome.route } })
          return
        case 'confirm_rewind':
          set({ rewindTo: outcome.toV })
          return
        case 'meta': {
          const seq = await lastSeq()
          if (seq !== null && outcome.answer !== null) {
            set({ answers: { ...get().answers, [seq]: outcome.answer } })
          }
          set({ focusSeq: seq })
          return
        }
        case 'failed': {
          const seq = await lastSeq()
          if (seq !== null && outcome.prose !== null) {
            set({ failedProse: { ...get().failedProse, [seq]: outcome.prose } })
          }
          set({ focusSeq: seq })
          return
        }
        case 'clarify':
        case 'decision':
          set({ focusSeq: await lastSeq() })
          return
      }
    }

    return {
      draft: '',
      starter: null,
      pending: null,
      notice: null,
      frameReview: null,
      lowConfidence: null,
      rewindTo: null,
      answers: {},
      failedProse: {},
      focusSeq: null,
      blocked: null,
      gateway,

      setDraft: (draft) => set({ draft }),

      setStarter: (starter) => set({ starter }),

      async send(textArg) {
        const text = (textArg ?? get().draft).trim()
        const blocked = get().blocked
        if (blocked && blocked.until > clock()) return
        if (!text || get().pending) return
        set({ draft: '' })
        const starter = current() === null ? get().starter : null
        await run(text, () => runner.send(text, current(), starter ? { starter } : {}))
      },

      async confirmFrame(changes) {
        const pending = get().frameReview
        if (!pending) return
        set({ frameReview: null })
        await run(pending.text, async () => {
          const id = await runner.confirmFrame(pending, changes)
          settings.getState().update({ current_decision: id })
          set({ focusSeq: 1 })
        })
      },

      cancelFrame: () => set({ frameReview: null }),

      async resolveLowConfidence(applyIt) {
        const asked = get().lowConfidence
        const id = current()
        if (!asked || !id) return
        set({ lowConfidence: null })
        await run(asked.text, () =>
          runner.resolveLowConfidence(id, asked.text, asked.route, applyIt),
        )
      },

      async applyAnyway(clarifySeq) {
        const id = current()
        const entry = id ? (await repo.loadDecision(id))?.log[clarifySeq - 1] : undefined
        if (!id || entry?.kind !== 'clarify') return
        await run(entry.user_text, () => runner.applyAnyway(id, clarifySeq))
      },

      async retry(failedSeq) {
        const id = current()
        const entry = id ? (await repo.loadDecision(id))?.log[failedSeq - 1] : undefined
        if (!id || entry?.kind !== 'failed') return
        await run(entry.user_text, () => runner.retry(id, failedSeq))
      },

      async confirmRewind(confirmed) {
        const toV = get().rewindTo
        const id = current()
        set({ rewindTo: null })
        if (!confirmed || toV === null || !id) return
        await run(`/rewind v${toV}`, async () => {
          await runner.rewind(id, toV)
          set({ focusSeq: (await repo.loadDecision(id))?.log.length ?? null })
        })
      },

      askRewind: (toV) => set({ rewindTo: toV }),

      async grade(predictionId, status) {
        const id = current()
        if (id) await runner.grade(id, predictionId, status)
      },

      async acceptProposal() {
        const id = current()
        if (id) await runner.acceptProposal(id)
      },

      async dismissProposal() {
        const id = current()
        if (id) await runner.dismissProposal(id)
      },

      async editFrame(changes) {
        const id = current()
        if (id) await runner.editFrame(id, changes)
      },

      dismissNotice: () => set({ notice: null }),
    }
  })
}

export type ConversationStore = ReturnType<typeof createConversationStore>

export const ConversationContext = createContext<ConversationStore | null>(null)

/** Reads the conversation store from <ConversationContext>. */
export function useConversation<T>(selector: (state: ConversationState) => T): T {
  const store = useContext(ConversationContext)
  if (!store) throw new Error('useConversation must be used inside <ConversationContext>')
  return useStore(store, selector)
}
