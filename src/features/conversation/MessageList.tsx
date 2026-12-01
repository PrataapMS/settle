import { useEffect, useMemo, useRef } from 'react'
import { useConversation } from '@/app/conversation'
import { useView, type SectionId } from '@/app/view-store'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useCountdown } from '@/lib/use-countdown'
import { ruleRouter } from '@/api/rule-router'
import { metaAnswer } from './meta-templates'
import { duePredictions } from './due-predictions'
import { useNow } from '@/lib/use-now'
import { RUNG_LABEL } from '@/core/format'
import { replay } from '@/core/replay'
import type { DecisionEntry, LogEntry, State } from '@/core/schema'
import type { LoadedDecision } from '@/store/repo'
import {
  clockTime,
  Delta,
  Eyebrow,
  ReplyCard,
  routeLabel,
  SettleSide,
  StatusBadge,
  Tag,
  TurnCard,
  UserBubble,
} from './parts'

const STAGE_TEXT = {
  checking: 'Checking the message…',
  reasoning: 'Reasoning…',
  validating: 'Validating…',
} as const

const META_SECTIONS: { id: SectionId; label: string }[] = [
  { id: 'stress', label: 'Assumptions' },
  { id: 'clearance', label: 'Clearance' },
  { id: 'stress', label: 'Break conditions' },
  { id: 'changes', label: 'What changed' },
  { id: 'predictions', label: 'Predictions' },
  { id: 'state', label: 'Decision state' },
]

/** For each entry (by index), the version current after it, and each version's state. */
function useVersions(log: readonly LogEntry[]) {
  return useMemo(() => {
    const { versions, entries } = replay(log)
    const created = new Map(entries.map((entry, i) => [entry.seq, i + 1]))
    const after: number[] = []
    for (const entry of log) after.push(created.get(entry.seq) ?? after.at(-1) ?? 0)
    return { versions, after, createdBy: created }
  }, [log])
}

export function MessageList({ decision }: { decision: LoadedDecision | null }) {
  const notice = useConversation((s) => s.notice)
  const pending = useConversation((s) => s.pending)
  const lowConfidence = useConversation((s) => s.lowConfidence)
  const focusSeq = useConversation((s) => s.focusSeq)
  const listRef = useRef<HTMLDivElement>(null)

  // Move focus to the newest turn card once it has rendered (docs/08, Accessibility).
  useEffect(() => {
    if (focusSeq === null) return
    const card = listRef.current?.querySelector<HTMLElement>(`[data-seq="${focusSeq}"]`)
    if (!card) return
    card.focus()
    card.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
  }, [focusSeq, decision?.log.length])

  useEffect(() => {
    if (pending) listRef.current?.lastElementChild?.scrollIntoView?.({ block: 'end' })
  }, [pending])

  return (
    <div ref={listRef} className="mx-auto flex max-w-[760px] flex-col gap-[22px]">
      {decision && <Entries decision={decision} />}
      {decision && <DuePredictions decision={decision} />}
      {notice && <NoticeItem />}
      {lowConfidence && <LowConfidenceItem text={lowConfidence.text} />}
      {pending && (
        <article className="flex flex-col gap-3" aria-live="polite" aria-busy="true">
          <UserBubble eyebrow="You" text={pending.text} mono={pending.text.startsWith('/')} />
          <SettleSide>
            <div className="flex flex-col gap-2.5 rounded-lg border bg-card px-4.5 py-4">
              <Eyebrow>{STAGE_TEXT[pending.stage]}</Eyebrow>
              <Skeleton className="h-3 w-[92%]" />
              <Skeleton className="h-3 w-[78%]" />
              <Skeleton className="h-3 w-[85%]" />
            </div>
          </SettleSide>
        </article>
      )}
    </div>
  )
}

