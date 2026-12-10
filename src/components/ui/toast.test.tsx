import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TOAST_TIMEOUT_MS, Toaster, toast, toastStore } from '@/components/ui/toast'

describe('Toaster', () => {
  beforeEach(() => {
    toastStore.setState({ toasts: [] })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('shows a message in a polite live region', () => {
    render(<Toaster />)

    act(() => toast('Local data cleared'))

    const region = screen.getByRole('status')
    expect(region).toHaveAttribute('aria-live', 'polite')
    expect(region).toHaveTextContent('Local data cleared')
  })

  it('dismisses itself after the timeout', () => {
    vi.useFakeTimers()
    render(<Toaster />)

    act(() => toast('Copied v2'))
    expect(screen.getByText('Copied v2')).toBeInTheDocument()
    act(() => vi.advanceTimersByTime(TOAST_TIMEOUT_MS))

    expect(screen.queryByText('Copied v2')).not.toBeInTheDocument()
  })

  it('can be dismissed by hand', async () => {
    const user = userEvent.setup()
    render(<Toaster />)
    act(() => toast('Clipboard blocked'))

    await user.click(screen.getByRole('button', { name: 'Dismiss' }))

    expect(screen.queryByText('Clipboard blocked')).not.toBeInTheDocument()
  })

  it('keeps only the last three messages', () => {
    render(<Toaster />)

    act(() => {
      for (const message of ['first', 'second', 'third', 'fourth']) toast(message)
    })

    expect(screen.queryByText('first')).not.toBeInTheDocument()
    expect(screen.getAllByRole('listitem')).toHaveLength(3)
  })

  it('renders nothing but the region when there is no message', () => {
    render(<Toaster />)

    expect(screen.queryAllByRole('listitem')).toHaveLength(0)
  })
})
