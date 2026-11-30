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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Progress } from '@/components/ui/progress'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@/components/ui/sheet'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useTheme } from '@/theme/theme-context'
import { toast } from 'sonner'
import { THEMES, THEME_LABELS, type Theme } from '@/theme/themes'

// Placeholder page until the app shell lands: shows the core components under each theme.
export function ThemePreview() {
  const { theme, setTheme } = useTheme()

  return (
    <main className="mx-auto flex max-w-3xl flex-col gap-6 p-6">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-xl font-semibold">Settle theme preview</h1>
          <p className="text-muted-foreground text-sm">
            Sample components for checking the four themes. Nothing on this page is live yet.
          </p>
        </div>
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

      <Card>
        <CardHeader>
          <CardTitle>Overlays</CardTitle>
          <CardDescription>Toasts, dialogs and sheets under the production CSP.</CardDescription>
        </CardHeader>
        <CardFooter className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => toast('Copied to the clipboard')}>
            Show toast
          </Button>
          <Dialog>
            <DialogTrigger asChild>
              <Button variant="outline">Open dialog</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Review the frame</DialogTitle>
                <DialogDescription>Options, criteria and weights appear here.</DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>
          <Sheet>
            <SheetTrigger asChild>
              <Button variant="outline">Open sheet</Button>
            </SheetTrigger>
            <SheetContent side="left">
              <SheetHeader>
                <SheetTitle>Decisions</SheetTitle>
                <SheetDescription>Your saved decisions appear here.</SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>
        </CardFooter>
      </Card>
    </main>
  )
}
