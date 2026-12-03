import { readFileSync, writeFileSync } from 'node:fs'
import AxeBuilder from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { said, useOwnClientIp } from './mock-worker.ts'
import { pickTheme } from './theme.ts'

// docs/09: the main flows end to end, keyboard friendly, with axe in every theme.

const THEMES = ['Midnight', 'Light', 'Dark', 'Paper'] as const

test.beforeEach(async ({ page }) => {
  await useOwnClientIp(page)
  await page.goto('/')
})

async function say(page: Page, text: string) {
  const composer = page.getByRole('textbox', { name: /Your decision|Follow up/ })
  await composer.fill(text)
  await composer.press('Enter')
}

async function start(page: Page) {
  await say(page, said(0))
  await page.getByRole('button', { name: 'Start with this frame' }).click()
  await expect(page.getByRole('article', { name: 'Turn 1' })).toBeVisible()
}

async function goldenPath(page: Page) {
  await start(page)
  await say(page, said(1))
  await expect(page.getByRole('article', { name: 'Turn 2' })).toBeVisible()
  await say(page, said(3))
  await expect(page.getByRole('article', { name: 'Turn 3' })).toBeVisible()
}

async function openPanel(page: Page) {
  const decisionView = page.getByRole('radio', { name: /^Decision · v/ })
  if (await decisionView.isVisible()) await decisionView.click()
}

test('golden path: three turns and the panel follows', async ({ page }) => {
  await goldenPath(page)

  await openPanel(page)
  await expect(page.getByText('Decision state v3')).toBeVisible()
  await expect(page.getByRole('group', { name: 'Scores' })).toContainText('74%')
})

test('golden path with the keyboard only', async ({ page }) => {
  const composer = page.getByRole('textbox', { name: 'Your decision' })
  await composer.focus()
  await page.keyboard.insertText(said(0))
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Review the frame' })
  await expect(dialog).toBeVisible()
  // Tab to the confirm button and press it, without the mouse.
  const startButton = dialog.getByRole('button', { name: 'Start with this frame' })
  for (
    let i = 0;
    i < 150 && !(await startButton.evaluate((el) => el === document.activeElement));
    i++
  ) {
    await page.keyboard.press('Tab')
  }
  await expect(startButton).toBeFocused()
  await page.keyboard.press('Enter')

  const turn1 = page.getByRole('article', { name: 'Turn 1' })
  await expect(turn1).toBeFocused()
  await page.getByRole('textbox', { name: 'Follow up' }).focus()
  await page.keyboard.insertText(said(1))
  await page.keyboard.press('Enter')
  await expect(page.getByRole('article', { name: 'Turn 2' })).toBeFocused()
})

test('starter: a picked common decision is sent by id with the first message', async ({ page }) => {
  const chips = page.getByRole('radiogroup', { name: 'Start from a common decision' })
  await chips.getByRole('radio', { name: 'Rent or buy' }).click()
  await expect(page.getByText('Starting from: Rent or buy')).toBeVisible()
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  )
  expect(overflow).toBe(0)

  const frameTurn = page.waitForRequest('**/api/frame-turn')
  await say(page, said(0))

  expect((await frameTurn).postDataJSON()).toMatchObject({ text: said(0), starter: 'rent_or_buy' })
  await page.getByRole('button', { name: 'Start with this frame' }).click()
  await expect(page.getByRole('article', { name: 'Turn 1' })).toBeVisible()
  await expect(page.getByText(/Starting from:/)).toHaveCount(0)
})

test('clarify: a vague message is not applied until the user says so', async ({ page }) => {
  await start(page)
  await say(page, said(1))
  await expect(page.getByRole('article', { name: 'Turn 2' })).toBeVisible()

  await say(page, said(2))
  await expect(page.getByText('State stays v2')).toBeVisible()
  await page.getByRole('button', { name: 'It is relevant: apply it anyway' }).click()

  await expect(page.getByRole('article', { name: 'Turn 3' })).toContainText('you applied it')
})

test('meta: /transparency keeps the version and opens panel sections', async ({ page }) => {
  await start(page)

  await say(page, '/transparency')
  await expect(page.getByText('Decision state unchanged · v1')).toBeVisible()
  await page.getByRole('button', { name: 'Clearance' }).first().click()

  await expect(page.getByRole('region', { name: 'Actions by rung' })).toBeVisible()
})

