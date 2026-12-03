import { useState, type ReactNode } from 'react'
import { useConversation } from '@/app/conversation'
import { useView } from '@/app/view-store'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import { applyFrameEdit, validateFrame } from '@/core/frame'
import type { FrameDraft, FrameProposal } from '@/core/schema'
import { Tag } from '@/features/conversation/parts'
import { cn } from '@/lib/utils'
import { frameChanges } from './frame-changes'
import { useCurrentDecision } from './use-current-decision'

// docs/03 (Lifecycle) and docs/08 (Frame review dialog): review the first frame, edit it later,
// or review a held proposal in diff mode.

/** Mounts whichever frame dialog is open. */
export function FrameDialogs() {
  const pending = useConversation((s) => s.frameReview)
  const confirm = useConversation((s) => s.confirmFrame)
  const cancel = useConversation((s) => s.cancelFrame)
  const editFrame = useConversation((s) => s.editFrame)
  const accept = useConversation((s) => s.acceptProposal)
  const dismiss = useConversation((s) => s.dismissProposal)
  const dialog = useView((s) => s.frameDialog)
  const close = useView((s) => s.closeFrameDialog)
  const decision = useCurrentDecision()
  const state = decision?.state

  if (pending) {
    return (
      <FrameEditor
        key="start"
        title="Review the frame"
        description={`This is how Settle will weigh “${pending.output.frame.title}”. Nothing is saved until you start.`}
        frame={pending.output.frame}
        submitLabel="Start with this frame"
        onSubmit={(changes) => void confirm(changes)}
        onCancel={cancel}
      />
    )
  }
  if (dialog === 'edit' && state) {
    return (
      <FrameEditor
        key={`edit-${state.frame_version}`}
        title="Edit the frame"
        description="Changes create a new version, recomputed from the latest analysis."
        frame={state.frame}
        submitLabel="Save changes"
        onSubmit={(changes) => {
          close()
          if (Object.keys(changes).length > 0) void editFrame(changes)
        }}
        onCancel={close}
      />
    )
  }
  if (dialog === 'proposal' && state?.pending_frame_proposal) {
    return (
      <ProposalDialog
        frame={state.frame}
        proposal={state.pending_frame_proposal}
        onAccept={() => {
          close()
          void accept()
        }}
        onDismiss={() => {
          close()
          void dismiss()
        }}
        onClose={close}
      />
    )
  }
  return null
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-semibold">{title}</h3>
      {children}
    </section>
  )
}

