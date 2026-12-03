import { SettingsIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useConversation } from '@/app/conversation'
import { errorInfo } from '@/app/errors'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { PublicConfig, UsageSummary } from '@/core/schema'
import { settingsStore, useSettings } from '@/store'

// Settings (docs/08, docs/10): model, Jev, turns left today and what happens to your data.

export function SettingsDialog() {
  const [open, setOpen] = useState(false)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="icon" className="size-11" aria-label="Settings">
          <SettingsIcon />
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Settings</DialogTitle>
          <DialogDescription>Saved in this browser.</DialogDescription>
        </DialogHeader>
        {open && <SettingsBody />}
      </DialogContent>
    </Dialog>
  )
}

function SettingsBody() {
  const gateway = useConversation((s) => s.gateway)
  const model = useSettings((s) => s.model)
  const jev = useSettings((s) => s.jev_enabled)
  const [config, setConfig] = useState<PublicConfig | null>(null)
  const [usage, setUsage] = useState<UsageSummary | string | null>(null)
  const update = settingsStore.getState().update

  useEffect(() => {
    const abort = new AbortController()
    gateway
      .config(abort.signal)
      .then(setConfig)
      .catch(() => {})
    gateway
      .usage(abort.signal)
      .then(setUsage)
      .catch((error: unknown) => {
        if (!abort.signal.aborted) setUsage(errorInfo(error).message)
      })
    return () => abort.abort()
  }, [gateway])

  const models = config?.models ?? []
  const chosen = models.some((m) => m.id === model) ? model : (models[0]?.id ?? null)

  return (
    <div className="flex flex-col gap-6 text-sm">
      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">Model</h3>
        {models.length === 0 ? (
          <p className="text-muted-foreground">Loading the models Settle offers…</p>
        ) : (
          <ToggleGroup
            type="single"
            variant="outline"
            orientation="vertical"
            aria-label="Model"
            value={chosen ?? ''}
            onValueChange={(id) => id && update({ model: id === models[0]?.id ? null : id })}
            className="w-full"
          >
            {models.map((m, i) => (
              <ToggleGroupItem key={m.id} value={m.id} className="h-11 w-full justify-start">
                {m.label}
                {i === 0 ? ' (default)' : ''}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        )}
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">Today</h3>
        <p aria-live="polite">
          {usage === null
            ? 'Checking your turns…'
            : typeof usage === 'string'
              ? usage
              : `${usage.calls_left} of ${usage.calls_limit} turns left today · resets 00:00 UTC`}
        </p>
        <p className="text-muted-foreground">
          A turn is a reply that updates the decision. Messages that don&apos;t change it are free.
        </p>
      </section>

      <section className="flex items-center justify-between gap-4">
        <div>
          <Label htmlFor="jev">Fast turn check (Jev)</Label>
          <p className="text-muted-foreground">
            {config?.jev_available
              ? 'Checks each message with Jev, a cheaper model router; Settle falls back to its usual check if Jev is slow.'
              : 'Not available yet.'}
          </p>
        </div>
        <Switch
          id="jev"
          checked={jev && Boolean(config?.jev_available)}
          disabled={!config?.jev_available}
          onCheckedChange={(checked) => update({ jev_enabled: checked })}
        />
      </section>

      <section className="flex flex-col gap-2">
        <h3 className="font-semibold">Privacy</h3>
        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-muted-foreground">
          <li>Your decisions stay in this browser. There is no account and no Settle database.</li>
          <li>
            Each message, with the current frame, state and last two replies, passes through
            Settle's server to the model and is not kept: no message text is stored or logged.
          </li>
          <li>
            Models are reached through OpenRouter, routed only to providers that don't store or
            train on prompts.
          </li>
          <li>The server keeps only usage counters: turns and spend per day, with no content.</li>
          <li>No analytics and no error reporting.</li>
          <li>
            Settle is open source (MIT). It bundles other open-source software:{' '}
            <a
              href="/third-party-licenses.txt"
              target="_blank"
              rel="noreferrer"
              className="text-foreground underline underline-offset-2"
            >
              licences
            </a>
            .
          </li>
        </ul>
      </section>
    </div>
  )
}
