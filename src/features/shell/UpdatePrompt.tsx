import { useSyncExternalStore } from 'react'
import { useConversation } from '@/app/conversation'
import { type Pwa, pwa } from '@/app/pwa'
import { Button } from '@/components/ui/button'

/** Offers a downloaded version of Settle; reloading is the user's choice, never mid-turn. */
export function UpdatePrompt({ source = pwa }: { source?: Pwa }) {
  const ready = useSyncExternalStore(source.subscribe, source.updateReady)
  const turnRunning = useConversation((s) => s.pending !== null)
  if (!ready) return null

  return (
    <div
      role="status"
      className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b bg-accent px-4 py-2 text-[13px] text-accent-foreground"
    >
      <span>
        {turnRunning
          ? 'A new version of Settle is ready. You can reload once this turn finishes.'
          : 'A new version of Settle is ready.'}
      </span>
      <Button size="sm" disabled={turnRunning} onClick={() => source.applyUpdate()}>
        Reload to update
      </Button>
    </div>
  )
}
