import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createMockGateway } from '@/api/mock'
import { ConversationContext, createConversationStore } from '@/app/conversation'
import { useView } from '@/app/view-store'
import { TooltipProvider } from '@/components/ui/tooltip'
import { repository, settingsStore } from '@/store'
import { conversation, storeFixture, type Fixture } from '@/test/fixtures'
import { FrameDialogs } from '@/features/decisions/FrameDialog'
import { DecisionPanel } from './DecisionPanel'

const main = conversation('rent-or-buy')

beforeEach(async () => {
  await repository.clearAll()
  settingsStore.getState().update({ open_sections: {}, follow_latest: true })
  useView.setState({ selectedV: null, sectionRequest: null })
})

afterEach(() => {
  settingsStore.getState().update({ current_decision: null })
})

async function renderPanel(fixture: Fixture = 'rent-or-buy', count?: number) {
  const id = await storeFixture(repository, fixture, count)
  settingsStore.getState().update({ current_decision: id })
  const store = createConversationStore({
    gateway: createMockGateway(main),
    repo: repository,
    settings: settingsStore,
  })
  render(
    <TooltipProvider>
      <ConversationContext value={store}>
        <DecisionPanel />
        <FrameDialogs />
      </ConversationContext>
    </TooltipProvider>,
  )
  await screen.findByText(/^Decision state v/)
  return { id, user: userEvent.setup() }
}

const scores = () => screen.getByRole('group', { name: 'Scores' })

