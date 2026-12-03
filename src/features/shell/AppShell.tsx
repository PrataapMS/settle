import { useView } from '@/app/view-store'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { ConversationColumn } from '@/features/conversation/ConversationColumn'
import { useCurrentDecision } from '@/features/decisions/use-current-decision'
import { DecisionPanel } from '@/features/panel/DecisionPanel'
import { useMediaQuery } from '@/lib/use-media-query'
import { settingsStore, useSettings } from '@/store'
import { Header } from './Header'
import { UpdatePrompt } from './UpdatePrompt'

// docs/08, Layout: a resizable 50/50 split from 1024 px, one column with a switch below it.
const DESKTOP = '(min-width: 1024px)'

export function AppShell() {
  const desktop = useMediaQuery(DESKTOP)

  return (
    <div className="flex h-dvh flex-col">
      <Header />
      <UpdatePrompt />
      <main className="flex min-h-0 flex-1 flex-col">
        {desktop ? <DesktopSplit /> : <MobileColumns />}
      </main>
    </div>
  )
}

function DesktopSplit() {
  const split = useSettings((s) => s.split)

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className="min-h-0 flex-1"
      defaultLayout={{ conversation: split, decision: 100 - split }}
      onLayoutChanged={(layout) => {
        const size = layout.conversation
        if (size !== undefined) settingsStore.getState().update({ split: Math.round(size) })
      }}
    >
      <ResizablePanel id="conversation" minSize="35%">
        <ConversationColumn />
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel id="decision" minSize="35%">
        <DecisionPanel />
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}

function MobileColumns() {
  const { mobileView, showView } = useView()
  const decision = useCurrentDecision()

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b bg-background px-4 py-2.5 max-sm:px-2 max-sm:py-1.5">
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="View"
          value={mobileView}
          onValueChange={(value) => value && showView(value as typeof mobileView)}
          className="w-full"
          spacing={2}
        >
          <ToggleGroupItem value="conversation" className="h-11 flex-1">
            Conversation
          </ToggleGroupItem>
          <ToggleGroupItem value="decision" className="h-11 flex-1">
            Decision{decision ? ` · v${decision.state.v}` : ''}
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <div className="min-h-0 flex-1">
        {mobileView === 'conversation' ? <ConversationColumn /> : <DecisionPanel />}
      </div>
    </div>
  )
}
