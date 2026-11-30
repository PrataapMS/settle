import { describe, expect, it } from 'vitest'
import { THEMES, isDarkTheme, themeClassName } from './themes'

describe('themes', () => {
  it('lists the four themes with midnight first', () => {
    expect(THEMES).toEqual(['midnight', 'light', 'dark', 'paper'])
  })

  it('marks only dark-style themes as dark so shadcn dark: variants apply', () => {
    expect(THEMES.filter(isDarkTheme)).toEqual(['midnight', 'dark'])
  })

  it('maps a theme to its tokens.css class', () => {
    expect(themeClassName('paper')).toBe('theme-paper')
  })
})
