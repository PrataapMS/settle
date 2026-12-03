import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

// docs/10, PWA: an installable app whose shell, and the decisions stored in it, open offline.

const EXPECTED = join(import.meta.dirname, '..', 'fixtures', 'rent-or-buy', 'expected')
const fixture = (file: string): unknown => JSON.parse(readFileSync(join(EXPECTED, file), 'utf8'))

/** The rent-or-buy decision as an export file, so this test needs no model or session. */
function decisionFile(path: string): string {
  const log = fixture('log.json') as { at: string }[]
  const state = fixture('final-state.json') as { title: string }
  const file = {
    format: 'settle-decision',
    version: 1,
    exported_at: '2026-12-01T00:00:00.000Z',
    app_version: 'e2e',
    decision: { id: 'dec_rent_or_buy', title: state.title, created_at: log[0].at },
    log,
    state,
  }
  writeFileSync(path, JSON.stringify(file))
  return path
}

/** Loads the app and waits until its service worker is active (the precache is complete). */
async function install(page: Page): Promise<void> {
  await page.goto('/')
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready
  })
}

const controlled = (page: Page) => page.evaluate(() => navigator.serviceWorker.controller !== null)

test('the manifest, icons and service worker are served', async ({ page, request }) => {
  await page.goto('/')
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/manifest.webmanifest',
  )

  const manifest = (await (await request.get('/manifest.webmanifest')).json()) as {
    name: string
    display: string
    icons: { src: string; purpose?: string }[]
  }
  expect(manifest).toMatchObject({ name: 'Settle', display: 'standalone' })
  expect(manifest.icons.some((icon) => icon.purpose === 'maskable')).toBe(true)
  for (const { src } of manifest.icons) expect((await request.get(`/${src}`)).ok()).toBe(true)

  const worker = await (await request.get('/sw.js')).text()
  // importScripts is a Trusted Types sink; the worker is one self-contained file.
  expect(worker).not.toContain('importScripts(')
  expect(worker).toContain('/^\\/api(\\/|$)/')
  expect(worker).not.toMatch(/url:"\/?api\//)
})

test('a stored decision opens offline after the first visit', async ({ page, context }) => {
  await install(page)

  await page.getByRole('button', { name: 'Decisions' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import' }).click()
  await (await chooser).setFiles(decisionFile(test.info().outputPath('rent-or-buy.settle.json')))
  const title = page.getByRole('heading', { name: 'Rent or buy a house' })
  await expect(title).toBeVisible()

  await context.setOffline(true)
  await page.reload()
  expect(await controlled(page)).toBe(true)
  await expect(page.getByRole('heading', { name: 'New decision' }).or(title)).toBeVisible()
  await page.getByRole('button', { name: 'Decisions' }).click()
  await page.getByRole('button', { name: /Rent or buy a house/ }).click()
  await expect(title).toBeVisible()
})

test('/api is never answered from the app shell', async ({ page, context }) => {
  await install(page)
  await page.reload()
  expect(await controlled(page)).toBe(true)

  const response = await page.goto('/api/config')
  expect(response?.headers()['content-type']).toContain('application/json')

  await context.setOffline(true)
  await expect(page.goto('/api/config')).rejects.toThrow()
})
