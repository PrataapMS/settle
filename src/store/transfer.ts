import { canonical } from '@/core/canonical'
import { replay, ReplayError, verifyChain } from '@/core/replay'
import { ExportFile, type State } from '@/core/schema'
import { decisionLog, deleteDecisionData, type CheckRow, type SettleDb } from './db'

/** Import files are untrusted (docs/10, Import); anything larger is refused unread. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024

export type ImportErrorCode = 'too_large' | 'not_json' | 'invalid' | 'tampered' | 'refused'

/** Why a file can't be imported, in words the user can act on. */
export class ImportError extends Error {
  override name = 'ImportError'
  readonly code: ImportErrorCode
  /** The first entry that failed, for `tampered` and `refused`. */
  readonly seq: number | undefined
  constructor(code: ImportErrorCode, message: string, seq?: number) {
    super(message)
    this.code = code
    this.seq = seq
  }
}

/** A clash with a stored decision; the user chose neither Replace nor Cancel yet. */
export class ImportClashError extends Error {
  override name = 'ImportClashError'
}

export interface ExportOptions {
  appVersion: string
  includeChecks?: boolean
  now?: Date
}

/** A checked file, ready to store; `clash` asks the user "Replace or Cancel?". */
export interface PreparedImport {
  file: ExportFile
  state: State
  clash: boolean
  /** The file's state differs from the replayed one: it was made by another engine version. */
  engineChanged: boolean
}

/** Builds the decision file (docs/06, Export file); serialise it with `JSON.stringify`. */
export async function exportDecision(
  db: SettleDb,
  decisionId: string,
  { appVersion, includeChecks = false, now = new Date() }: ExportOptions,
): Promise<ExportFile> {
  const [row, log, checks] = await db.transaction('r', db.decisions, db.log, db.checks, () =>
    Promise.all([
      db.decisions.get(decisionId),
      decisionLog(db, decisionId).toArray(),
      db.checks.where('decision_id').equals(decisionId).toArray(),
    ]),
  )
  if (!row || log.length === 0) throw new Error(`exportDecision: no decision ${decisionId}`)
  return {
    format: 'settle-decision',
    version: 1,
    exported_at: now.toISOString(),
    app_version: appVersion,
    decision: { id: row.id, title: row.title, created_at: log[0]!.at },
    log,
    state: replay(log).state,
    ...(includeChecks
      ? { checks: checks.sort((a, b) => a.v - b.v || a.i - b.i).map(({ v, i }) => ({ v, i })) }
      : {}),
  }
}

/** Reads and checks a file: size, JSON, schema, hash chain, then a full replay. Writes nothing. */
export async function prepareImport(db: SettleDb, blob: Blob): Promise<PreparedImport> {
  if (blob.size > MAX_IMPORT_BYTES) {
    throw new ImportError('too_large', 'That file is larger than 5 MB.')
  }
  let json: unknown
  try {
    json = JSON.parse(await blob.text())
  } catch {
    throw new ImportError('not_json', 'That file is not a Settle decision file.')
  }
  const parsed = ExportFile.safeParse(json)
  if (!parsed.success) {
    throw new ImportError('invalid', 'That file is not a Settle decision file.')
  }
  // Keep the file's own key order so a re-export is byte-identical; the schema only validates.
  const file = json as ExportFile

  const badSeq =
    file.log.findIndex((entry) => entry.decision_id !== file.decision.id) + 1 ||
    (await verifyChain(file.log))
  if (badSeq) {
    throw new ImportError('tampered', `The file was changed at entry ${badSeq}.`, badSeq)
  }

  let state: State
  try {
    state = replay(file.log).state
  } catch (error) {
    if (!(error instanceof ReplayError)) throw error
    throw new ImportError('refused', `Entry ${error.seq} can't be replayed.`, error.seq)
  }

  return {
    file,
    state,
    clash: (await db.decisions.get(file.decision.id)) !== undefined,
    engineChanged: canonical(file.state) !== canonical(state),
  }
}

/** Stores a prepared file; on a clash only `replace: true` swaps out the stored decision. */
export async function commitImport(
  db: SettleDb,
  { file, state }: PreparedImport,
  { replace = false }: { replace?: boolean } = {},
): Promise<void> {
  const id = file.decision.id
  const checks: CheckRow[] = (file.checks ?? []).map(({ v, i }) => ({ decision_id: id, v, i }))
  await db.transaction('rw', [db.decisions, db.log, db.checks, db.telemetry], async () => {
    if (await db.decisions.get(id)) {
      if (!replace) throw new ImportClashError(`Decision ${id} already exists.`)
      await deleteDecisionData(db, id)
    }
    await db.decisions.put({
      id,
      title: state.title,
      created_at: Date.parse(file.log[0]!.at),
      updated_at: Date.parse(file.log.at(-1)!.at),
      state,
      archived: false,
    })
    await db.log.bulkAdd(file.log)
    await db.checks.bulkAdd(checks)
  })
}
