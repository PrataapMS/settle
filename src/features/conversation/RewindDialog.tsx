import { useConversation } from '@/app/conversation'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'

/** Confirms /rewind vN (docs/06, Rewind). */
export function RewindDialog() {
  const toV = useConversation((s) => s.rewindTo)
  const confirm = useConversation((s) => s.confirmRewind)

  return (
    <AlertDialog open={toV !== null} onOpenChange={(open) => !open && void confirm(false)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Restore v{toV}?</AlertDialogTitle>
          <AlertDialogDescription>
            v{toV} comes back as a new version and the next turn builds on it. Later versions stay
            viewable, marked superseded.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={() => void confirm(true)}>Restore v{toV}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
