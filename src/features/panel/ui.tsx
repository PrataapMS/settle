import { CheckCircle2Icon, CircleDashedIcon, CircleHelpIcon, XCircleIcon } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'
import { Badge } from '@/components/ui/badge'
import { GATE_LABEL } from '@/core/format'
import type { GateStatus } from '@/core/schema'
import { cn } from '@/lib/utils'

// Panel building blocks (docs/08, Decision panel).

/** Option colours in frame order (tokens.css --opt-a…e). */
export const OPTION_DOT = ['bg-opt-a', 'bg-opt-b', 'bg-opt-c', 'bg-opt-d', 'bg-opt-e'] as const

export type Accent = 'adv' | 'fal' | 'real' | 'act' | 'flo' | 'dir' | 'need' | 'var'

/** A tinted box with an accent eyebrow (tokens.css .sec-box). */
export function SecBox({
  accent,
  title,
  aside,
  children,
}: {
  accent: Accent
  title: string
  aside?: ReactNode
  children: ReactNode
}) {
  return (
    <div
      className="sec-box flex flex-col gap-2"
      style={{ '--c': `var(--sec-${accent})` } as CSSProperties}
    >
      <p className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] leading-4 tracking-[0.08em] uppercase text-(--c)">
        <span>{title}</span>
        {aside}
      </p>
      {children}
    </div>
  )
}

export function List({
  items,
  ordered = false,
}: {
  items: readonly ReactNode[]
  ordered?: boolean
}) {
  const Tag = ordered ? 'ol' : 'ul'
  return (
    <Tag className={cn('flex flex-col gap-1.5 pl-5', ordered ? 'list-decimal' : 'list-disc')}>
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </Tag>
  )
}

/** A definition list of label / text pairs. */
export function Facts({ rows }: { rows: readonly [string, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,150px)_1fr] gap-x-4 gap-y-2 max-sm:grid-cols-1">
      {rows.map(([label, text]) => (
        <div key={label} className="contents">
          <dt className="pt-0.5 font-mono text-[11px] tracking-[0.06em] text-muted-foreground uppercase">
            {label}
          </dt>
          <dd>{text}</dd>
        </div>
      ))}
    </dl>
  )
}

const GATE_ICON = {
  pass: CheckCircle2Icon,
  fail: XCircleIcon,
  partial: CircleDashedIcon,
  unknown: CircleHelpIcon,
} as const

/** Gate status with an icon and a word, never colour alone. */
export function GateBadge({ status }: { status: GateStatus }) {
  const Icon = GATE_ICON[status]
  return (
    <Badge
      variant={status === 'pass' ? 'default' : status === 'fail' ? 'destructive' : 'secondary'}
      className="gap-1"
    >
      <Icon aria-hidden="true" />
      {GATE_LABEL[status]}
    </Badge>
  )
}

/** "Up 26 pts" etc. for points, or a custom unit; colour pairs with the words. */
export function DeltaText({
  value,
  upIsGood = true,
  unit = 'pts',
}: {
  value: number | null | undefined
  upIsGood?: boolean
  unit?: string
}) {
  if (value === null || value === undefined) return null
  const text =
    value === 0
      ? 'No change'
      : `${value > 0 ? 'Up' : 'Down'} ${Math.abs(value)}${unit ? ` ${unit}` : ''}`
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

export function Mono({ children }: { children: ReactNode }) {
  return <span className="font-mono">{children}</span>
}

/** A scrollable table wrapper with the panel's table style. */
export function PanelTable({ children, label }: { children: ReactNode; label?: string }) {
  return (
    <div
      className="overflow-x-auto"
      role={label ? 'region' : undefined}
      aria-label={label}
      tabIndex={label ? 0 : undefined}
    >
      <table className="w-full border-collapse text-[13.5px] leading-snug [&_td]:border-b [&_td]:px-2.5 [&_td]:py-2.5 [&_td]:align-top [&_th]:border-b [&_th]:px-2.5 [&_th]:py-2.5 [&_th]:text-left [&_th]:align-top [&_tbody_th]:font-medium [&_tfoot_td]:border-0 [&_tfoot_td]:font-semibold [&_tfoot_th]:border-0 [&_tfoot_th]:font-semibold [&_thead_th]:font-mono [&_thead_th]:text-[11px] [&_thead_th]:font-medium [&_thead_th]:tracking-[0.06em] [&_thead_th]:whitespace-nowrap [&_thead_th]:text-muted-foreground [&_thead_th]:uppercase">
        {children}
      </table>
    </div>
  )
}
