import { AlertTriangleIcon, MoreHorizontalIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useConversation } from '@/app/conversation'
import { useView } from '@/app/view-store'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Progress } from '@/components/ui/progress'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { LogEntry, StakesRegister } from '@/core/schema'
import { StatusBadge, Tag, clockTime } from '@/features/conversation/parts'
import { formatValue } from '@/core/format'
import { settingsStore } from '@/store'
import { copyFormatted, copyJson, copyMarkdown } from './copy'
import type { PanelData } from './use-panel'

const STAKES: Record<StakesRegister, string> = {
  conversational: 'Conversational',
  'personal-low': 'Personal · low stakes',
  'personal-financial-high': 'Financial · high stakes',
  'work-high': 'Work · high stakes',
  'health-safety-high': 'Health or safety · high stakes',
}

const STAGE_PROGRESS = { checking: 25, reasoning: 60, validating: 90 } as const

export function PanelHeader({ panel, log }: { panel: PanelData; log: readonly LogEntry[] }) {
  const { views, view, latest, isLatest } = panel
  const { state, record } = view
  const selectVersion = useView((s) => s.selectVersion)
  const openSection = useView((s) => s.openSection)
  const pending = useConversation((s) => s.pending)
  const openFrameDialog = useView((s) => s.openFrameDialog)
  const askRewind = useConversation((s) => s.askRewind)
  const setDraft = useConversation((s) => s.setDraft)
  const lastKind = log.at(-1)?.kind
  const fresh = isLatest && log.at(-1)?.seq === latest.entry.seq && latest.v > 1
  const superseded = new Set(latest.state.superseded)
  const proposal = latest.state.pending_frame_proposal

  return (
    <div className="sticky top-0 z-10 flex flex-col gap-2.5 border-b bg-panel px-(--pad) pt-3.5 pb-3">
      <div className="flex flex-wrap items-center gap-2">
        <p className="font-mono text-[11px] tracking-[0.08em] text-primary uppercase">
          Decision state v{view.v}
        </p>
        <StatusBadge status={state.status} />
        <Tag>{STAKES[record.stakes_register]}</Tag>
        <Tag>System confidence: {state.system_confidence === 'stable' ? 'Stable' : 'Evolving'}</Tag>
        <Tag>
          Coherence: {state.coherence.level[0]!.toUpperCase() + state.coherence.level.slice(1)}
        </Tag>
        {fresh && <Tag>Updated just now</Tag>}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            aria-label="Show decision state after turn"
            value={String(view.v)}
            onValueChange={(value) => {
              if (!value) return
              const v = Number(value)
              selectVersion(v === latest.v ? null : v)
            }}
            className="flex-wrap"
          >
            {views.map(({ v }) =>
              superseded.has(v) ? (
                <Tooltip key={v}>
                  <TooltipTrigger asChild>
                    <ToggleGroupItem
                      value={String(v)}
                      aria-label={`v${v}, superseded`}
                      className="min-h-9 min-w-11 line-through"
                    >
                      v{v}
                    </ToggleGroupItem>
                  </TooltipTrigger>
                  <TooltipContent>Superseded by a rewind</TooltipContent>
                </Tooltip>
              ) : (
                <ToggleGroupItem key={v} value={String(v)} className="min-h-9 min-w-11">
                  v{v}
                </ToggleGroupItem>
              ),
            )}
          </ToggleGroup>
          <span className="font-mono text-xs text-muted-foreground">
            {clockTime(view.entry.at)}
          </span>
        </div>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() =>
              void copyFormatted(view).then((ok) => {
                if (!ok) openSection('export')
              })
            }
          >
            Copy
          </Button>
          <Button variant="outline" size="sm" onClick={() => void copyMarkdown(view)}>
            Markdown
          </Button>
          <Button variant="outline" size="sm" onClick={() => void copyJson(view)}>
            JSON
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" aria-label="More actions">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem
                disabled={proposal !== null}
                onSelect={() => openFrameDialog('edit')}
              >
                {proposal ? 'Edit frame (accept or dismiss the proposal first)' : 'Edit frame'}
              </DropdownMenuItem>
              {!isLatest && !superseded.has(view.v) && (
                <DropdownMenuItem onSelect={() => askRewind(view.v)}>
                  Restore v{view.v} as a new version
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onSelect={() => {
                  const facts = latest.state.frame.inputs.flatMap((input) => {
                    const known = latest.state.inputs[input.id]
                    return known ? [`${input.label}: ${formatValue(known.value, input.unit)}`] : []
                  })
                  settingsStore.getState().update({ current_decision: null })
                  setDraft(
                    `Help me decide between ${latest.state.frame.options.map((o) => o.label).join(', ')} (${latest.state.title}).${facts.length ? ` What I know so far: ${facts.join('; ')}.` : ''}`,
                  )
                }}
              >
                Start a new decision from this one
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {!isLatest && (
        <Banner>
          <span>
            You are viewing v{view.v}
            {superseded.has(view.v) ? ', which a rewind superseded' : ''}.
          </span>
          <Button variant="link" className="h-auto p-0" onClick={() => selectVersion(null)}>
            Return to latest
          </Button>
        </Banner>
      )}
      {isLatest && (lastKind === 'clarify' || lastKind === 'failed') && (
        <Banner role="status">
          <span>Your last message was not applied, so v{view.v} is unchanged.</span>
          <Button variant="link" className="h-auto p-0" onClick={() => openSection('needs')}>
            See what would help
          </Button>
        </Banner>
      )}
      {proposal && (
        <Banner>
          <span>
            <strong className="font-semibold">Proposed frame change:</strong> {proposal.reason}
          </span>
          <Button size="sm" onClick={() => openFrameDialog('proposal')}>
            Review proposal
          </Button>
        </Banner>
      )}
      {record.stakes_register === 'health-safety-high' && (
        <Banner role="alert">
          <AlertTriangleIcon className="size-4 flex-none" aria-hidden="true" />
          <span>
            This touches health or safety. Consult a qualified professional before acting.
          </span>
        </Banner>
      )}
      {pending && (
        <div aria-live="polite" className="flex flex-col gap-1.5">
          <p className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
            Checking whether your message moves the decision
          </p>
          <Progress value={STAGE_PROGRESS[pending.stage]} aria-label="Turn progress" />
        </div>
      )}
    </div>
  )
}

function Banner({ children, role }: { children: ReactNode; role?: 'status' | 'alert' }) {
  return (
    <div
      role={role}
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-md border border-sec-need/40 bg-sec-need/10 px-3 py-2 text-[13px]"
    >
      {children}
    </div>
  )
}
