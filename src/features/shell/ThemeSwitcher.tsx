import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTheme } from '@/theme/theme-context'
import { THEMES, THEME_LABELS, THEME_SWATCHES, type Theme } from '@/theme/themes'

/** Header swatches: one radio per theme, labelled by name. */
export function ThemeSwitcher() {
  const { theme, setTheme } = useTheme()

  return (
    <ToggleGroup
      type="single"
      aria-label="Theme"
      value={theme}
      onValueChange={(value) => value && setTheme(value as Theme)}
      spacing={1}
    >
      {THEMES.map((option) => (
        <ToggleGroupItem
          key={option}
          value={option}
          aria-label={THEME_LABELS[option]}
          title={THEME_LABELS[option]}
          className="size-11 rounded-full p-0 data-[state=on]:bg-transparent"
        >
          <span
            className="flex size-8 items-center justify-center rounded-full border-2 border-border in-data-[state=on]:border-foreground"
            style={{ background: THEME_SWATCHES[option].background }}
          >
            <span
              className="size-3 rounded-full"
              style={{ background: THEME_SWATCHES[option].accent }}
            />
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}
