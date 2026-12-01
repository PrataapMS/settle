import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, type ReactNode } from 'react'
import { useView, type SectionId } from '@/app/view-store'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { RUNG_LABEL } from '@/core/format'
import type { VersionView } from '@/core/view'
import { useCurrentDecision } from '@/features/decisions/use-current-decision'
import { repository, settingsStore, useSettings } from '@/store'
import type { LoadedDecision } from '@/store/repo'
import { PanelHeader } from './PanelHeader'
import { Changes, Gates, Matrix, Needs, NextHours, Overview } from './sections/analysis'
import {
  Clearance,
  DecisionState,
  Export,
  Flourishing,
  Predictions,
  Stress,
  Trajectory,
} from './sections/record'
import { usePanel } from './use-panel'

// docs/08, Body: the accordion sections and their default open state.
const SECTIONS: { id: SectionId; title: string; open: boolean }[] = [
  { id: 'needs', title: 'Needs answers before this closes', open: true },
  { id: 'matrix', title: 'Decision matrix', open: true },
  { id: 'gates', title: 'Gates', open: true },
  { id: 'changes', title: 'What changed this turn', open: true },
  { id: 'next72', title: 'Next 72 hours', open: true },
  { id: 'clearance', title: 'Clearance', open: true },
  { id: 'stress', title: 'Stress tests and assumptions', open: false },
  { id: 'flourishing', title: 'Flourishing', open: false },
  { id: 'predictions', title: 'Predictions and calibration', open: false },
  { id: 'state', title: 'Decision state', open: false },
  { id: 'trajectory', title: 'Trajectory across the thread', open: true },
  { id: 'export', title: 'Export', open: false },
]

export function DecisionPanel() {
  const decision = useCurrentDecision()

  return (
    <aside aria-label="Decision panel" className="h-full min-h-0 overflow-auto bg-panel">
      {decision ? (
        <Panel decision={decision} />
      ) : (
        <p className="px-(--pad) py-16 text-center text-muted-foreground">
          The decision panel fills in after your first message.
        </p>
      )}
    </aside>
  )
}

function Panel({ decision }: { decision: LoadedDecision }) {
  const panel = usePanel(decision)
  const { view, views, isLatest } = panel
  const decisionId = decision.row.id
  const overrides = useSettings((s) => s.open_sections)
  const sectionRequest = useView((s) => s.sectionRequest)
  const open = SECTIONS.filter((s) => overrides[s.id] ?? s.open).map((s) => s.id)
  const setOpen = (ids: string[]) =>
    settingsStore.getState().update({
      open_sections: Object.fromEntries(SECTIONS.map((s) => [s.id, ids.includes(s.id)])),
    })

  // A card asked for a section: open it and bring it into view.
  useEffect(() => {
    if (!sectionRequest) return
    const { id } = sectionRequest
    const current = settingsStore.getState().open_sections
    settingsStore.getState().update({ open_sections: { ...current, [id]: true } })
    requestAnimationFrame(() =>
      document
        .getElementById(`section-${id}`)
        ?.scrollIntoView?.({ block: 'start', behavior: 'smooth' }),
    )
  }, [sectionRequest])

  const meta = useSectionMeta(view, decisionId)
  const body: Record<SectionId, ReactNode> = {
    needs: <Needs view={view} />,
    matrix: <Matrix view={view} />,
    gates: <Gates view={view} />,
    changes: <Changes view={view} />,
    next72: <NextHours view={view} decisionId={decisionId} />,
    clearance: <Clearance view={view} />,
    stress: <Stress view={view} />,
    flourishing: <Flourishing view={view} />,
    predictions: <Predictions view={view} isLatest={isLatest} />,
    state: <DecisionState view={view} log={decision.log} decisionId={decisionId} />,
    trajectory: <Trajectory views={views} view={view} />,
    export: <Export view={view} />,
  }

  return (
    <>
      <PanelHeader panel={panel} log={decision.log} />
      <div className="flex flex-col gap-(--gap) p-(--pad)">
        <Overview view={view} />
        <Accordion type="multiple" value={open} onValueChange={setOpen} className="gap-(--gap)">
          {SECTIONS.map((section) => (
            <AccordionItem
              key={section.id}
              value={section.id}
              id={`section-${section.id}`}
              className="scroll-mt-36 rounded-lg border bg-card not-last:border-b"
            >
              <AccordionTrigger className="min-h-13 items-center px-(--pad) hover:no-underline">
                <span className="flex-1 text-[15px] font-semibold">{section.title}</span>
                <span className="font-mono text-xs font-normal text-muted-foreground">
                  {meta[section.id]}
                </span>
              </AccordionTrigger>
              <AccordionContent className="flex h-auto flex-col gap-(--gap) px-(--pad) pb-(--pad) text-[15px] [&_p:not(:last-child)]:mb-0">
                {body[section.id]}
              </AccordionContent>
            </AccordionItem>
          ))}
        </Accordion>
        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          <p className="max-w-prose text-xs text-muted-foreground">
            Partial view by design: this panel is the validated decision state. The model's private
            reasoning is neither stored nor shown.
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setOpen(SECTIONS.map((s) => s.id))}>
              Expand all
            </Button>
            <Button variant="outline" size="sm" onClick={() => setOpen([])}>
              Collapse all
            </Button>
          </div>
        </div>
      </div>
    </>
  )
}

/** The short summary beside each section title. */
function useSectionMeta(view: VersionView, decisionId: string): Record<SectionId, string> {
  const ticked =
    useLiveQuery(() => repository.checkedItems(decisionId, view.v), [decisionId, view.v]) ?? []
  const { state, record } = view
  const passed = state.gates.filter((g) => g.status === 'pass').length
  const totals = state.frame.options
    .map((o) => `${o.label} ${state.totals[o.id] ?? '–'}`)
    .join(' · ')
  const c = state.calibration
  return {
    needs: String(record.needs_answers.length),
    matrix: totals,
    gates: `${passed} of ${state.gates.length} passed`,
    changes: view.previous ? `vs v${view.previous.v}` : 'baseline',
    next72: `${ticked.length} of ${record.next_72h.length} done`,
    clearance: `Ceiling: ${RUNG_LABEL[state.ceiling]}`,
    stress: `${state.assumptions.length} assumptions`,
    flourishing: 'Direction · leverage · stability',
    predictions: c.resolved
      ? `${c.held} of ${c.resolved} held`
      : `${state.predictions.length} open`,
    state: `v${state.v} · #${state.log_head.slice(0, 7)}`,
    trajectory: `v${view.v} selected`,
    export: 'Markdown · JSON',
  }
}
