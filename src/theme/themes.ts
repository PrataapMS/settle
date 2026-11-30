export const THEMES = ['midnight', 'light', 'dark', 'paper'] as const

export type Theme = (typeof THEMES)[number]

export const DEFAULT_THEME: Theme = 'midnight'

export const THEME_LABELS: Record<Theme, string> = {
  midnight: 'Midnight',
  light: 'Light',
  dark: 'Dark',
  paper: 'Paper',
}

// shadcn components style dark mode through `dark:` variants, which key off a `dark` class.
const DARK_THEMES: ReadonlySet<Theme> = new Set(['midnight', 'dark'])

export function isDarkTheme(theme: Theme): boolean {
  return DARK_THEMES.has(theme)
}

export function themeClassName(theme: Theme): string {
  return `theme-${theme}`
}
