import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTheme } from '@/theme/theme-context'
import { THEMES, THEME_LABELS, type Theme } from '@/theme/themes'

// Placeholder page until the app shell lands: shows the core components under each theme.
export function ThemePreview() {
  const { theme, setTheme } = useTheme()

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-xl font-semibold">Settle theme preview</h1>
        <ToggleGroup
          type="single"
          variant="outline"
          aria-label="Theme"
          value={theme}
          onValueChange={(value) => value && setTheme(value as Theme)}
        >
          {THEMES.map((option) => (
            <ToggleGroupItem key={option} value={option} aria-label={THEME_LABELS[option]}>
              {THEME_LABELS[option]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </header>

      <Card>
        <CardHeader>
          <CardTitle>Rent or buy</CardTitle>
          <CardDescription>Decision state v3 · updated just now</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-2">
            <Badge>Leaning</Badge>
            <Badge variant="secondary">Evidence: self-report</Badge>
            <Badge variant="outline">Stakes: high</Badge>
            <Badge variant="destructive">Gate failed</Badge>
          </div>
          <div className="flex flex-col gap-2">
            <div className="flex justify-between text-sm">
              <span>Confidence</span>
              <span className="text-muted-foreground font-mono">72%</span>
            </div>
            <Progress value={72} aria-label="Confidence" />
          </div>
        </CardContent>
        <CardFooter className="flex flex-wrap gap-2">
          <Button>Send</Button>
          <Button variant="secondary">Answer</Button>
          <Button variant="outline">Copy</Button>
          <Button variant="ghost">Expand all</Button>
          <Button variant="destructive">Clear local data</Button>
        </CardFooter>
      </Card>
    </main>
  )
}
