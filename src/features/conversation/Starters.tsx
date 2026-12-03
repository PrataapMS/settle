import { CheckIcon, XIcon } from 'lucide-react'
import { useId } from 'react'
import { useConversation } from '@/app/conversation'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { STARTER_IDS, STARTERS, StarterId } from '@/core/starters'
import { Eyebrow } from './parts'

// Starter frames (docs/08, Conversation column): pick a common decision before the first
// message, and its frame turn starts from that starter. Only the id is ever sent.

/** The empty state's chips: one toggle per starter, at most one picked. */
export function StarterChips() {
  const starter = useConversation((s) => s.starter)
  const setStarter = useConversation((s) => s.setStarter)
  const labelId = useId()

  return (
    <div className="flex w-full flex-col items-center gap-2">
      <Eyebrow>
        <span id={labelId}>Start from a common decision</span>
      </Eyebrow>
      <ToggleGroup
        type="single"
        variant="outline"
        aria-labelledby={labelId}
        value={starter ?? ''}
        onValueChange={(value) => setStarter(StarterId.safeParse(value).data ?? null)}
        className="w-full flex-wrap justify-center"
      >
        {STARTER_IDS.map((id) => (
          <ToggleGroupItem
            key={id}
            value={id}
            className="h-11 rounded-full px-4 font-normal data-[state=on]:border-primary data-[state=on]:bg-primary/10 data-[state=on]:font-medium"
          >
            <CheckIcon aria-hidden className="hidden in-data-[state=on]:block" />
            {STARTERS[id].label}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  )
}

/** Above the composer while a starter is picked: what the next message starts from. */
export function StartingFrom() {
  const starter = useConversation((s) => s.starter)
  const setStarter = useConversation((s) => s.setStarter)
  if (!starter) return null
  const label = STARTERS[starter].label

  return (
    <div className="flex max-w-full items-center gap-1 self-start rounded-full border border-primary bg-primary/10 py-0 pr-0 pl-3 text-sm">
      <span>
        Starting from: <span className="font-medium">{label}</span>
      </span>
      <Button
        variant="ghost"
        size="icon"
        className="size-11 rounded-full"
        aria-label={`Clear the starter: ${label}`}
        title="Clear the starter"
        onClick={() => setStarter(null)}
      >
        <XIcon />
      </Button>
    </div>
  )
}
