import { expect, test, type Page } from '@playwright/test'

declare global {
  interface Window {
    cspViolations: string[]
  }
}

const THEMES = ['Midnight', 'Light', 'Dark', 'Paper'] as const

async function openWithViolationRecorder(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.cspViolations = []
    document.addEventListener('securitypolicyviolation', (event) => {
      window.cspViolations.push(`${event.effectiveDirective} blocked ${event.blockedURI}`)
    })
  })
  const response = await page.goto('/')
  expect(response?.headers()['content-security-policy']).toContain(
    "require-trusted-types-for 'script'",
  )
  await expect(page.getByRole('heading', { name: 'Settle theme preview' })).toBeVisible()
}

function violations(page: Page): Promise<string[]> {
  return page.evaluate(() => window.cspViolations)
}

test('the app runs under the production CSP without violations', async ({ page }) => {
  await openWithViolationRecorder(page)

  expect(await violations(page)).toEqual([])
})

for (const theme of THEMES) {
  test(`a toast renders styled in ${theme}`, async ({ page }) => {
    await openWithViolationRecorder(page)
    await page.getByRole('radio', { name: theme }).click()

    await page.getByRole('button', { name: 'Show toast' }).click()

    const toast = page.locator('[data-sonner-toast]')
    await expect(toast).toContainText('Copied to the clipboard')
    // Sonner's injected stylesheet positions the toaster and paints the toast with --popover.
    await expect(page.locator('[data-sonner-toaster]')).toHaveCSS('position', 'fixed')
    const popover = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--popover').trim(),
    )
    const background = await toast.evaluate((element) => getComputedStyle(element).backgroundColor)
    const expected = await page.evaluate((color) => {
      const probe = document.createElement('div')
      probe.style.color = color
      document.body.append(probe)
      const resolved = getComputedStyle(probe).color
      probe.remove()
      return resolved
    }, popover)
    expect(background).toBe(expected)
    expect(await violations(page)).toEqual([])
  })
}

for (const overlay of ['dialog', 'sheet'] as const) {
  test(`opening a ${overlay} locks page scroll without violations`, async ({ page }) => {
    await openWithViolationRecorder(page)

    await page.getByRole('button', { name: `Open ${overlay}` }).click()

    await expect(page.getByRole('dialog')).toBeVisible()
    await expect(page.locator('body')).toHaveCSS('overflow', 'hidden')
    expect(await violations(page)).toEqual([])
  })
}
