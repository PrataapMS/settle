import { SendIcon } from 'lucide-react'
import { useRef, type KeyboardEvent } from 'react'
import { useConversation } from '@/app/conversation'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { MAX_TEXT_CHARS } from '@/core/schema'
import type { DecisionEntry } from '@/core/schema'
import type { LoadedDecision } from '@/store/repo'
import { useCountdown } from '@/lib/use-countdown'
import { Eyebrow } from './parts'
import { StartingFrom } from './Starters'

/** Follow-up suggestions: the latest record's, plus /transparency until a meta turn at this version. */
function suggestions(decision: LoadedDecision | null): string[] {
  if (!decision) return []
  const { log, state } = decision
  const last = log.findLast((e): e is DecisionEntry => e.kind === 'decision')
  const since = log.findLastIndex((e) =>
    ['decision', 'frame_edit', 'frame_accept', 'rewind'].includes(e.kind),
  )
  const metaSince = log.slice(since + 1).some((e) => e.kind === 'meta')
  return [
    ...(last && state.v > 0 ? last.output.record.suggested_followups : []),
    ...(metaSince ? [] : ['/transparency']),
  ]
}

export function Composer({ decision }: { decision: LoadedDecision | null }) {
  const draft = useConversation((s) => s.draft)
  const setDraft = useConversation((s) => s.setDraft)
  const send = useConversation((s) => s.send)
  const busy = useConversation((s) => s.pending !== null || s.frameReview !== null)
  const blocked = useConversation((s) => s.blocked)
  const blockedFor = useCountdown(blocked?.until ?? null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const chips = suggestions(decision)

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      void send()
    }
  }

  return (
    <div className="border-t bg-background px-6 pt-3 pb-4 max-sm:px-3 max-sm:pt-2 max-sm:pb-[max(0.5rem,env(safe-area-inset-bottom))]">
      <div className="mx-auto flex max-w-[760px] flex-col gap-2.5 max-sm:gap-2">
        {chips.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <Eyebrow className="max-sm:sr-only">Suggested next message</Eyebrow>
            <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              {chips.map((chip) => (
                <Button
                  key={chip}
                  variant="outline"
                  title={chip}
                  className={`h-auto min-h-11 max-w-[min(85%,26rem)] flex-none justify-start py-2 text-left text-[13px] font-normal whitespace-normal ${chip.startsWith('/') ? 'font-mono text-primary' : ''}`}
                  onClick={() => {
                    setDraft(chip)
                    inputRef.current?.focus()
                  }}
                >
                  <span className="line-clamp-2">{chip}</span>
                </Button>
              ))}
            </div>
          </div>
        )}
        {blocked && blockedFor > 0 && (
          <p
            role="status"
            className="rounded-md border border-sec-need/40 bg-sec-need/10 px-3 py-2 text-sm"
          >
            {blocked.error.message} Reading and export still work.
          </p>
        )}
        {!decision && <StartingFrom />}
        <label htmlFor="composer" className="max-sm:sr-only">
          <Eyebrow>{decision ? 'Follow up' : 'Your decision'}</Eyebrow>
        </label>
        <div className="flex items-end gap-2.5">
          <Textarea
            id="composer"
            ref={inputRef}
            rows={3}
            maxLength={MAX_TEXT_CHARS}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onKeyDown}
            disabled={blockedFor > 0}
            placeholder={
              decision
                ? 'Add facts, push back, or type /transparency'
                : 'For example: should we rent or buy a flat in Pune? We plan to stay about 7 years.'
            }
            className="field-sizing-content max-h-52 min-h-[5.5rem] flex-1 resize-none max-sm:max-h-36 max-sm:min-h-11"
          />
          <Button
            size="lg"
            className="h-11"
            disabled={busy || blockedFor > 0 || !draft.trim()}
            onClick={() => void send()}
          >
            <SendIcon /> Send
          </Button>
        </div>
        <p className="text-xs text-muted-foreground max-sm:hidden">
          Enter to send, Shift+Enter for a new line. Messages that don't move the decision are not
          applied.
        </p>
      </div>
    </div>
  )
}
