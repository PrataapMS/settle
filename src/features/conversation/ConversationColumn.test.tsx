import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'
import type { Gateway } from '@/api/client'
import { createMockGateway } from '@/api/mock'
import { ConversationContext, createConversationStore } from '@/app/conversation'
import { repository, settingsStore } from '@/store'
import { conversation, storeFixture } from '@/test/fixtures'
import { ConversationColumn } from './ConversationColumn'

const main = conversation('rent-or-buy')
const said = (i: number) => (main.events[i] as { user_text: string }).user_text

beforeEach(async () => {
  await repository.clearAll()
  settingsStore.getState().update({ current_decision: null })
})

function renderConversation(gateway: Gateway = createMockGateway(main)) {
  const store = createConversationStore({
    gateway,
    repo: repository,
    settings: settingsStore,
  })
  render(
    <ConversationContext value={store}>
      <ConversationColumn />
    </ConversationContext>,
  )
  return userEvent.setup()
}

async function say(user: ReturnType<typeof userEvent.setup>, text: string) {
  const composer = await screen.findByRole('textbox')
  await user.clear(composer)
  await user.type(composer, `${text}{Enter}`)
}

async function startDecision(user: ReturnType<typeof userEvent.setup>) {
  await say(user, said(0))
  const dialog = await screen.findByRole('dialog', { name: 'Review the frame' })
  expect(within(dialog).getByRole('textbox', { name: 'Option 1 name' })).toHaveValue('Rent')
  await user.click(within(dialog).getByRole('button', { name: 'Start with this frame' }))
  return screen.findByRole('article', { name: 'Turn 1' })
}

