import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ThemePreview } from '@/components/ThemePreview'
import { ThemeProvider } from './ThemeProvider'

function renderPreview() {
  return render(
    <ThemeProvider>
      <ThemePreview />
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
})
