import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import { GatewayError, type Gateway } from '@/api/client'
import { createMockGateway } from '@/api/mock'
import { ConversationContext, createConversationStore } from '@/app/conversation'
import { repository, settingsStore } from '@/store'
import { conversation } from '@/test/fixtures'
import { SettingsDialog } from './SettingsDialog'

const mock = createMockGateway(conversation('rent-or-buy'))
const twoModels: Gateway = {
  ...mock,
  config: async () => ({
    ...(await mock.config()),
    models: [
      { id: 'google/gemini-3.8-flash', label: 'Gemini 3.8 Flash' },
      { id: 'openai/gpt-5.6-terra', label: 'GPT-5.6 Terra' },
    ],
  }),
  usage: async () => ({ ...(await mock.usage()), calls_left: 37, calls_limit: 40 }),
}

beforeEach(() => {
  settingsStore.getState().update({ model: null })
})

function renderSettings(gateway: Gateway) {
  const store = createConversationStore({ gateway, repo: repository, settings: settingsStore })
  render(
    <ConversationContext value={store}>
      <SettingsDialog />
    </ConversationContext>,
  )
  return userEvent.setup()
}

describe('settings dialog', () => {
  it('lists the allowlisted models and saves the choice', async () => {
    const user = renderSettings(twoModels)
    await user.click(screen.getByRole('button', { name: 'Settings' }))
    const models = await screen.findByRole('radiogroup', { name: 'Model' })

    expect(within(models).getByRole('radio', { name: 'Gemini 3.8 Flash (default)' })).toBeChecked()
    await user.click(within(models).getByRole('radio', { name: 'GPT-5.6 Terra' }))

    expect(settingsStore.getState().model).toBe('openai/gpt-5.6-terra')
  })

  it('shows the turns left today', async () => {
    const user = renderSettings(twoModels)
    await user.click(screen.getByRole('button', { name: 'Settings' }))

    expect(
      await screen.findByText('37 of 40 turns left today · resets 00:00 UTC'),
    ).toBeInTheDocument()
    expect(screen.getByText(/Messages that don.t change it are free/)).toBeInTheDocument()
  })

  it('links to the licence notices', async () => {
    const user = renderSettings(twoModels)
    await user.click(screen.getByRole('button', { name: 'Settings' }))

    expect(await screen.findByRole('link', { name: 'licences' })).toHaveAttribute(
      'href',
      '/third-party-licenses.txt',
    )
  })

  it('explains a usage error instead of the count', async () => {
    const user = renderSettings({
      ...twoModels,
      usage: () => Promise.reject(new GatewayError(503, 'budget_exhausted', 'raw')),
    })
    await user.click(screen.getByRole('button', { name: 'Settings' }))

    expect(await screen.findByText('Settle is resting until tomorrow.')).toBeInTheDocument()
  })
})