describe('conversation column', () => {
  it('runs the golden path and moves focus to each new turn card', async () => {
    const user = renderConversation()

    const turn1 = await startDecision(user)
    expect(within(turn1).getByText(/Decision update · turn 1/)).toBeInTheDocument()
    await waitFor(() => expect(turn1).toHaveFocus())

    await say(user, said(1))
    const turn2 = await screen.findByRole('article', { name: 'Turn 2' })
    expect(within(turn2).getByText('Turn check: adds evidence · 84%')).toBeInTheDocument()
    expect(within(turn2).getByText('Up 30 pts')).toBeInTheDocument()
    expect(within(turn2).getByText('Down 6 pts')).toBeInTheDocument()
    await waitFor(() => expect(turn2).toHaveFocus())
  })

  it('shows a clarify card for a vague message and applies it on request', async () => {
    const user = renderConversation()
    await startDecision(user)
    await say(user, said(1))
    await screen.findByRole('article', { name: 'Turn 2' })

    await say(user, said(2))

    expect(await screen.findByText('Not applied')).toBeInTheDocument()
    expect(screen.getByText('State stays v2')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'It is relevant: apply it anyway' }))
    const turn3 = await screen.findByRole('article', { name: 'Turn 3' })
    expect(
      within(turn3).getByText('Turn check: adds evidence · you applied it'),
    ).toBeInTheDocument()
  })

  it('answers /transparency with a meta card and keeps the version', async () => {
    const user = renderConversation()
    await startDecision(user)

    await say(user, '/transparency')

    expect(await screen.findByText('Meta turn')).toBeInTheDocument()
    expect(screen.getByText('Decision state unchanged · v1')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Clearance' })).toBeInTheDocument()
  })

  it('answers /assumptions from the state without a model call', async () => {
    const user = renderConversation()
    await startDecision(user)

    await say(user, '/assumptions')

    expect(
      await screen.findByText(/The direction at v1 rests on these assumptions:/),
    ).toBeInTheDocument()
    expect(screen.getByText('Decision state unchanged · v1')).toBeInTheDocument()
  })

  it('asks once about each prediction past its check date', async () => {
    // The fixture's predictions were due on 2 November 2026; the test runs later.
    const id = await storeFixture(repository, 'rent-or-buy', 5)
    settingsStore.getState().update({ current_decision: id })
    const user = renderConversation()

    const p2 = await screen.findByRole('article', { name: 'Prediction from v2' })
    expect(screen.getByRole('article', { name: 'Prediction from v1' })).toBeInTheDocument()
    await user.click(within(p2).getByRole('button', { name: 'Held' }))
    const p1 = screen.getByRole('article', { name: 'Prediction from v1' })
    await user.click(within(p1).getByRole('button', { name: 'Too early' }))

    await waitFor(() =>
      expect(
        screen
          .getAllByRole('article', { name: /^Prediction from/ })
          .map((a) => a.getAttribute('aria-label')),
      ).toEqual(['Prediction from v3']),
    )
    const { log, state } = (await repository.loadDecision(id))!
    expect(log.slice(-2).map((e) => e.kind === 'grade' && [e.prediction_id, e.status])).toEqual([
      ['p2', 'held'],
      ['p1', 'open'],
    ])
    expect(state.calibration).toMatchObject({ resolved: 1, held: 1 })
  })

  it('replies without saving anything when the first message is vague', async () => {
    const user = renderConversation()

    await say(user, 'hmm')

    expect(await screen.findByText(/Tell me what you're deciding between/)).toBeInTheDocument()
    expect(await repository.listDecisions()).toEqual([])
  })

  it('logs a frame edit when the first frame is changed, and blocks weights off 100', async () => {
    const user = renderConversation()
    await say(user, said(0))
    const dialog = await screen.findByRole('dialog', { name: 'Review the frame' })
    const start = within(dialog).getByRole('button', { name: 'Start with this frame' })

    const name = within(dialog).getByRole('textbox', { name: 'Option 1 name' })
    await user.clear(name)
    await user.type(name, 'Keep renting')
    const slider = within(dialog).getAllByRole('slider')[0]!
    slider.focus()
    await user.keyboard('{ArrowLeft}')
    expect(within(dialog).getByText('99 of 100')).toBeInTheDocument()
    expect(start).toBeDisabled()
    await user.keyboard('{ArrowRight}')
    await user.click(start)

    await waitFor(() => expect(settingsStore.getState().current_decision).not.toBeNull())
    const id = settingsStore.getState().current_decision!
    await waitFor(async () =>
      expect((await repository.loadDecision(id))?.log.map((e) => e.kind)).toEqual([
        'decision',
        'frame_edit',
      ]),
    )
    expect((await repository.loadDecision(id))?.state.frame.options[0]?.label).toBe('Keep renting')
  })

  it('picks a starter in the empty state, and clears it again', async () => {
    const user = renderConversation()
    const chips = await screen.findByRole('radiogroup', { name: 'Start from a common decision' })
    const jobOffer = within(chips).getByRole('radio', { name: 'Job offer' })

    await user.click(jobOffer)

    expect(jobOffer).toHaveAttribute('aria-checked', 'true')
    expect(screen.getByText(/Starting from:/)).toHaveTextContent('Starting from: Job offer')
    await user.click(screen.getByRole('button', { name: 'Clear the starter: Job offer' }))
    expect(jobOffer).toHaveAttribute('aria-checked', 'false')
    expect(screen.queryByText(/Starting from:/)).not.toBeInTheDocument()
  })

  it('picks a starter with the keyboard', async () => {
    const user = renderConversation()
    const chips = await screen.findByRole('radiogroup', { name: 'Start from a common decision' })

    within(chips).getByRole('radio', { name: 'Rent or buy' }).focus()
    await user.keyboard('{ArrowRight}{ArrowRight}{Enter}')

    expect(within(chips).getByRole('radio', { name: 'Major purchase' })).toHaveAttribute(
      'aria-checked',
      'true',
    )
    expect(screen.getByText(/Starting from:/)).toHaveTextContent('Starting from: Major purchase')
  })

  it('sends the picked starter with the first message, then clears it', async () => {
    const gateway = createMockGateway(main)
    const starters: unknown[] = []
    const user = renderConversation({
      ...gateway,
      frameTurn: (text, opts) => {
        starters.push(opts?.starter)
        return gateway.frameTurn(text, opts)
      },
    })
    await user.click(await screen.findByRole('radio', { name: 'Rent or buy' }))

    await say(user, said(0))

    await screen.findByRole('dialog', { name: 'Review the frame' })
    expect(starters).toEqual(['rent_or_buy'])
    expect(screen.queryByText(/Starting from:/)).not.toBeInTheDocument()
  })

  it('keeps the starter when the first message is too vague to start', async () => {
    const user = renderConversation()
    await user.click(await screen.findByRole('radio', { name: 'Technology choice' }))

    await say(user, 'hmm')

    expect(await screen.findByText(/Tell me what you're deciding between/)).toBeInTheDocument()
    expect(screen.getByText(/Starting from:/)).toHaveTextContent('Starting from: Technology choice')
  })

  it('fills the composer from a suggestion chip', async () => {
    const user = renderConversation()
    await startDecision(user)

    await user.click(screen.getByRole('button', { name: '/transparency' }))

    expect(screen.getByRole('textbox')).toHaveValue('/transparency')
  })
})
