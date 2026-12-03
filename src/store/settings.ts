import { z } from 'zod'
import { persist, type PersistStorage } from 'zustand/middleware'
import { createStore } from 'zustand/vanilla'
import { DEFAULT_THEME, THEMES } from '@/theme/themes'
import type { SettleDb } from './db'

// UI settings (docs/06, `ui` store). Never keys or session data: the browser holds none, and
// settings are not part of the decision export.

const SETTINGS_KEY = 'settings'

/** Each field falls back to its default on its own, so one bad value never resets the rest. */
export const Settings = z.object({
  theme: z.enum(THEMES).catch(DEFAULT_THEME),
  density: z.enum(['comfortable', 'compact']).catch('comfortable'),
  /** The panel jumps to each new version as it arrives. */
  follow_latest: z.boolean().catch(true),
  /** Panel sections the user opened or closed, by section id; others use their default. */
  open_sections: z.record(z.string(), z.boolean()).catch({}),
  /** Conversation width in percent of the desktop split (docs/08: each side at least 35%). */
  split: z.number().min(35).max(65).catch(50),
  /** Chosen reasoning model id; null uses the server default. Checked against /api/config. */
  model: z.string().nullable().catch(null),
  jev_enabled: z.boolean().catch(false),
  /** The decision open in the app, reopened after a reload; null starts a new one. */
  current_decision: z.string().nullable().catch(null),
})
export type Settings = z.infer<typeof Settings>

export const DEFAULT_SETTINGS: Settings = Settings.parse({})

export interface SettingsState extends Settings {
  update: (patch: Partial<Settings>) => void
}

/** Persists the settings object as is in the `ui` table, under one key. */
function dexieStorage(db: SettleDb): PersistStorage<Settings> {
  return {
    getItem: async (name) => {
      const row = await db.ui.get(name)
      return row ? { state: Settings.parse(row.value), version: 1 } : null
    },
    setItem: async (name, { state }) => {
      await db.ui.put({ key: name, value: state })
    },
    removeItem: async (name) => {
      await db.ui.delete(name)
    },
  }
}

export function createSettingsStore(db: SettleDb) {
  return createStore<SettingsState>()(
    persist(
      (set) => ({
        ...DEFAULT_SETTINGS,
        // Parsing strips the action and replaces any invalid value with its default.
        update: (patch) => set((state) => Settings.parse({ ...state, ...patch })),
      }),
      {
        name: SETTINGS_KEY,
        version: 1,
        storage: dexieStorage(db),
        partialize: (state) => Settings.parse(state),
      },
    ),
  )
}

export type SettingsStore = ReturnType<typeof createSettingsStore>
