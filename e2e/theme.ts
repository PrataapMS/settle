import type { Page } from '@playwright/test'

/** The theme's radio: a header swatch on wider screens, an item in the display menu on phones. */
export async function themeOption(page: Page, theme: string) {
  const swatch = page.getByRole('radio', { name: theme, exact: true })
  if (await swatch.isVisible()) return swatch
  await page.getByRole('button', { name: 'Display options' }).click()
  return page.getByRole('menuitemradio', { name: theme, exact: true })
}

export async function pickTheme(page: Page, theme: string): Promise<void> {
  await (await themeOption(page, theme)).click()
}
