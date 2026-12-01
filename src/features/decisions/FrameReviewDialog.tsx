import { useConversation } from '@/app/conversation'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

/** First turn: review the proposed frame before anything is saved (docs/03, Lifecycle). */
export function FrameReviewDialog() {
  const pending = useConversation((s) => s.frameReview)
  const confirm = useConversation((s) => s.confirmFrame)
  const cancel = useConversation((s) => s.cancelFrame)
  const frame = pending?.output.frame

  return (
    <Dialog open={pending !== null} onOpenChange={(open) => !open && cancel()}>
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Review the frame</DialogTitle>
          <DialogDescription>
            This is how Settle will weigh “{frame?.title}”. Nothing is saved until you start.
          </DialogDescription>
        </DialogHeader>
        {frame && (
          <div className="flex flex-col gap-5 text-sm">
            <section className="flex flex-col gap-2">
              <h3 className="font-semibold">Options</h3>
              <div className="flex flex-wrap gap-2">
                {frame.options.map((option) => (
                  <Badge key={option.id} variant="secondary">
                    {option.label}
                  </Badge>
                ))}
              </div>
            </section>
            <section className="flex flex-col gap-2">
              <h3 className="font-semibold">Criteria and weights</h3>
              <ul className="flex flex-col gap-1">
                {frame.criteria.map((criterion) => (
                  <li key={criterion.id} className="flex justify-between gap-4">
                    <span>{criterion.label}</span>
                    <span className="font-mono">{criterion.weight}</span>
                  </li>
                ))}
              </ul>
            </section>
            {frame.gates.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className="font-semibold">Gates</h3>
                <ul className="flex flex-col gap-1">
                  {frame.gates.map((gate) => (
                    <li key={gate.id}>
                      {gate.label}: {gate.threshold_text}
                      {gate.protective ? ' (protective)' : ' (advisory)'}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {frame.inputs.length > 0 && (
              <section className="flex flex-col gap-2">
                <h3 className="font-semibold">Facts it will ask for</h3>
                <p className="text-muted-foreground">
                  {frame.inputs.map((input) => input.label).join(' · ')}
                </p>
              </section>
            )}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={cancel}>
            Cancel
          </Button>
          <Button onClick={() => void confirm()}>Start with this frame</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
