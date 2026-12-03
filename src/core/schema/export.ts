import { z } from 'zod'
import { LogEntry } from './log'

// The decision export file (docs/06, Export file). Import validates this, then replays the log
// and recomputes every hash; the file's `state` is never trusted.

/** A ticked next-72h item: version `v`, item index `i`. */
export const CheckTick = z.strictObject({ v: z.int().min(1), i: z.int().min(0) })
export type CheckTick = z.infer<typeof CheckTick>

export const ExportFile = z.strictObject({
  format: z.literal('settle-decision'),
  version: z.literal(1),
  exported_at: z.string(),
  app_version: z.string(),
  decision: z.strictObject({ id: z.string(), title: z.string(), created_at: z.string() }),
  log: z.array(LogEntry).min(1),
  /** For convenience only: compared with the replayed state to warn of an engine change. */
  state: z.unknown(),
  checks: z.array(CheckTick).optional(),
})
export type ExportFile = z.infer<typeof ExportFile>
