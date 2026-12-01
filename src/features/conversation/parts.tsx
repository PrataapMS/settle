import type { ReactNode } from 'react'
import { SettleMark } from '@/components/Logo'
import { Badge } from '@/components/ui/badge'
import { STATUS_LABEL, words } from '@/core/format'
import type { LoggedRoute, RecordStatus } from '@/core/schema'
import { cn } from '@/lib/utils'

// Small building blocks shared by the conversation cards (docs/08, Conversation column).

const TIME = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' })

/** The entry's local clock time; entries carry ISO 8601 with offset. */
export function clockTime(at: string): string {
  const ms = Date.parse(at)
  return Number.isNaN(ms) ? '' : TIME.format(ms)
}

export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <p
      className={cn(
        'font-mono text-[11px] leading-4 tracking-[0.08em] text-muted-foreground uppercase',
        className,
      )}
    >
      {children}
    </p>
  )
}

export function Tag({ children }: { children: ReactNode }) {
  return (
    <span className="inline-block rounded-full border px-2 font-mono text-[11px] tracking-wide whitespace-nowrap text-muted-foreground">
      {children}
    </span>
  )
}

export function StatusBadge({ status }: { status: RecordStatus }) {
  return (
    <Badge variant={status === 'ready' ? 'default' : 'secondary'}>{STATUS_LABEL[status]}</Badge>
  )
}

/** "Turn check: adds evidence · 84%"; a user override reads "you applied it". */
export function routeLabel(route: LoggedRoute): string {
  if (route.source === 'user') return `Turn check: ${words(route.route)} · you applied it`
  return `Turn check: ${words(route.route)} · ${Math.round(route.confidence * 100)}%`
}

export function UserBubble({
  eyebrow,
  text,
  mono = false,
}: {
  eyebrow: string
  text: string
  mono?: boolean
}) {
  return (
    <div className="flex justify-end">
      <div className="max-w-[82%] min-w-0 rounded-lg border bg-user-bubble px-4 py-3 wrap-anywhere max-lg:max-w-full">
        <Eyebrow className="mb-1">{eyebrow}</Eyebrow>
        <p className={cn('whitespace-pre-line', mono && 'font-mono')}>{text}</p>
      </div>
    </div>
  )
}

/** The Settle avatar beside a reply and its cards. */
export function SettleSide({ children }: { children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <div
        className="flex size-8 flex-none items-center justify-center rounded-full border bg-accent text-foreground"
        aria-hidden="true"
      >
        <SettleMark size={18} />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2.5">{children}</div>
    </div>
  )
}

/** Model text as plain paragraphs (never HTML). */
export function ReplyCard({ text, muted = false }: { text: string; muted?: boolean }) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2.5 rounded-lg border bg-card px-4.5 py-3.5 wrap-anywhere',
        muted && 'text-muted-foreground',
      )}
    >
      {text
        .split(/\n{2,}/)
        .filter((paragraph) => paragraph.trim())
        .map((paragraph, i) => (
          <p key={i} className="whitespace-pre-line">
            {paragraph}
          </p>
        ))}
    </div>
  )
}

/** The bordered card under a reply (decision update, meta, clarify, …). */
export function TurnCard({
  children,
  dashed = false,
  selected = false,
}: {
  children: ReactNode
  dashed?: boolean
  selected?: boolean
}) {
  return (
    <div
      className={cn(
        'flex flex-col gap-2 rounded-lg border px-3.5 py-3',
        dashed ? 'border-dashed bg-card' : 'bg-muted/40',
        selected && 'border-primary bg-primary/10',
      )}
    >
      {children}
    </div>
  )
}

/** A change in points as words, coloured by whether it is good news. */
export function Delta({ value, upIsGood }: { value: number | null; upIsGood: boolean }) {
  if (value === null) return null
  const text = value === 0 ? 'No change' : `${value > 0 ? 'Up' : 'Down'} ${Math.abs(value)} pts`
  const good = value === 0 ? null : value > 0 === upIsGood
  return (
    <span
      className={cn(
        'text-xs font-medium',
        good === null ? 'text-muted-foreground' : good ? 'text-up' : 'text-down',
      )}
    >
      {text}
    </span>
  )
}
