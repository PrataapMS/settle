import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GatewayError, type Gateway } from '@/api/client'
import { createMockGateway } from '@/api/mock'
import { ConversationContext, createConversationStore } from '@/app/conversation'
import { repository, settingsStore } from '@/store'
import { conversation } from '@/test/fixtures'
import { ConversationColumn } from './ConversationColumn'

const main = conversation('rent-or-buy')

beforeEach(async () => {
  await repository.clearAll()
  settingsStore.getState().update({ current_decision: null })
})

afterEach(() => {
  vi.useRealTimers()
})

function failingWith(error: GatewayError): Gateway {
  return { ...createMockGateway(main), route: () => Promise.reject(error) }
}

function renderWith(gateway: Gateway) {
  const store = createConversationStore({ gateway, repo: repository, settings: settingsStore })
  render(
    <ConversationContext value={store}>
      <ConversationColumn />
    </ConversationContext>,
  )
  return userEvent.setup()
}

async function send(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByRole('textbox'), 'Should we rent or buy a flat?{Enter}')
}

describe('API errors in the conversation', () => {
  it.each([
    [401, 'session_required', 'Your session expired. Try again.'],
    [403, 'challenge_failed', "The security check didn't pass. Try again."],
    [413, 'too_large', 'That message is too long: 4,000 characters at most.'],
    [429, 'rate_limited', 'Too many messages at once. Wait a moment, then retry.'],
    [429, 'quota_exhausted', "You've used today's turns; they reset at 00:00 UTC."],
    [503, 'budget_exhausted', 'Settle is resting until tomorrow.'],
    [502, 'upstream_unavailable', 'The model is busy right now. Retry in a moment.'],
    [504, 'upstream_timeout', 'The model took too long to answer. Retry.'],
    [503, 'service_unavailable', 'Settle is not available right now.'],
    [0, 'network', 'Settle could not be reached. Check your connection.'],
  ])('%i %s shows its message', async (status, code, message) => {
    const user = renderWith(failingWith(new GatewayError(status, code, 'raw', undefined, 'req-1')))

    await send(user)

    expect(await screen.findByText(message)).toBeInTheDocument()
    expect(screen.getByText(/Reference: req-1\./)).toBeInTheDocument()
  })

  it('counts down before a rate-limited retry', async () => {
    const user = renderWith(failingWith(new GatewayError(429, 'rate_limited', 'raw', 30)))

    await send(user)

    expect(await screen.findByRole('button', { name: /^Retry in (30|29) s$/ })).toBeDisabled()
  })

  it('disables the composer when the daily quota is used, saying reading and export still work', async () => {
    const user = renderWith(failingWith(new GatewayError(429, 'quota_exhausted', 'raw', 3600)))

    await send(user)

    expect(await screen.findByRole('status')).toHaveTextContent('Reading and export still work.')
    expect(screen.getByRole('textbox')).toBeDisabled()
    expect(screen.queryByRole('button', { name: /^Retry/ })).not.toBeInTheDocument()
  })

  it('enables the composer again once the block expires', async () => {
    const now = vi.spyOn(Date, 'now')
    const user = renderWith(failingWith(new GatewayError(503, 'budget_exhausted', 'raw', 2)))
    await send(user)
    expect(await screen.findByRole('textbox')).toBeDisabled()

    now.mockReturnValue(Date.now() + 5000)
    await act(() => new Promise((resolve) => setTimeout(resolve, 1100)))

    expect(screen.getByRole('textbox')).toBeEnabled()
    now.mockRestore()
  })
})