describe('decision panel', () => {
  it('shows the latest version and switches every part to an older one', async () => {
    const { user } = await renderPanel()
    expect(screen.getByText('Decision state v3')).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'v1' }))

    expect(screen.getByText('Decision state v1')).toBeInTheDocument()
    expect(screen.getByText('You are viewing v1.')).toBeInTheDocument()
    expect(within(scores()).getByText('18%')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Return to latest' }))
    expect(screen.getByText('Decision state v3')).toBeInTheDocument()
  })

  it('shows the fixture numbers, change tags, est. markers and gate badges with words', async () => {
    await renderPanel()

    expect(within(scores()).getByText('74%')).toBeInTheDocument()
    expect(within(scores()).getByText('44%')).toBeInTheDocument()
    expect(within(scores()).getByText('72%')).toBeInTheDocument()
    expect(within(scores()).getByText('3 of 3')).toBeInTheDocument()
    const matrix = screen.getByRole('region', { name: 'Decision matrix' })
    expect(within(matrix).getAllByText('+2').length).toBeGreaterThan(0)
    const gates = screen.getByRole('region', { name: 'Gates' })
    expect(within(gates).getAllByText('Pass')).toHaveLength(3)
    expect(within(gates).getByText('Fail')).toBeInTheDocument()
    expect(within(gates).getByText('Advisory')).toBeInTheDocument()
  })

  it('marks assumed scores with est.', async () => {
    await renderPanel('rent-or-buy', 1)

    const matrix = screen.getByRole('region', { name: 'Decision matrix' })
    expect(within(matrix).queryAllByText('est.').length).toBeGreaterThan(0)
  })

  it('shows the baseline on v1, and the ceiling and bounds per version', async () => {
    const { user } = await renderPanel()

    await user.click(screen.getByRole('radio', { name: 'v1' }))
    expect(screen.getByText(/First version\. These values are the baseline/)).toBeInTheDocument()

    await user.click(screen.getByRole('radio', { name: 'v2' }))
    let bounds = screen.getByRole('region', { name: 'Actions by rung' })
    expect(screen.getAllByText('Ceiling: Recommend').length).toBeGreaterThan(0)
    expect(within(bounds).getAllByText('allowed').length).toBeGreaterThan(0)
    expect(within(bounds).getAllByText('above the ceiling').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('radio', { name: 'v3' }))
    bounds = screen.getByRole('region', { name: 'Actions by rung' })
    expect(screen.getAllByText('Ceiling: Prepare').length).toBeGreaterThan(0)
    expect(within(bounds).getAllByText('allowed').length).toBeGreaterThan(0)
    expect(within(bounds).getByText('you decide')).toBeInTheDocument()
  })

  it('keeps next-72-hour ticks per version', async () => {
    const { id, user } = await renderPanel()
    const first = screen.getAllByRole('checkbox')[0]!

    await user.click(first)

    await waitFor(async () => expect(await repository.checkedItems(id, 3)).toEqual([0]))
    expect(await repository.checkedItems(id, 2)).toEqual([])
  })

  it('updates calibration everywhere when a prediction is graded', async () => {
    const { user } = await renderPanel('rent-or-buy', 5)
    await user.click(screen.getByRole('button', { name: /Predictions and calibration/ }))
    expect(screen.getAllByText('No predictions graded yet.').length).toBeGreaterThan(0)

    const card = screen.getByRole('group', { name: 'Grade the prediction from v2' })
    await user.click(within(card).getByRole('button', { name: 'Held' }))

    await waitFor(() =>
      expect(screen.getAllByText('1 of 1 graded predictions held · graded by you')).toHaveLength(2),
    )
    expect(within(card).getByRole('button', { name: 'Held' })).toHaveAttribute(
      'aria-pressed',
      'true',
    )
  })

  it('shows the state JSON with its log head', async () => {
    const { id, user } = await renderPanel()
    await user.click(screen.getByRole('button', { name: /^Decision state/ }))

    const json = screen.getByLabelText('Current decision state')
    const head = (await repository.loadDecision(id))!.state.log_head
    expect(json.textContent).toContain(`"log_head": "${head}"`)
    expect(json.textContent).not.toContain('"invariants"')
    expect(await screen.findByText('Chain intact · 6 entries')).toBeInTheDocument()
  })

  it('copies Markdown and JSON from the export tabs', async () => {
    const { user } = await renderPanel()
    await user.click(screen.getByRole('button', { name: /^Export/ }))

    await user.click(screen.getByRole('button', { name: 'Copy Markdown' }))
    expect(await navigator.clipboard.readText()).toMatch(/^## v3: Buying is safe/)

    await user.click(screen.getByRole('tab', { name: 'JSON' }))
    await user.click(screen.getByRole('button', { name: 'Copy JSON' }))
    expect(JSON.parse(await navigator.clipboard.readText())).toMatchObject({
      format: 'settle-contract',
    })
  })

  it('stays on the shown version when following is off', async () => {
    const { id } = await renderPanel('rent-or-buy', 2)
    settingsStore.getState().update({ follow_latest: false })
    expect(screen.getByText('Decision state v2')).toBeInTheDocument()

    await act(() => repository.appendEntry(id, main.events[3]!))

    await screen.findByRole('radio', { name: 'v3' })
    expect(screen.getByText('Decision state v2')).toBeInTheDocument()
  })

  it('opens and scrolls to a section a card asks for', async () => {
    await renderPanel()
    expect(screen.queryByRole('region', { name: 'Inputs' })).not.toBeInTheDocument()

    act(() => useView.getState().openSection('state'))

    expect(await screen.findByRole('region', { name: 'Inputs' })).toBeInTheDocument()
  })

  describe('frame proposals and edits', () => {
    // The edits fixture holds a weight-change proposal after its sixth entry.
    const withProposal = () => renderPanel('rent-or-buy-edits', 6)

    it('accepting a proposal logs frame_accept and creates a version', async () => {
      const { id, user } = await withProposal()
      const before = (await repository.loadDecision(id))!.state.v

      await user.click(screen.getByRole('button', { name: 'Review proposal' }))
      const dialog = await screen.findByRole('dialog', { name: 'Review the proposed frame change' })
      await user.click(within(dialog).getByRole('button', { name: 'Accept' }))

      await waitFor(async () =>
        expect((await repository.loadDecision(id))!.log.at(-1)?.kind).toBe('frame_accept'),
      )
      expect((await repository.loadDecision(id))!.state.v).toBe(before + 1)
    })

    it('dismissing a proposal logs frame_dismiss without a new version', async () => {
      const { id, user } = await withProposal()
      const before = (await repository.loadDecision(id))!.state.v

      await user.click(screen.getByRole('button', { name: 'Review proposal' }))
      await user.click(await screen.findByRole('button', { name: 'Dismiss' }))

      await waitFor(async () =>
        expect((await repository.loadDecision(id))!.log.at(-1)?.kind).toBe('frame_dismiss'),
      )
      const after = (await repository.loadDecision(id))!.state
      expect(after.v).toBe(before)
      expect(after.pending_frame_proposal).toBeNull()
    })

    it('disables Edit frame while a proposal is pending', async () => {
      const { user } = await withProposal()

      await user.click(screen.getByRole('button', { name: 'More actions' }))

      expect(
        await screen.findByRole('menuitem', { name: /Edit frame \(accept or dismiss/ }),
      ).toHaveAttribute('aria-disabled', 'true')
    })

    it('saving an edited frame logs frame_edit and creates a version', async () => {
      const { id, user } = await renderPanel('rent-or-buy', 2)

      await user.click(screen.getByRole('button', { name: 'More actions' }))
      await user.click(await screen.findByRole('menuitem', { name: 'Edit frame' }))
      const dialog = await screen.findByRole('dialog', { name: 'Edit the frame' })
      const name = within(dialog).getByRole('textbox', { name: 'Option 2 name' })
      await user.clear(name)
      await user.type(name, 'Buy a flat')
      await user.click(within(dialog).getByRole('button', { name: 'Save changes' }))

      await waitFor(async () =>
        expect((await repository.loadDecision(id))!.log.at(-1)?.kind).toBe('frame_edit'),
      )
      expect((await repository.loadDecision(id))!.state).toMatchObject({
        v: 3,
        cause: 'frame_edit',
      })
    })
  })
})
