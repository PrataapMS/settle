import { expect, test } from '@playwright/test'

declare global {
  interface Window {
    cspViolations: string[]
  }
}

test('the app runs under the production CSP without violations', async ({ page }) => {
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

  expect(await page.evaluate(() => window.cspViolations)).toEqual([])
})