function Entries({ decision }: { decision: LoadedDecision }) {
  const { log, state } = decision
  const { versions, after, createdBy } = useVersions(log)
  const lastDecisionSeq = log.findLast((e) => e.kind === 'decision')?.seq ?? 0

  return log.map((entry, i) => {
    const v = after[i]!
    const props = { entry, v, seq: entry.seq }
    switch (entry.kind) {
      case 'decision':
        return (
          <DecisionItem
            key={entry.seq}
            entry={entry}
            v={createdBy.get(entry.seq) ?? v}
            state={versions[(createdBy.get(entry.seq) ?? v) - 1]!}
            latestV={state.v}
          />
        )
      case 'meta':
        return (
          <MetaItem
            key={entry.seq}
            {...props}
            text={entry.user_text}
            route={entry.route}
            state={v === state.v ? state : versions[v - 1]!}
            previous={versions[v - 2] ?? null}
          />
        )
      case 'clarify':
        return (
          <ClarifyItem
            key={entry.seq}
            {...props}
            entry={entry}
            questions={entry.seq === log.length ? questionsOf(log) : []}
            canApply={entry.seq > lastDecisionSeq && entry.seq === log.length}
          />
        )
      case 'failed':
        return (
          <FailedItem key={entry.seq} {...props} entry={entry} canRetry={i === log.length - 1} />
        )
      default:
        return <SystemLine key={entry.seq} entry={entry} state={versions[v - 1]!} v={v} />
    }
  })
}

function questionsOf(log: readonly LogEntry[]): string[] {
  const last = log.findLast((e): e is DecisionEntry => e.kind === 'decision')
  return last?.output.record.needs_answers ?? []
}

function DecisionItem({
  entry,
  v,
  state,
  latestV,
}: {
  entry: DecisionEntry
  v: number
  state: State
  latestV: number
}) {
  const selectedV = useView((s) => s.selectedV)
  const selectVersion = useView((s) => s.selectVersion)
  const showView = useView((s) => s.showView)
  const shown = (selectedV ?? latestV) === v
  const totals = state.frame.options.map((o) => `${o.label} ${state.totals[o.id] ?? 0}`).join(' · ')

  return (
    <article
      data-seq={entry.seq}
      tabIndex={-1}
      aria-label={`Turn ${v}`}
      className="flex flex-col gap-3 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <UserBubble eyebrow={`You · turn ${v} · ${clockTime(entry.at)}`} text={entry.user_text} />
      <SettleSide>
        <ReplyCard text={entry.output.record.reply} />
        <TurnCard selected={shown}>
          <div className="flex flex-wrap items-center gap-2">
            <Eyebrow className="text-primary">Decision update · turn {v}</Eyebrow>
            <StatusBadge status={state.status} />
            <Tag>{routeLabel(entry.route)}</Tag>
          </div>
          <p className="leading-snug font-semibold">{state.verdict}</p>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[13px]">
            <span>
              Confidence <span className="font-mono">{state.scores.confidence}%</span>{' '}
              <Delta value={state.deltas?.confidence ?? null} upIsGood />
            </span>
            <span>
              Risk <span className="font-mono">{state.scores.risk}%</span>{' '}
              <Delta value={state.deltas?.risk ?? null} upIsGood={false} />
            </span>
            <span className="font-mono">{totals}</span>
            <span>
              Ceiling <span className="font-mono">{RUNG_LABEL[state.ceiling]}</span>
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-muted-foreground">{state.summary}</p>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              aria-pressed={shown}
              onClick={() => {
                selectVersion(v === latestV ? null : v)
                showView('decision')
              }}
            >
              {shown ? 'Shown in panel' : 'Show in panel'}
            </Button>
          </div>
        </TurnCard>
      </SettleSide>
    </article>
  )
}

function MetaItem({
  seq,
  v,
  text,
  route,
  state,
  previous,
}: {
  seq: number
  v: number
  text: string
  route: DecisionEntry['route']
  state: State
  previous: State | null
}) {
  const modelAnswer = useConversation((s) => s.answers[seq])
  const rule = ruleRouter(text)
  const answer =
    modelAnswer ?? (rule?.kind === 'meta' ? metaAnswer(rule.command, state, previous) : undefined)
  const openSection = useView((s) => s.openSection)

  return (
    <article data-seq={seq} tabIndex={-1} className="flex flex-col gap-3 rounded-lg outline-none">
      <UserBubble eyebrow="You · meta" text={text} mono={text.startsWith('/')} />
      <SettleSide>
        <ReplyCard
          text={
            answer ??
            `This message is about the analysis, not the decision, so the decision state stays exactly as it was at v${v}. It is logged as a meta turn and changes no belief, score or prediction.\n\nPick a part of the panel to inspect below.`
          }
        />
        <TurnCard>
          <div className="flex flex-wrap items-center gap-2">
            <Eyebrow className="text-primary">Meta turn</Eyebrow>
            <Tag>Decision state unchanged · v{v}</Tag>
            <Tag>{routeLabel(route)}</Tag>
          </div>
          <div className="flex flex-wrap gap-2">
            {META_SECTIONS.map((section) => (
              <Button
                key={section.label}
                variant="outline"
                size="sm"
                className="min-h-11"
                onClick={() => openSection(section.id)}
              >
                {section.label}
              </Button>
            ))}
          </div>
        </TurnCard>
      </SettleSide>
    </article>
  )
}

