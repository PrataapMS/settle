import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const THEMES = ['Midnight', 'Light', 'Dark', 'Paper'] as const

test.describe('themes', () => {
  for (const theme of THEMES) {
    test(`${theme} applies its class and passes axe`, async ({ page }) => {
      await page.goto('/')
      await page.getByRole('radio', { name: theme }).click()

      await expect(page.locator('html')).toHaveClass(new RegExp(`theme-${theme.toLowerCase()}`))
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations).toEqual([])
    })
  }

  test('the chosen theme survives a reload', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('radio', { name: 'Paper' }).click()
    await expect(page.locator('html')).toHaveClass(/theme-paper/)

    await page.reload()

    await expect(page.locator('html')).toHaveClass(/theme-paper/)
    await expect(page.getByRole('radio', { name: 'Paper' })).toHaveAttribute('aria-checked', 'true')
  })
})
