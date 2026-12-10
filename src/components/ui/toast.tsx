import { useEffect, useRef } from 'react'
import { XIcon } from 'lucide-react'
import { createStore, useStore } from 'zustand'
import { cn } from 'cn'

/**
 * Settle's own toasts. Deliberately not a toast library: every one we looked at writes its
 * stylesheet into the page at runtime, which the content security policy would have to allow
 * (docs/10). These are Tailwind classes on a plain element, so nothing is injected.
 */

export const TOAST_TIMEOUT_MS = 5_000
// Enough for the rare burst (copy, then import); older ones drop off the top.
const MAX_TOASTS = 3

export interface Toast {
  id: string
  message: string
}

interface ToastState {
  toasts: Toast[]
  add: (message: string) => void
  dismiss: (id: string) => void
}

let nextId = 0

export const toastStore = createStore<ToastState>()((set) => ({
  toasts: [],
  add: (message) => {
    nextId += 1
    const toast = { id: `toast-${nextId}`, message }
    set((state) => ({ toasts: [...state.toasts, toast].slice(-MAX_TOASTS) }))
  },
  dismiss: (id) => set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) })),
}))

/** Says what just happened. Callable from anywhere, including outside React. */
export function toast(message: string): void {
  toastStore.getState().add(message)
}

function ToastItem({ toast: item }: { toast: Toast }) {
  const dismiss = useStore(toastStore, (state) => state.dismiss)
  // One timer per toast, restarted only if the toast itself changes.
  const dismissRef = useRef(dismiss)
  dismissRef.current = dismiss

  useEffect(() => {
    const timer = setTimeout(() => dismissRef.current(item.id), TOAST_TIMEOUT_MS)
    return () => clearTimeout(timer)
  }, [item.id])

  return (
    <li
      data-slot="toast"
      className={cn(
        'pointer-events-auto flex items-start gap-3 rounded-lg border bg-popover px-4 py-3',
        'text-sm text-popover-foreground shadow-lg',
        'animate-in fade-in slide-in-from-bottom-2',
      )}
    >
      <span className="min-w-0 flex-1 wrap-anywhere">{item.message}</span>
      <button
        type="button"
        onClick={() => dismiss(item.id)}
        aria-label="Dismiss"
        className="-mr-1 rounded-sm text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      >
        <XIcon className="size-4" aria-hidden="true" />
      </button>
    </li>
  )
}

/** The live region every toast appears in. Mounted once, beside the app. */
export function Toaster() {
  const toasts = useStore(toastStore, (state) => state.toasts)

  return (
    <div
      data-slot="toaster"
      role="status"
      aria-live="polite"
      aria-relevant="additions text"
      className="pointer-events-none fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-sm p-4 sm:inset-x-auto sm:right-0"
    >
      <ol className="flex flex-col gap-2">
        {toasts.map((item) => (
          <ToastItem key={item.id} toast={item} />
        ))}
      </ol>
    </div>
  )
}
