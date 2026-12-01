import { SettleMark } from '@/components/Logo'
import { useCurrentDecision } from '@/features/decisions/use-current-decision'

/** Messages and composer; filled in by the conversation tasks. */
export function ConversationColumn() {
  const decision = useCurrentDecision()

  return (
    <section aria-label="Conversation" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto p-(--pad)">
        {decision === null && (
          <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
            <span className="text-primary">
              <SettleMark size={40} />
            </span>
            <h2 className="text-xl font-semibold">What are you deciding?</h2>
            <p className="text-muted-foreground">
              Describe the choice in a sentence or two. Settle frames it, scores the options and
              keeps the numbers honest as you talk it through.
            </p>
          </div>
        )}
      </div>
    </section>
  )
}
