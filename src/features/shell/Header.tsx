import { CopyIcon, MoreHorizontalIcon } from 'lucide-react'
import { toast } from '@/components/ui/toast'
import { SettleMark } from '@/components/Logo'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Toggle } from '@/components/ui/toggle'
import { threadToMarkdown } from '@/core/format'
import { useCurrentDecision } from '@/features/decisions/use-current-decision'
import { DecisionsSheet } from '@/features/decisions/DecisionsSheet'
import { useMediaQuery } from '@/lib/use-media-query'
import { settingsStore, useSettings } from '@/store'
import { SettingsDialog } from '@/features/settings/SettingsDialog'
import { useTheme } from '@/theme/theme-context'
import { THEMES, THEME_LABELS, THEME_SWATCHES, type Theme } from '@/theme/themes'
import { ThemeSwitcher } from './ThemeSwitcher'

const TIME = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

// docs/08, Layout: below 640 px the header is one row; theme, density and copy move to a menu.
const PHONE = '(max-width: 639.98px)'

const setCompact = (compact: boolean) =>
  settingsStore.getState().update({ density: compact ? 'compact' : 'comfortable' })

export function Header() {
  const decision = useCurrentDecision()
  const compact = useSettings((s) => s.density === 'compact')
  const phone = useMediaQuery(PHONE)

  const copyThread = async () => {
    if (!decision) return
    try {
      await navigator.clipboard.writeText(threadToMarkdown(decision.log))
      toast('Thread copied as Markdown')
    } catch {
      toast('Clipboard blocked')
    }
  }

  if (phone) {
    return (
      <header className="flex items-center gap-2 border-b px-2 py-1.5">
        <DecisionsSheet />
        <span className="flex shrink-0 text-primary" aria-hidden="true">
          <SettleMark size={22} />
        </span>
        <h1 className="min-w-0 flex-1 truncate text-base leading-snug font-semibold">
          {decision?.state.title ?? 'New decision'}
        </h1>
        <PhoneMenu compact={compact} canCopy={decision !== null} onCopy={() => void copyThread()} />
        <SettingsDialog />
      </header>
    )
  }

  return (
    <header className="flex min-h-15 flex-wrap items-center gap-3 border-b px-4 py-2">
      <DecisionsSheet />
      <div className="flex items-center gap-2 text-primary">
        <SettleMark size={26} />
        <p className="text-lg font-semibold tracking-tight text-foreground">Settle</p>
      </div>
      <div className="h-6 w-px bg-border" aria-hidden="true" />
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
        <Toggle variant="outline" className="h-11" pressed={compact} onPressedChange={setCompact}>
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

/** The phone header's menu: theme, density and copy, which sit in the header row on wider screens. */
function PhoneMenu({
  compact,
  canCopy,
  onCopy,
}: {
  compact: boolean
  canCopy: boolean
  onCopy: () => void
}) {
  const { theme, setTheme } = useTheme()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="icon" className="size-11" aria-label="Display options">
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-56">
        <DropdownMenuLabel>Theme</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
          {THEMES.map((option) => (
            <DropdownMenuRadioItem key={option} value={option} className="min-h-11 gap-2.5">
              <span
                className="flex size-6 items-center justify-center rounded-full border-2 border-border"
                style={{ background: THEME_SWATCHES[option].background }}
                aria-hidden="true"
              >
                <span
                  className="size-2 rounded-full"
                  style={{ background: THEME_SWATCHES[option].accent }}
                />
              </span>
              {THEME_LABELS[option]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuCheckboxItem
          className="min-h-11"
          checked={compact}
          onCheckedChange={setCompact}
        >
          Compact
        </DropdownMenuCheckboxItem>
        <DropdownMenuItem className="min-h-11" disabled={!canCopy} onSelect={onCopy}>
          <CopyIcon /> Copy thread as Markdown
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
