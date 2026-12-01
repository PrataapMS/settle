import { CopyIcon } from 'lucide-react'
import { toast } from 'sonner'
import { SettleMark } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import { Toggle } from '@/components/ui/toggle'
import { threadToMarkdown } from '@/core/format'
import { useCurrentDecision } from '@/features/decisions/use-current-decision'
import { DecisionsSheet } from '@/features/decisions/DecisionsSheet'
import { settingsStore, useSettings } from '@/store'
import { SettingsDialog } from '@/features/settings/SettingsDialog'
import { ThemeSwitcher } from './ThemeSwitcher'

const TIME = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

export function Header() {
  const decision = useCurrentDecision()
  const compact = useSettings((s) => s.density === 'compact')

  const copyThread = async () => {
    if (!decision) return
    try {
      await navigator.clipboard.writeText(threadToMarkdown(decision.log))
      toast('Thread copied as Markdown')
    } catch {
      toast('Clipboard blocked')
    }
  }

  return (
    <header className="flex min-h-15 flex-wrap items-center gap-3 border-b px-4 py-2">
      <DecisionsSheet />
      <div className="flex items-center gap-2 text-primary">
        <SettleMark size={26} />
        <p className="text-lg font-semibold tracking-tight text-foreground">Settle</p>
      </div>
      <div className="hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
      <div className="flex min-w-0 flex-[1_1_220px] flex-col">
        <h1 className="truncate text-base leading-snug font-semibold">
          {decision?.state.title ?? 'New decision'}
        </h1>
        <p className="text-xs text-muted-foreground">
          {decision
            ? `${decision.log.length} entries · v${decision.state.v} · updated ${TIME.format(decision.row.updated_at)}`
            : 'Tell Settle what you are deciding between.'}
        </p>
      </div>
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        <ThemeSwitcher />
        <Toggle
          variant="outline"
          className="h-11"
          pressed={compact}
          onPressedChange={(pressed) =>
            settingsStore.getState().update({ density: pressed ? 'compact' : 'comfortable' })
          }
        >
          Compact
        </Toggle>
        <Button
          variant="outline"
          className="h-11 min-w-11"
          aria-label="Copy thread as Markdown"
          disabled={!decision}
          onClick={() => void copyThread()}
        >
          <CopyIcon />
          <span className="hidden xl:inline">Copy thread as Markdown</span>
        </Button>
        <SettingsDialog />
      </div>
    </header>
  )
}