function ClarifyItem({
  seq,
  v,
  entry,
  questions,
  canApply,
}: {
  seq: number
  v: number
  entry: Extract<LogEntry, { kind: 'clarify' }>
  questions: string[]
  canApply: boolean
}) {
  const setDraft = useConversation((s) => s.setDraft)
  const applyAnyway = useConversation((s) => s.applyAnyway)
  const comment = entry.user_choice === 'comment'

  return (
    <article data-seq={seq} tabIndex={-1} className="flex flex-col gap-3 rounded-lg outline-none">
      <UserBubble eyebrow="You" text={entry.user_text} />
      <SettleSide>
        <ReplyCard
          text={
            comment
              ? 'Kept as a comment, so the decision is unchanged.'
              : `That doesn't change anything I can act on yet, so the decision stays at v${v}.\n\nTo move it forward, answer one of these, or tell me what you want to change and why:`
          }
        />
        <TurnCard dashed>
          <div className="flex flex-wrap items-center gap-2">
            <Eyebrow className="text-sec-need">{comment ? 'Comment' : 'Not applied'}</Eyebrow>
            <Tag>{routeLabel(entry.route)}</Tag>
            <Tag>State stays v{v}</Tag>
          </div>
          {!comment && questions.length > 0 && (
            <div className="flex flex-col gap-2">
              {questions.map((question) => (
                <Button
                  key={question}
                  variant="outline"
                  className="h-auto min-h-11 justify-start py-2.5 text-left whitespace-normal"
                  onClick={() => setDraft(`On "${question}": `)}
                >
                  {question}
                </Button>
              ))}
            </div>
          )}
          {!comment && canApply && (
            <Button
              variant="link"
              className="h-auto self-start px-0"
              onClick={() => void applyAnyway(seq)}
            >
              It is relevant: apply it anyway
            </Button>
          )}
        </TurnCard>
      </SettleSide>
    </article>
  )
}

function FailedItem({
  seq,
  entry,
  canRetry,
}: {
  seq: number
  entry: Extract<LogEntry, { kind: 'failed' }>
  canRetry: boolean
}) {
  const prose = useConversation((s) => s.failedProse[seq])
  const retry = useConversation((s) => s.retry)

  return (
    <article data-seq={seq} tabIndex={-1} className="flex flex-col gap-3 rounded-lg outline-none">
      <UserBubble eyebrow="You" text={entry.user_text} />
      <SettleSide>
        {prose && <ReplyCard text={prose} muted />}
        <TurnCard dashed>
          <Eyebrow className="text-sec-need">Not applied</Eyebrow>
          <p className="text-sm">The analysis did not pass checks, so nothing changed.</p>
          {canRetry && (
            <Button
              variant="outline"
              size="sm"
              className="min-h-11 self-start"
              onClick={() => void retry(seq)}
            >
              Retry
            </Button>
          )}
        </TurnCard>
      </SettleSide>
    </article>
  )
}

function SystemLine({ entry, state, v }: { entry: LogEntry; state: State; v: number }) {
  const text = (() => {
    switch (entry.kind) {
      case 'frame_edit':
        return `You edited the frame · v${v}`
      case 'frame_accept':
        return `You accepted the proposed frame change · v${v}`
      case 'frame_dismiss':
        return 'You dismissed the proposed frame change'
      case 'rewind':
        return `You restored v${state.base_v ?? '?'} as v${v}`
      case 'grade': {
        const prediction = state.predictions.find((p) => p.id === entry.prediction_id)
        const word = { held: 'held', missed: 'did not hold', open: 'too early to tell' }[
          entry.status
        ]
        return `You graded a prediction${prediction ? ` from v${prediction.made_in}` : ''}: ${word}`
      }
      default:
        return null
    }
  })()
  if (!text) return null
  return (
    <p
      data-seq={entry.seq}
      tabIndex={-1}
      className="text-center font-mono text-xs text-muted-foreground outline-none"
    >
      {text} · {clockTime(entry.at)}
    </p>
  )
}

