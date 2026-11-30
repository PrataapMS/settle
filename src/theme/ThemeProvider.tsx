import { useLayoutEffect, useMemo, useState, type ReactNode } from 'react'
import { ThemeContext } from './theme-context'
import { DEFAULT_THEME, THEMES, isDarkTheme, themeClassName, type Theme } from './themes'

interface ThemeProviderProps {
  children: ReactNode
  initialTheme?: Theme
}

export function ThemeProvider({ children, initialTheme = DEFAULT_THEME }: ThemeProviderProps) {
  const [theme, setTheme] = useState<Theme>(initialTheme)

  // Layout effect so the first paint already carries the theme class (no flash of the default).
  useLayoutEffect(() => {
    const root = document.documentElement
    root.classList.remove(...THEMES.map(themeClassName))
    root.classList.add(themeClassName(theme))
    root.classList.toggle('dark', isDarkTheme(theme))
  }, [theme])

  const value = useMemo(() => ({ theme, setTheme }), [theme])

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}
