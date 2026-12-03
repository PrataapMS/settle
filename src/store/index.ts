import { useLiveQuery } from 'dexie-react-hooks'
import { useStore } from 'zustand'
import { SettleDb, type DecisionRow } from './db'
import { createRepository } from './repo'
import { createSettingsStore, type SettingsState } from './settings'

// The app's single database and the stores built on it. Tests build their own from the factories.

const db = new SettleDb()

export const repository = createRepository(db)

export const settingsStore = createSettingsStore(db)

/** Reads settings in a component; re-renders only when the selected value changes. */
export function useSettings<T>(selector: (state: SettingsState) => T, store = settingsStore): T {
  return useStore(store, selector)
}

/** Every decision, most recently updated first; re-renders on any change. Undefined while loading. */
export function useDecisions(): DecisionRow[] | undefined {
  return useLiveQuery(() => repository.listDecisions(), [])
}