const DUE_DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })

/** Asks about predictions whose check date has passed, once each (docs/08, Due prediction). */
function DuePredictions({ decision }: { decision: LoadedDecision }) {
  const now = useNow()
  const grade = useConversation((s) => s.grade)
  const due = duePredictions(decision.state, decision.log, now)

  return due.map((prediction) => (
    <article
      key={prediction.id}
      aria-label={`Prediction from v${prediction.made_in}`}
      className="flex flex-col gap-3"
    >
      <SettleSide>
        <TurnCard>
          <div className="flex flex-wrap items-center gap-2">
            <Eyebrow className="text-primary">Prediction due</Eyebrow>
            <Tag>
              v{prediction.made_in} · checked {DUE_DATE.format(Date.parse(prediction.check_at))}
            </Tag>
          </div>
          <p>{prediction.text}</p>
          <p className="text-[13px] text-muted-foreground">
            Did it hold? Your answer sets Settle's calibration.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              className="min-h-11"
              onClick={() => void grade(prediction.id, 'held')}
            >
              Held
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => void grade(prediction.id, 'missed')}
            >
              Did not hold
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => void grade(prediction.id, 'open')}
            >
              Too early
            </Button>
          </div>
        </TurnCard>
      </SettleSide>
    </article>
  ))
}

function NoticeItem() {
  const notice = useConversation((s) => s.notice)!
  const send = useConversation((s) => s.send)
  const error = notice.kind === 'error' ? notice.error : null
  const wait = useCountdown(
    error?.retryAfterS != null && notice.kind === 'error'
      ? notice.at + error.retryAfterS * 1000
      : null,
  )
  const reply =
    notice.kind === 'too_vague'
      ? 'Tell me what you\'re deciding between, for example "rent or buy a flat in Pune", and what matters to you.'
      : notice.kind === 'not_started'
        ? (notice.prose ?? 'The first analysis did not pass checks, so nothing was saved.')
        : notice.error.message

  return (
    <article className="flex flex-col gap-3" aria-live="polite">
      <UserBubble eyebrow="You" text={notice.text} mono={notice.text.startsWith('/')} />
      <SettleSide>
        <ReplyCard text={reply} muted={notice.kind !== 'too_vague'} />
        {notice.kind !== 'too_vague' && (
          <TurnCard dashed>
            <Eyebrow className="text-sec-need">Not applied</Eyebrow>
            <p className="text-sm">
              {notice.kind === 'not_started'
                ? 'The analysis did not pass checks, so no decision was saved.'
                : 'Nothing was saved.'}
              {error?.requestId ? ` Reference: ${error.requestId}.` : ''}
            </p>
            {!error?.blocksSending && (
              <Button
                variant="outline"
                size="sm"
                className="min-h-11 self-start"
                disabled={wait > 0}
                onClick={() => void send(notice.text)}
              >
                {wait > 0 ? `Retry in ${wait} s` : 'Retry'}
              </Button>
            )}
          </TurnCard>
        )}
      </SettleSide>
    </article>
  )
}

function LowConfidenceItem({ text }: { text: string }) {
  const resolve = useConversation((s) => s.resolveLowConfidence)

  return (
    <article className="flex flex-col gap-3" aria-live="polite">
      <UserBubble eyebrow="You" text={text} />
      <SettleSide>
        <TurnCard dashed>
          <Eyebrow className="text-sec-need">Should this update the decision?</Eyebrow>
          <p className="text-sm">I'm not sure this message is meant to change the analysis.</p>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="min-h-11" onClick={() => void resolve(true)}>
              Yes, apply it
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="min-h-11"
              onClick={() => void resolve(false)}
            >
              No, just a comment
            </Button>
          </div>
        </TurnCard>
      </SettleSide>
    </article>
  )
}
