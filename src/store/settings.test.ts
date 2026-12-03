import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SettleDb } from './db'
import { createSettingsStore, DEFAULT_SETTINGS } from './settings'

let db: SettleDb

beforeEach(() => {
  db = new SettleDb(`settle-test-${crypto.randomUUID()}`)
})

afterEach(async () => {
  await db.delete()
})

/** A fresh store on the same database, as after a page reload. */
async function reload() {
  const store = createSettingsStore(db)
  await store.persist.rehydrate()
  return store
}

describe('settings store', () => {
  it('starts with the defaults', async () => {
    const store = await reload()

    expect(store.getState()).toMatchObject(DEFAULT_SETTINGS)
    expect(DEFAULT_SETTINGS).toMatchObject({ theme: 'midnight', split: 50, follow_latest: true })
  })

  it('keeps every setting across a reload', async () => {
    const changed = {
      theme: 'paper',
      density: 'compact',
      follow_latest: false,
      open_sections: { matrix: false, predictions: true },
      split: 40,
      model: 'google/gemini-3.8-flash',
      jev_enabled: true,
    } as const
    ;(await reload()).getState().update(changed)
    await db.ui.get('settings') // let the write land

    expect((await reload()).getState()).toMatchObject(changed)
  })

  it('stores only the settings, as one row', async () => {
    ;(await reload()).getState().update({ theme: 'light' })

    const rows = await db.ui.toArray()
    expect(rows).toHaveLength(1)
    expect(Object.keys(rows[0]!.value as object).sort()).toEqual(
      Object.keys(DEFAULT_SETTINGS).sort(),
    )
  })

  it('replaces an invalid stored value with its default and keeps the rest', async () => {
    await db.ui.put({ key: 'settings', value: { theme: 'neon', split: 90, density: 'compact' } })

    expect((await reload()).getState()).toMatchObject({
      theme: 'midnight',
      split: 50,
      density: 'compact',
    })
  })

  it('refuses an invalid update by keeping the default', async () => {
    const store = await reload()

    store.getState().update({ split: 10 })

    expect(store.getState().split).toBe(50)
  })
})
