import { expect, test, type Page } from '@playwright/test'
import { pickTheme } from './theme.ts'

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
  await expect(page.getByRole('heading', { name: 'New decision' })).toBeVisible()
}

async function clearLocalData(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Decisions' }).click()
  await page.getByRole('button', { name: 'Clear local data' }).click()
  await page.getByRole('button', { name: 'Clear everything' }).click()
}

function violations(page: Page): Promise<string[]> {
  return page.evaluate(() => window.cspViolations)
}

test('the app runs under the production CSP without violations', async ({ page }) => {
  await openWithViolationRecorder(page)

  expect(await violations(page)).toEqual([])
})

test('nothing writes a stylesheet into the page on load', async ({ page }) => {
  await openWithViolationRecorder(page)

  // The policy's one relaxation, style-src-elem 'unsafe-inline', is now needed only while a
  // dialog or sheet holds the scroll lock. A library that injects CSS on load fails here.
  expect(await page.locator('style').count()).toBe(0)
})

for (const theme of THEMES) {
  test(`a toast renders styled in ${theme}`, async ({ page }) => {
    await openWithViolationRecorder(page)
    await pickTheme(page, theme)

    await clearLocalData(page)

    const toast = page.locator('[data-slot="toast"]')
    await expect(toast).toContainText('Local data cleared')
    // The toaster is positioned and painted by the built stylesheet, not by injected CSS.
    await expect(page.locator('[data-slot="toaster"]')).toHaveCSS('position', 'fixed')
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

test('opening the decisions sheet locks page scroll without violations', async ({ page }) => {
  await openWithViolationRecorder(page)

  await page.getByRole('button', { name: 'Decisions' }).click()

  await expect(page.getByRole('dialog', { name: 'Decisions' })).toBeVisible()
  await expect(page.locator('body')).toHaveCSS('overflow', 'hidden')
  expect(await violations(page)).toEqual([])
})

test('opening a confirmation dialog renders without violations', async ({ page }) => {
  await openWithViolationRecorder(page)

  await page.getByRole('button', { name: 'Decisions' }).click()
  await page.getByRole('button', { name: 'Clear local data' }).click()

  await expect(page.getByRole('alertdialog', { name: 'Clear local data?' })).toBeVisible()
  expect(await violations(page)).toEqual([])
})
