import { SettleMark } from '@/components/Logo'
import { useConversation } from '@/app/conversation'
import { useCurrentDecision } from '@/features/decisions/use-current-decision'
import { FrameDialogs } from '@/features/decisions/FrameDialog'
import { Composer } from './Composer'
import { MessageList } from './MessageList'
import { RewindDialog } from './RewindDialog'
import { StarterChips } from './Starters'

export function ConversationColumn() {
  const decision = useCurrentDecision()
  const idle = useConversation((s) => s.notice === null && s.pending === null)

  return (
    <section aria-label="Conversation" className="flex h-full min-h-0 flex-col">
      <div className="min-h-0 flex-1 overflow-auto px-6 pt-6 pb-8 max-sm:px-4">
        {decision === null && idle && <Welcome />}
        {decision !== undefined && <MessageList decision={decision} />}
      </div>
      {decision !== undefined && <Composer decision={decision} />}
      <FrameDialogs />
      <RewindDialog />
    </section>
  )
}

function Welcome() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 py-16 text-center">
      <span className="text-primary">
        <SettleMark size={40} />
      </span>
      <h2 className="text-xl font-semibold">What are you deciding?</h2>
      <p className="text-muted-foreground">
        Describe the choice in a sentence or two. Settle frames it, scores the options and keeps the
        numbers honest as you talk it through.
      </p>
      <div className="mt-3 w-full">
        <StarterChips />
      </div>
    </div>
  )
}
