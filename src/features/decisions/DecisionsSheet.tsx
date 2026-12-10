import { MenuIcon, PlusIcon } from 'lucide-react'
import { useState } from 'react'
import { toast } from '@/components/ui/toast'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { STATUS_LABEL } from '@/core/format'
import { ImportDecision } from './ImportDecision'
import { cn } from '@/lib/utils'
import { repository, settingsStore, useDecisions, useSettings } from '@/store'

/** The ☰ sheet: new decision, decisions on this device, panel follow switch, clear data. */
export function DecisionsSheet() {
  const [open, setOpen] = useState(false)
  const decisions = useDecisions()
  const current = useSettings((s) => s.current_decision)
  const followLatest = useSettings((s) => s.follow_latest)
  const update = settingsStore.getState().update

  const openDecision = (id: string | null) => {
    update({ current_decision: id })
    setOpen(false)
  }

  const clearAll = async () => {
    await repository.clearAll()
    update({ current_decision: null })
    setOpen(false)
    toast('Local data cleared')
  }

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="size-11" aria-label="Decisions">
          <MenuIcon />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-80 gap-0 bg-panel">
        <SheetHeader>
          <SheetTitle>Decisions</SheetTitle>
          <SheetDescription>Saved in this browser only.</SheetDescription>
        </SheetHeader>
        <div className="flex min-h-0 flex-1 flex-col gap-4 px-4 pb-4">
          <Button onClick={() => openDecision(null)}>
            <PlusIcon /> New decision
          </Button>
          <ImportDecision onDone={() => setOpen(false)} />
          <nav
            aria-label="On this device"
            className="flex min-h-0 flex-1 flex-col gap-1 overflow-auto"
          >
            <p className="px-1 pb-1 font-mono text-[11px] tracking-widest text-muted-foreground uppercase">
              On this device
            </p>
            {decisions?.length === 0 && (
              <p className="px-1 text-sm text-muted-foreground">No decisions yet.</p>
            )}
            {decisions?.map((row) => (
              <button
                key={row.id}
                type="button"
                aria-current={row.id === current ? 'page' : undefined}
                onClick={() => openDecision(row.id)}
                className={cn(
                  'flex min-h-11 flex-col rounded-md px-3 py-2 text-left hover:bg-muted',
                  row.id === current && 'bg-accent',
                )}
              >
                <span className="text-sm font-medium wrap-anywhere">{row.title}</span>
                <span className="font-mono text-xs text-muted-foreground">
                  v{row.state.v} · {STATUS_LABEL[row.state.status]}
                </span>
              </button>
            ))}
          </nav>
          <Separator />
          <div className="flex items-center justify-between gap-3">
            <Label htmlFor="follow-latest">Panel follows the latest turn</Label>
            <Switch
              id="follow-latest"
              checked={followLatest}
              onCheckedChange={(checked) => update({ follow_latest: checked })}
            />
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline">Clear local data</Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Clear local data?</AlertDialogTitle>
                <AlertDialogDescription>
                  Every decision saved in this browser is deleted. Export the ones you want to keep
                  first. Settings stay.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => void clearAll()}>
                  Clear everything
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </SheetContent>
    </Sheet>
  )
}
