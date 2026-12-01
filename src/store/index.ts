import { useStore } from 'zustand'
import { SettleDb } from './db'
import { createSettingsStore, type SettingsState, type SettingsStore } from './settings'

// The app's single database and the stores built on it. Tests build their own from the factories.

const db = new SettleDb()

export const settingsStore: SettingsStore = createSettingsStore(db)

/** Reads settings in a component; re-renders only when the selected value changes. */
export function useSettings<T>(selector: (state: SettingsState) => T, store = settingsStore): T {
  return useStore(store, selector)
}