test('rewind: /rewind v1 asks first, then restores v1 as a new version', async ({ page }) => {
  await start(page)
  await say(page, said(1))
  await expect(page.getByRole('article', { name: 'Turn 2' })).toBeVisible()

  await say(page, '/rewind v1')
  await page.getByRole('button', { name: 'Restore v1' }).click()

  await expect(page.getByText('You restored v1 as v3')).toBeVisible()
  await openPanel(page)
  await expect(page.getByText('Decision state v3')).toBeVisible()
})

test('export, clear and import bring the decision back', async ({ page }) => {
  await goldenPath(page)
  await openPanel(page)
  await page.getByRole('button', { name: /^Decision state/ }).click()

  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export decision file' }).click()
  const file = await (await download).path()

  await page.getByRole('button', { name: 'Decisions' }).click()
  await page.getByRole('button', { name: 'Clear local data' }).click()
  await page.getByRole('button', { name: 'Clear everything' }).click()
  await expect(page.getByRole('heading', { name: 'New decision' })).toBeVisible()

  await page.getByRole('button', { name: 'Decisions' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import' }).click()
  await (await chooser).setFiles(file)

  await expect(page.getByRole('heading', { name: 'Rent or buy a house' })).toBeVisible()
  await openPanel(page)
  await expect(page.getByText('Decision state v3')).toBeVisible()
})

test('importing a decision that is already here asks to replace it', async ({ page }) => {
  await start(page)
  await openPanel(page)
  await page.getByRole('button', { name: /^Decision state/ }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export decision file' }).click()
  const file = await (await download).path()

  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import' }).click()
  await (await chooser).setFiles(file)

  const ask = page.getByRole('alertdialog', { name: 'Replace this decision?' })
  await expect(ask).toBeVisible()
  await ask.getByRole('button', { name: 'Replace' }).click()
  await expect(ask).toHaveCount(0)
  await expect(page.getByText('Decision state v1')).toBeVisible()
})

// Scenario S12 (evals/scenarios.md): one character changed in a log entry is caught on import.
test('importing a file with an edited log entry is refused, naming the entry', async ({ page }) => {
  await goldenPath(page)
  await openPanel(page)
  await page.getByRole('button', { name: /^Decision state/ }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Export decision file' }).click()
  const exported = await (await download).path()
  const file = JSON.parse(readFileSync(exported, 'utf8')) as {
    log: { seq: number; user_text?: string }[]
  }
  const entry = file.log[1]
  expect(entry.seq).toBe(2)
  entry.user_text = entry.user_text!.replace('renting', 'rentinG')
  const tampered = test.info().outputPath('tampered.json')
  writeFileSync(tampered, JSON.stringify(file))

  await page.getByRole('button', { name: 'Decisions' }).click()
  const chooser = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Import' }).click()
  await (await chooser).setFiles(tampered)

  await expect(page.getByText('The file was changed at entry 2.')).toBeVisible()
  await expect(page.getByRole('alertdialog', { name: 'Replace this decision?' })).toHaveCount(0)
})

test('a very long message wraps instead of widening the page', async ({ page }) => {
  await start(page)
  const unbroken = 'x'.repeat(1500)

  await say(page, `${unbroken} and more words after it`)
  await expect(page.getByText(/^x{1500} and more/).first()).toBeVisible()

  const overflow = await page.evaluate(() => {
    const column = document.querySelector('section[aria-label="Conversation"]')!
    return {
      page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      column: column.scrollWidth - column.clientWidth,
    }
  })
  expect(overflow).toEqual({ page: 0, column: 0 })
})

for (const theme of THEMES) {
  test(`a populated decision has no serious axe violations in ${theme}`, async ({ page }) => {
    await pickTheme(page, theme)
    await goldenPath(page)
    await openPanel(page)
    await page.getByRole('button', { name: 'Expand all' }).click()

    const { violations } = await new AxeBuilder({ page }).analyze()
    const serious = violations.filter((v) => v.impact === 'serious' || v.impact === 'critical')
    expect(
      serious.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`),
    ).toEqual([])
  })
}
