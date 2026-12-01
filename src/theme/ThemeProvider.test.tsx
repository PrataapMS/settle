import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ThemeSwitcher } from '@/features/shell/ThemeSwitcher'
import { SettleDb } from '@/store/db'
import { createSettingsStore, type SettingsStore } from '@/store/settings'
import { ThemeProvider } from './ThemeProvider'

let db: SettleDb
let store: SettingsStore

beforeEach(async () => {
  db = new SettleDb(`settle-test-${crypto.randomUUID()}`)
  store = createSettingsStore(db)
  await store.persist.rehydrate()
})

afterEach(async () => {
  await db.delete()
})

function renderPreview(settings = store) {
  return render(
    <ThemeProvider store={settings}>
      <ThemeSwitcher />
    </ThemeProvider>,
  )
}

describe('ThemeProvider', () => {
  it('applies the default midnight theme and the dark class to <html>', () => {
    renderPreview()

    expect(document.documentElement).toHaveClass('theme-midnight', 'dark')
  })

  it('swaps the theme class on <html> when another theme is chosen', async () => {
    const user = userEvent.setup()
    renderPreview()

    await user.click(screen.getByRole('radio', { name: 'Paper' }))

    expect(document.documentElement).toHaveClass('theme-paper')
    expect(document.documentElement).not.toHaveClass('theme-midnight', 'dark')
  })

  it('keeps the chosen theme after a reload', async () => {
    const user = userEvent.setup()
    const { unmount } = renderPreview()
    await user.click(screen.getByRole('radio', { name: 'Light' }))
    unmount()
    document.documentElement.className = ''

    const reloaded = createSettingsStore(db)
    await reloaded.persist.rehydrate()
    renderPreview(reloaded)

    expect(document.documentElement).toHaveClass('theme-light')
  })

  it('applies compact density to <html>', () => {
    renderPreview()

    act(() => {
      store.getState().update({ density: 'compact' })
    })

    expect(document.documentElement).toHaveClass('density-compact')
  })
})
