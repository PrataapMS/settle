import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import type { LogEntry } from '@/core/schema'
import { selectVersionView } from '@/core/view'
import { Gates } from './analysis'

const logs = import.meta.glob<LogEntry[]>('/fixtures/*/expected/log.json', {
  eager: true,
  import: 'default',
})
const mainLog = logs['/fixtures/rent-or-buy/expected/log.json']!

describe('Gates', () => {
  it('shows a percent gate value with one decimal at most', () => {
    const view = structuredClone(selectVersionView(mainLog, 3, [0]))
    const gate = view.state.gates.find((g) => g.id === 'g_afford')!
    const metric = view.state.frame.metrics.find((m) => m.id === gate.subject)!
    metric.unit = '%'
    gate.value = 21.213541666

    render(
      <TooltipProvider>
        <Gates view={view} />
      </TooltipProvider>,
    )

    const row = screen.getByRole('row', { name: new RegExp(gate.label) })
    expect(within(row).getByText('21.2%')).toBeInTheDocument()
  })
})
