import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { pickTheme, themeOption } from './theme.ts'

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
      await pickTheme(page, theme)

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
    await pickTheme(page, 'Paper')
    await expect(page.locator('html')).toHaveClass(/theme-paper/)

    // The settings write to IndexedDB is asynchronous; a reload before it commits would abort it.
    await page.waitForFunction(storedTheme, 'paper')
    await page.reload()

    await expect(page.locator('html')).toHaveClass(/theme-paper/)
    await expect(await themeOption(page, 'Paper')).toHaveAttribute('aria-checked', 'true')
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

test('the phone header is one row, with theme and density in its menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  const header = page.getByRole('banner')
  expect((await header.boundingBox())!.height).toBeLessThan(60)
  // Labels hidden on phones still name the composer.
  await expect(page.getByRole('textbox', { name: 'Your decision' })).toBeVisible()

  await page.getByRole('button', { name: 'Display options' }).click()
  await page.getByRole('menuitemradio', { name: 'Light' }).click()
  await expect(page.locator('html')).toHaveClass(/theme-light/)

  const rootSize = () => page.evaluate(() => getComputedStyle(document.documentElement).fontSize)
  await expect.poll(rootSize).toBe('13px')
  await page.getByRole('button', { name: 'Display options' }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Compact' }).click()
  await expect(page.locator('html')).toHaveClass(/density-compact/)
  await expect.poll(rootSize).toBe('12px')
})
