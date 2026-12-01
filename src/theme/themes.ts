export const THEMES = ['midnight', 'light', 'dark', 'paper'] as const

export type Theme = (typeof THEMES)[number]

export const DEFAULT_THEME: Theme = 'midnight'

export const THEME_LABELS: Record<Theme, string> = {
  midnight: 'Midnight',
  light: 'Light',
  dark: 'Dark',
  paper: 'Paper',
}

/** Background and accent of each theme, for the header swatches (from tokens.css). */
export const THEME_SWATCHES: Record<Theme, { background: string; accent: string }> = {
  midnight: { background: '#0b0f12', accent: '#6bc9ca' },
  light: { background: '#ffffff', accent: '#1378ae' },
  dark: { background: '#16191b', accent: '#4dbced' },
  paper: { background: '#f6f3ec', accent: '#22567c' },
}

// shadcn components style dark mode through `dark:` variants, which key off a `dark` class.
const DARK_THEMES: ReadonlySet<Theme> = new Set(['midnight', 'dark'])

export function isDarkTheme(theme: Theme): boolean {
  return DARK_THEMES.has(theme)
}

export function themeClassName(theme: Theme): string {
  return `theme-${theme}`
}
