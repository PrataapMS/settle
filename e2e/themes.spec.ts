import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

const THEMES = ['Midnight', 'Light', 'Dark', 'Paper'] as const

/** Runs in the page: resolves true once the saved settings in IndexedDB hold `theme`. */
function storedTheme(theme: string): Promise<boolean> {
  return new Promise((resolve) => {
    const open = indexedDB.open('settle')
    open.onsuccess = () => {
      const read = open.result.transaction('ui').objectStore('ui').get('settings')
      read.onsuccess = () => {
        open.result.close()
        resolve((read.result as { value?: { theme?: string } } | undefined)?.value?.theme === theme)
      }
      read.onerror = () => resolve(false)
    }
    open.onerror = () => resolve(false)
  })
}

test.describe('themes', () => {
  for (const theme of THEMES) {
    test(`${theme} applies its class and passes axe`, async ({ page }) => {
      await page.goto('/')
      await page.getByRole('radio', { name: theme }).click()

      await expect(page.locator('html')).toHaveClass(new RegExp(`theme-${theme.toLowerCase()}`))
      // A picked starter, so its chip and the composer note are checked too.
      await page.getByRole('radio', { name: 'Job offer' }).click()
      await expect(page.getByText('Starting from: Job offer')).toBeVisible()
      const { violations } = await new AxeBuilder({ page }).analyze()
      expect(violations).toEqual([])
    })
  }

  test('the chosen theme survives a reload', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('radio', { name: 'Paper' }).click()
    await expect(page.locator('html')).toHaveClass(/theme-paper/)

    // The settings write to IndexedDB is asynchronous; a reload before it commits would abort it.
    await page.waitForFunction(storedTheme, 'paper')
    await page.reload()

    await expect(page.locator('html')).toHaveClass(/theme-paper/)
    await expect(page.getByRole('radio', { name: 'Paper' })).toHaveAttribute('aria-checked', 'true')
  })
})

test('the phone layout switches between conversation and decision', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const view = page.getByRole('radiogroup', { name: 'View' })

  await view.getByRole('radio', { name: 'Decision' }).click()
  await expect(page.getByRole('complementary', { name: 'Decision panel' })).toBeVisible()
  await expect(page.getByRole('region', { name: 'Conversation' })).toHaveCount(0)

  await view.getByRole('radio', { name: 'Conversation' }).click()
  await expect(page.getByRole('region', { name: 'Conversation' })).toBeVisible()
})

test('the decisions sheet starts empty and offers a new decision', async ({ page }) => {
  await page.goto('/')

  await page.getByRole('button', { name: 'Decisions' }).click()

  const sheet = page.getByRole('dialog', { name: 'Decisions' })
  await expect(sheet.getByText('No decisions yet.')).toBeVisible()
  await expect(sheet.getByRole('button', { name: 'New decision' })).toBeVisible()
  await expect(sheet.getByRole('switch', { name: 'Panel follows the latest turn' })).toBeChecked()
})
