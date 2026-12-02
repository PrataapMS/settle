import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { createMockGateway } from '@/api/mock'
import { ConversationContext, createConversationStore } from '@/app/conversation'
import type { Pwa } from '@/app/pwa'
import { repository, settingsStore } from '@/store'
import { conversation } from '@/test/fixtures'
import { UpdatePrompt } from './UpdatePrompt'

function fakePwa() {
  const listeners = new Set<() => void>()
  let ready = false
  const source: Pwa = {
    register: () => Promise.resolve(),
    updateReady: () => ready,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    applyUpdate: vi.fn(),
  }
  const makeReady = () => {
    ready = true
    for (const listener of listeners) listener()
  }
  return { source, makeReady }
}

function renderPrompt(source: Pwa) {
  const store = createConversationStore({
    gateway: createMockGateway(conversation('rent-or-buy')),
    repo: repository,
    settings: settingsStore,
  })
  render(
    <ConversationContext value={store}>
      <UpdatePrompt source={source} />
    </ConversationContext>,
  )
  return store
}

describe('UpdatePrompt', () => {
  it('appears when an update is waiting and applies it on request', async () => {
    const { source, makeReady } = fakePwa()
    renderPrompt(source)
    expect(screen.queryByRole('status')).toBeNull()

    act(makeReady)
    expect(screen.getByRole('status')).toHaveTextContent('A new version of Settle is ready.')
    await userEvent.click(screen.getByRole('button', { name: 'Reload to update' }))

    expect(source.applyUpdate).toHaveBeenCalledTimes(1)
  })

  it('waits for a running turn to finish', () => {
    const { source, makeReady } = fakePwa()
    const store = renderPrompt(source)
    act(() => {
      store.setState({ pending: { text: 'We earn more now.', stage: 'checking' } })
      makeReady()
    })

    expect(screen.getByRole('status')).toHaveTextContent('once this turn finishes')
    expect(screen.getByRole('button', { name: 'Reload to update' })).toBeDisabled()

    act(() => store.setState({ pending: null }))
    expect(screen.getByRole('button', { name: 'Reload to update' })).toBeEnabled()
  })
})
