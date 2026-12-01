import { useLayoutEffect, useMemo, type ReactNode } from 'react'
import { settingsStore as appSettings, useSettings } from '@/store'
import type { SettingsStore } from '@/store/settings'
import { ThemeContext } from './theme-context'
import { THEMES, isDarkTheme, themeClassName, type Theme } from './themes'

interface ThemeProviderProps {
  children: ReactNode
  /** Where the theme and density are kept; the app's persisted settings by default. */
  store?: SettingsStore
}

export function ThemeProvider({ children, store = appSettings }: ThemeProviderProps) {
  const theme = useSettings((s) => s.theme, store)
  const density = useSettings((s) => s.density, store)

  // Layout effect so the first paint already carries the theme class (no flash of the default).
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.remove(...THEMES.map(themeClassName))
    root.classList.add(themeClassName(theme))
    root.classList.toggle('dark', isDarkTheme(theme))
    root.classList.toggle('density-compact', density === 'compact')
  }, [theme, density])

  const value = useMemo(
    () => ({ theme, setTheme: (next: Theme) => store.getState().update({ theme: next }) }),
    [theme, store],
  )

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