function FrameEditor({
  title,
  description,
  frame,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  title: string
  description: string
  frame: FrameDraft
  submitLabel: string
  onSubmit: (changes: ReturnType<typeof frameChanges>) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(() => structuredClone(frame))
  const edit = (change: (next: FrameDraft) => void) =>
    setDraft((current) => {
      const next = structuredClone(current)
      change(next)
      return next
    })
  const total = draft.criteria.reduce((sum, c) => sum + c.weight, 0)
  const changes = frameChanges(frame, draft)
  const problems = [
    ...(total === 100 ? [] : [`Weights add up to ${total}; they must add up to 100.`]),
    ...(total === 100 ? validateFrame(applyFrameEdit(frame, changes)) : []),
  ]

  return (
    <Dialog open onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5 text-sm">
          <Section title="Options">
            {draft.options.map((option, i) => (
              <Input
                key={option.id}
                aria-label={`Option ${i + 1} name`}
                value={option.label}
                onChange={(event) => edit((next) => (next.options[i]!.label = event.target.value))}
              />
            ))}
          </Section>
          <Section title="Criteria and weights">
            <p
              className={cn(
                'font-mono text-xs',
                total === 100 ? 'text-muted-foreground' : 'text-down',
              )}
              aria-live="polite"
            >
              {total} of 100
            </p>
            {draft.criteria.map((criterion, i) => (
              <div
                key={criterion.id}
                className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1"
              >
                <span id={`weight-${criterion.id}`}>{criterion.label}</span>
                <span className="w-8 text-right font-mono">{criterion.weight}</span>
                <Slider
                  className="col-span-2"
                  aria-labelledby={`weight-${criterion.id}`}
                  min={0}
                  max={100}
                  step={1}
                  value={[criterion.weight]}
                  onValueChange={([value]) =>
                    edit((next) => (next.criteria[i]!.weight = value ?? criterion.weight))
                  }
                />
              </div>
            ))}
          </Section>
          {draft.inputs.length > 0 && (
            <Section title="Facts it will ask for">
              {draft.inputs.map((input, i) => (
                <div
                  key={input.id}
                  className="grid grid-cols-[1fr_8rem_auto] items-center gap-2 max-sm:grid-cols-[1fr_auto]"
                >
                  <Input
                    aria-label={`${input.label}: label`}
                    value={input.label}
                    onChange={(event) =>
                      edit((next) => (next.inputs[i]!.label = event.target.value))
                    }
                  />
                  <Input
                    aria-label={`${input.label}: unit`}
                    value={input.unit}
                    className="max-sm:hidden"
                    onChange={(event) =>
                      edit((next) => (next.inputs[i]!.unit = event.target.value))
                    }
                  />
                  <label className="flex items-center gap-2 text-xs">
                    <Switch
                      checked={input.required}
                      onCheckedChange={(checked) =>
                        edit((next) => (next.inputs[i]!.required = checked))
                      }
                    />
                    Required
                  </label>
                </div>
              ))}
            </Section>
          )}
          {draft.gates.length > 0 && (
            <Section title="Gates">
              {draft.gates.map((gate, i) => (
                <div key={gate.id} className="grid grid-cols-[1fr_7rem_auto] items-center gap-2">
                  <span>
                    {gate.label} <span className="text-muted-foreground">({gate.op})</span>
                  </span>
                  <Input
                    type="number"
                    step="any"
                    aria-label={`${gate.label}: threshold`}
                    value={Number.isFinite(gate.threshold) ? gate.threshold : ''}
                    onChange={(event) =>
                      edit((next) => (next.gates[i]!.threshold = event.target.valueAsNumber))
                    }
                  />
                  <label className="flex items-center gap-2 text-xs">
                    <Switch
                      checked={gate.protective}
                      onCheckedChange={(checked) =>
                        edit((next) => (next.gates[i]!.protective = checked))
                      }
                    />
                    Protective
                  </label>
                </div>
              ))}
            </Section>
          )}
          {draft.metrics.length > 0 && (
            <Section title="Metrics (computed)">
              <ul className="flex flex-col gap-1">
                {draft.metrics.map((metric) => (
                  <li key={metric.id}>
                    {metric.label}: <code className="font-mono text-xs">{metric.expr}</code>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          {problems.length > 0 && (
            <ul role="alert" className="flex flex-col gap-1 text-down">
              {problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel}>
            Cancel
          </Button>
          <Button disabled={problems.length > 0} onClick={() => onSubmit(changes)}>
            {submitLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ProposalDialog({
  frame,
  proposal,
  onAccept,
  onDismiss,
  onClose,
}: {
  frame: FrameDraft
  proposal: FrameProposal
  onAccept: () => void
  onDismiss: () => void
  onClose: () => void
}) {
  const weight = new Map(proposal.change_weights.map((c) => [c.criterion_id, c.weight]))

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Review the proposed frame change</DialogTitle>
          <DialogDescription>{proposal.reason}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-5 text-sm">
          <Section title="Criteria and weights">
            <ul className="flex flex-col gap-1">
              {frame.criteria.map((criterion) => {
                const next = weight.get(criterion.id)
                const changed = next !== undefined && next !== criterion.weight
                return (
                  <li
                    key={criterion.id}
                    className={cn(
                      'flex justify-between gap-4 rounded px-2 py-1',
                      changed && 'bg-sec-dir/10',
                    )}
                  >
                    <span>{criterion.label}</span>
                    <span className="font-mono">
                      {changed ? (
                        <>
                          <span className="text-muted-foreground line-through">
                            {criterion.weight}
                          </span>{' '}
                          → {next}
                        </>
                      ) : (
                        criterion.weight
                      )}
                    </span>
                  </li>
                )
              })}
            </ul>
          </Section>
          {proposal.add_gates.length > 0 && (
            <Section title="New gates">
              <ul className="flex flex-col gap-1">
                {proposal.add_gates.map((gate) => (
                  <li
                    key={gate.id}
                    className="flex flex-wrap items-center gap-2 rounded bg-sec-dir/10 px-2 py-1"
                  >
                    {gate.label}: {gate.threshold_text}
                    <Tag>{gate.protective ? 'Protective' : 'Advisory'}</Tag>
                  </li>
                ))}
              </ul>
            </Section>
          )}
          <p className="text-muted-foreground">
            Accepting creates a new version recomputed from the latest analysis. Dismissing keeps
            the current frame.
          </p>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onDismiss}>
            Dismiss
          </Button>
          <Button onClick={onAccept}>Accept</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
