import { useRef, useState } from 'react'
import { toast } from '@/components/ui/toast'
import { Button } from '@/components/ui/button'
import { repository, settingsStore } from '@/store'
import { ImportError, type PreparedImport } from '@/store/transfer'

/** Import a decision file (docs/06, Export file); Replace or Cancel when it is already here. */
export function ImportDecision({ onDone }: { onDone?: () => void }) {
  const input = useRef<HTMLInputElement>(null)
  const [clash, setClash] = useState<PreparedImport | null>(null)

  const commit = async (prepared: PreparedImport, replace: boolean) => {
    await repository.commitImport(prepared, { replace })
    settingsStore.getState().update({ current_decision: prepared.file.decision.id })
    onDone?.()
    toast(
      prepared.engineChanged
        ? `Imported “${prepared.file.decision.title}”. Its numbers were recomputed by this version of Settle.`
        : `Imported “${prepared.file.decision.title}”`,
    )
  }

  const onFile = async (file: File) => {
    try {
      const prepared = await repository.prepareImport(file)
      if (prepared.clash) setClash(prepared)
      else await commit(prepared, false)
    } catch (error) {
      toast(error instanceof ImportError ? error.message : 'That file could not be imported.')
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
        Import
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void onFile(file)
        }}
      />
      {clash && (
        <div
          role="alertdialog"
          aria-label="Replace this decision?"
          className="flex w-full flex-wrap items-center gap-2 rounded-md border p-3 text-[13px]"
        >
          <span className="flex-1">
            “{clash.file.decision.title}” is already on this device. Replace it with the file?
          </span>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => void commit(clash, true).then(() => setClash(null))}
          >
            Replace
          </Button>
          <Button size="sm" variant="outline" onClick={() => setClash(null)}>
            Cancel
          </Button>
        </div>
      )}
    </>
  )
}
