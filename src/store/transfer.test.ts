import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { appendEntry } from '@/core/replay'
import type { ExportFile } from '@/core/schema'
import { conversation, expectedFinal, FIXTURES, storeFixture } from '@/test/fixtures'
import { SettleDb } from './db'
import { createRepository, type Repository } from './repo'
import { ImportClashError, ImportError, MAX_IMPORT_BYTES } from './transfer'

const OPTIONS = { appVersion: '0.1.0', now: new Date('2026-11-01T09:00:00Z') }

let db: SettleDb
let repo: Repository

beforeEach(() => {
  db = new SettleDb(`settle-test-${crypto.randomUUID()}`)
  repo = createRepository(db)
})

afterEach(async () => {
  await db.delete()
})

const asBlob = (value: unknown) =>
  new Blob([typeof value === 'string' ? value : JSON.stringify(value)])

async function importError(value: unknown): Promise<ImportError> {
  const error: unknown = await repo.prepareImport(asBlob(value)).then(
    () => null,
    (e: unknown) => e,
  )
  expect(error).toBeInstanceOf(ImportError)
  return error as ImportError
}

describe('export and import', () => {
  it.each(FIXTURES)('round-trips %s through export, wipe and import', async (fixture) => {
    const id = await storeFixture(repo, fixture)
    await db.checks.bulkAdd([
      { decision_id: id, v: 2, i: 1 },
      { decision_id: id, v: 1, i: 0 },
    ])
    const exported = await repo.exportDecision(id, { ...OPTIONS, includeChecks: true })
    const text = JSON.stringify(exported)

    await repo.deleteDecision(id)
    const prepared = await repo.prepareImport(asBlob(text))
    await repo.commitImport(prepared)

    expect(prepared).toMatchObject({ clash: false, engineChanged: false })
    expect((await repo.loadDecision(id))?.state).toEqual(expectedFinal(fixture))
    expect(JSON.stringify(await repo.exportDecision(id, { ...OPTIONS, includeChecks: true }))).toBe(
      text,
    )
    expect(exported.checks).toEqual([
      { v: 1, i: 0 },
      { v: 2, i: 1 },
    ])
  })

  it('leaves checklist ticks out unless asked', async () => {
    const id = await storeFixture(repo, 'rent-or-buy')
    await db.checks.add({ decision_id: id, v: 1, i: 0 })

    expect(await repo.exportDecision(id, OPTIONS)).not.toHaveProperty('checks')
  })

  it('refuses a file changed by one character, naming the entry', async () => {
    const file = await repo.exportDecision(await storeFixture(repo, 'rent-or-buy'), OPTIONS)
    const text = JSON.stringify(file)
    const userText = (file.log[1] as { user_text: string }).user_text
    const tampered = text.replace(userText, `${userText.slice(0, -1)}!`)
    expect(tampered).not.toBe(text)

    const error = await importError(tampered)

    expect(error).toMatchObject({ code: 'tampered', seq: 2 })
    expect(error.message).toBe('The file was changed at entry 2.')
  })

  it('refuses a correctly hashed log the engine would never have written', async () => {
    const file = await repo.exportDecision(await storeFixture(repo, 'rent-or-buy', 1), OPTIONS)
    const forged = await appendEntry(file.log, file.decision.id, {
      kind: 'rewind',
      at: '2026-10-30T11:00:00+05:30',
      to_v: 7,
    })

    expect(await importError({ ...file, log: [...file.log, forged] })).toMatchObject({
      code: 'refused',
      seq: 2,
    })
  })

  it('refuses entries that belong to another decision', async () => {
    const file = await repo.exportDecision(await storeFixture(repo, 'rent-or-buy'), OPTIONS)

    expect(
      await importError({ ...file, decision: { ...file.decision, id: 'dec_other' } }),
    ).toMatchObject({ code: 'tampered', seq: 1 })
  })

  it('refuses an oversized file without reading it', async () => {
    const blob = new Blob([new Uint8Array(MAX_IMPORT_BYTES + 1)])

    await expect(repo.prepareImport(blob)).rejects.toMatchObject({ code: 'too_large' })
  })

  it.each([
    ['not JSON', '{nope', 'not_json'],
    ['another format', { format: 'other', version: 1 }, 'invalid'],
    ['an empty log', { format: 'settle-decision', version: 1, log: [] }, 'invalid'],
  ])('refuses %s', async (_name, value, code) => {
    expect((await importError(value)).code).toBe(code)
  })

  it('warns when the file was made by a different engine version', async () => {
    const id = await storeFixture(repo, 'rent-or-buy')
    const file = await repo.exportDecision(id, OPTIONS)
    await repo.deleteDecision(id)

    const prepared = await repo.prepareImport(
      asBlob({ ...file, state: { ...(file.state as object), verdict: 'old' } }),
    )

    expect(prepared.engineChanged).toBe(true)
    expect(prepared.state).toEqual(expectedFinal('rent-or-buy'))
  })

  describe('on an id clash', () => {
    let file: ExportFile

    beforeEach(async () => {
      // The stored copy is at v1; the file holds the full decision.
      const id = await storeFixture(repo, 'rent-or-buy')
      file = await repo.exportDecision(id, OPTIONS)
      await repo.deleteDecision(id)
      await storeFixture(repo, 'rent-or-buy', 1)
    })

    it('Replace swaps the stored decision for the file', async () => {
      const prepared = await repo.prepareImport(asBlob(file))
      expect(prepared.clash).toBe(true)

      await repo.commitImport(prepared, { replace: true })

      const loaded = await repo.loadDecision(file.decision.id)
      expect(loaded?.log).toEqual(file.log)
      expect(loaded?.state).toEqual(expectedFinal('rent-or-buy'))
    })

    it('Cancel changes nothing', async () => {
      const before = await repo.loadDecision(file.decision.id)

      const prepared = await repo.prepareImport(asBlob(file))
      await expect(repo.commitImport(prepared)).rejects.toBeInstanceOf(ImportClashError)

      expect(await repo.loadDecision(file.decision.id)).toEqual(before)
      expect(before?.state.v).toBe(1)
    })
  })

  it('exports the first entry time as the creation time', async () => {
    const id = await storeFixture(repo, 'rent-or-buy')

    const file = await repo.exportDecision(id, OPTIONS)

    expect(file.decision).toEqual({
      id,
      title: conversation('rent-or-buy').title,
      created_at: conversation('rent-or-buy').events[0]!.at,
    })
    expect(file.exported_at).toBe('2026-11-01T09:00:00.000Z')
  })
})
