import { useLiveQuery } from 'dexie-react-hooks'
import { useConversation } from '@/app/conversation'
import { Checkbox } from '@/components/ui/checkbox'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { RUNG_LABEL, formatComputed, unitOf, words } from '@/core/format'
import type { State } from '@/core/schema'
import type { VersionView } from '@/core/view'
import { Tag } from '@/features/conversation/parts'
import { cn } from '@/lib/utils'
import { repository } from '@/store'
import { DeltaText, GateBadge, List, Mono, OPTION_DOT, PanelTable, SecBox } from '../ui'

// Direction, score tiles, needs answers, matrix, gates, what changed and next 72 hours.

const pct = (x: number) => Math.round(x * 100)

function evidenceSource(state: State): string {
  const sources = new Set(
    Object.values(state.inputs).flatMap((input) => (input ? [input.source] : [])),
  )
  const label: Record<string, string> = { user: 'self-report', assumed: 'estimates' }
  return [...sources].map((s) => label[s] ?? words(s)).join(' and ') || 'none yet'
}

export function Overview({ view }: { view: VersionView }) {
  const { state, record, previous } = view
  const protective = state.gates.filter((g) => g.protective)
  const passed = protective.filter((g) => g.status === 'pass').length
  const vs = previous ? `vs v${previous.v}` : 'baseline'
  const tiles = [
    {
      label: 'Confidence',
      text: `${state.scores.confidence}%`,
      value: state.scores.confidence,
      sub: words(state.coherence.level) + ' coherence',
      delta: <DeltaText value={state.deltas?.confidence} />,
    },
    {
      label: 'Risk',
      text: `${state.scores.risk}%`,
      value: state.scores.risk,
      sub: `${words(state.risk.irreversibility_window)} to reverse`,
      delta: <DeltaText value={state.deltas?.risk} upIsGood={false} />,
    },
    {
      label: 'Evidence strength',
      text: `${pct(state.evidence.strength)}%`,
      value: pct(state.evidence.strength),
      sub: `${state.evidence.known} of ${state.evidence.required} required inputs`,
      delta: <DeltaText value={state.deltas ? pct(state.deltas.evidence_strength) : null} />,
    },
    {
      label: 'Protective gates',
      text: `${passed} of ${protective.length}`,
      value: protective.length ? (passed / protective.length) * 100 : 0,
      sub: `Ceiling: ${RUNG_LABEL[state.ceiling]}`,
      delta: <DeltaText value={state.deltas?.gates_passed} unit="" />,
    },
  ]

  return (
    <>
      <SecBox accent="dir" title="Direction">
        <p className="text-[17px] leading-snug font-semibold">{state.direction}</p>
        <p>
          <span className="mr-1 font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
            Load-bearing claim
          </span>{' '}
          {record.claim}
        </p>
        <p className="flex flex-wrap gap-2">
          <Tag>Evidence: {evidenceSource(state)}</Tag>
          <Tag>Belief held since v{state.belief.since_v}</Tag>
        </p>
      </SecBox>
      <div
        role="group"
        aria-label="Scores"
        className="grid grid-cols-[repeat(auto-fit,minmax(150px,1fr))] gap-(--gap)"
      >
        {tiles.map((tile) => (
          <div key={tile.label} className="flex flex-col gap-1.5 rounded-lg border bg-card p-3.5">
            <p className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
              {tile.label}
            </p>
            <p className="font-mono text-2xl font-semibold">{tile.text}</p>
            <Progress value={tile.value} aria-label={tile.label} className="h-1.5" />
            <p className="text-xs text-muted-foreground">{tile.sub}</p>
            <p className="flex flex-wrap gap-1">
              {tile.delta}
              <span className="text-xs text-muted-foreground">{vs}</span>
            </p>
          </div>
        ))}
      </div>
    </>
  )
}

export function Needs({ view }: { view: VersionView }) {
  const setDraft = useConversation((s) => s.setDraft)
  const { record } = view
  return (
    <>
      <List
        ordered
        items={record.needs_answers.map((question) => (
          <span>
            {question}{' '}
            <Button
              variant="link"
              className="h-auto p-0"
              aria-label={`Answer: ${question}`}
              onClick={() => {
                setDraft(`On "${question}": `)
                document.getElementById('composer')?.focus()
              }}
            >
              Answer
            </Button>
          </span>
        ))}
      />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-(--gap)">
        <SecBox accent="var" title="Key variables">
          <List items={record.key_variables} />
        </SecBox>
        <SecBox accent="need" title="Blocking unknowns">
          <List items={record.blocking_unknowns} />
        </SecBox>
      </div>
    </>
  )
}

export function Matrix({ view }: { view: VersionView }) {
  const { state, record, previous } = view
  const options = state.frame.options
  const changed = new Set(state.deltas?.criteria_changed ?? [])

  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
        {options.map((option, i) => (
          <span key={option.id} className="flex items-center gap-1.5">
            <span className={cn('size-2 rounded-[2px]', OPTION_DOT[i])} aria-hidden="true" />
            {option.label}
          </span>
        ))}
        <span className="text-muted-foreground">
          Scores out of 5, weighted to 100. Tags show change since the previous version; est. marks
          an assumed score.
        </span>
      </div>
      <PanelTable label="Decision matrix">
        <thead>
          <tr>
            <th scope="col">Criterion</th>
            <th scope="col" className="text-right">
              Weight
            </th>
            {options.map((o) => (
              <th key={o.id} scope="col">
                {o.label}
              </th>
            ))}
            <th scope="col">Basis</th>
          </tr>
        </thead>
        <tbody>
          {state.matrix.map((row) => {
            const before = previous?.matrix.find((r) => r.criterion_id === row.criterion_id)
            return (
              <tr
                key={row.criterion_id}
                className={cn(changed.has(row.criterion_id) && 'bg-sec-dir/8')}
              >
                <th scope="row">{row.label}</th>
                <td className="text-right font-mono">{row.weight}</td>
                {options.map((option, i) => {
                  const cell = row.scores[option.id]
                  if (!cell) return <td key={option.id} />
                  const was = before?.scores[option.id]?.score
                  const change = was === undefined ? 0 : cell.score - was
                  return (
                    <td key={option.id}>
                      <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
                        <span className="inline-flex gap-[3px]" aria-hidden="true">
                          {[1, 2, 3, 4, 5].map((n) => (
                            <span
                              key={n}
                              className={cn(
                                'size-2 rounded-[2px]',
                                n <= cell.score ? OPTION_DOT[i] : 'bg-border',
                              )}
                            />
                          ))}
                        </span>
                        <Mono>{cell.score}/5</Mono>
                        {change !== 0 && (
                          <span className="rounded-full border px-1.5 font-mono text-[11px]">
                            {change > 0 ? `+${change}` : change}
                          </span>
                        )}
                        {cell.assumed && (
                          <span className="text-[11px] text-muted-foreground italic">est.</span>
                        )}
                      </span>
                    </td>
                  )
                })}
                <td className="min-w-40 text-muted-foreground">{row.basis}</td>
              </tr>
            )
          })}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Weighted score</th>
            <td className="text-right font-mono">100</td>
            {options.map((o) => (
              <td key={o.id} className="font-mono">
                {state.totals[o.id]} <DeltaText value={state.deltas?.totals[o.id]} unit="" />
              </td>
            ))}
            <td />
          </tr>
        </tfoot>
      </PanelTable>
      <SecBox accent="real" title="Sensitivity">
        <p>{record.sensitivity}</p>
      </SecBox>
    </>
  )
}

export function Gates({ view }: { view: VersionView }) {
  const { state } = view
  if (state.gates.length === 0)
    return <p className="text-muted-foreground">No gates in this frame.</p>
  return (
    <>
      <PanelTable label="Gates">
        <thead>
          <tr>
            <th scope="col">Gate</th>
            <th scope="col">Threshold</th>
            <th scope="col">Status</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          {state.gates.map((gate) => (
            <tr key={gate.id}>
              <th scope="row">
                <span className="flex flex-wrap items-center gap-1.5">
                  {gate.label}
                  {gate.is_new && <Tag>New</Tag>}
                  {!gate.protective && <Tag>Advisory</Tag>}
                </span>
              </th>
              <td>{gate.threshold_text}</td>
              <td>
                <GateBadge status={gate.status} />
              </td>
              <td className="font-mono">
                {formatComputed(gate.value, unitOf(state, gate.subject))}
              </td>
            </tr>
          ))}
        </tbody>
      </PanelTable>
      <p className="text-[13px] text-muted-foreground">
        Protective gates decide the action ceiling. Advisory gates inform the matrix but cannot
        block or unlock an action.
      </p>
    </>
  )
}

export function Changes({ view }: { view: VersionView }) {
  const { state, previous: before } = view
  if (!before) {
    return (
      <>
        <p>First version. These values are the baseline later versions are compared against.</p>
        <ObservedInferred view={view} />
      </>
    )
  }
  const rows: [string, string, string, number | null, boolean][] = [
    [
      'Confidence',
      `${before.scores.confidence}%`,
      `${state.scores.confidence}%`,
      state.scores.confidence - before.scores.confidence,
      true,
    ],
    [
      'Risk',
      `${before.scores.risk}%`,
      `${state.scores.risk}%`,
      state.scores.risk - before.scores.risk,
      false,
    ],
    [
      'Evidence strength',
      `${pct(before.evidence.strength)}%`,
      `${pct(state.evidence.strength)}%`,
      pct(state.evidence.strength) - pct(before.evidence.strength),
      true,
    ],
    ...state.frame.options.map((o): [string, string, string, number | null, boolean] => [
      `${o.label} total`,
      String(before.totals[o.id] ?? '–'),
      String(state.totals[o.id] ?? '–'),
      (state.totals[o.id] ?? 0) - (before.totals[o.id] ?? 0),
      true,
    ]),
    ['Ceiling', RUNG_LABEL[before.ceiling], RUNG_LABEL[state.ceiling], null, true],
  ]
  const beliefChanged = before.belief.text !== state.belief.text
  const review = state.predictions.find((p) => p.made_in === before.v)

  return (
    <>
      {beliefChanged && (
        <SecBox accent="var" title="Belief updated">
          <p className="text-muted-foreground line-through">{before.belief.text}</p>
          <p className="text-xs text-muted-foreground">
            Held in v{before.v}, replaced in v{state.v} by:
          </p>
          <p>{state.belief.text}</p>
        </SecBox>
      )}
      <PanelTable label="What changed">
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">v{before.v}</th>
            <th scope="col">v{state.v}</th>
            <th scope="col">Change</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([measure, was, now, delta, upIsGood]) => (
            <tr key={measure}>
              <th scope="row">{measure}</th>
              <td className="font-mono">{was}</td>
              <td className="font-mono">{now}</td>
              <td>
                {delta === null ? (
                  <span className="text-xs text-muted-foreground">
                    {was === now ? 'No change' : 'Changed'}
                  </span>
                ) : (
                  <DeltaText
                    value={delta}
                    upIsGood={upIsGood}
                    unit={measure.endsWith('total') ? '' : 'pts'}
                  />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </PanelTable>
      {review && (
        <SecBox accent="act" title={`Prediction from v${before.v} · ${words(review.status)}`}>
          <p>{review.text}</p>
        </SecBox>
      )}
      <ObservedInferred view={view} />
    </>
  )
}

function ObservedInferred({ view }: { view: VersionView }) {
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-(--gap)">
      <SecBox accent="flo" title="Observed">
        <p>{view.record.evidence.observed}</p>
      </SecBox>
      <SecBox accent="var" title="Inferred">
        <p>{view.record.evidence.inferred}</p>
      </SecBox>
    </div>
  )
}

export function NextHours({ view, decisionId }: { view: VersionView; decisionId: string }) {
  const { record } = view
  const ticked =
    useLiveQuery(() => repository.checkedItems(decisionId, view.v), [decisionId, view.v]) ?? []

  return (
    <>
      <ul className="flex flex-col">
        {record.next_72h.map((item, i) => {
          const done = ticked.includes(i)
          const id = `next-${view.v}-${i}`
          return (
            <li key={i} className="flex items-start gap-2.5 border-b py-2">
              <Checkbox
                id={id}
                checked={done}
                onCheckedChange={() => void repository.toggleCheck(decisionId, view.v, i)}
                className="mt-0.5 size-5"
              />
              <label
                htmlFor={id}
                className={cn('cursor-pointer', done && 'text-muted-foreground line-through')}
              >
                {item}
              </label>
            </li>
          )
        })}
      </ul>
      <SecBox
        accent="act"
        title="Would sharpen this analysis"
        aside={<Tag>Gap: {record.forward_disclosure.gap_category}</Tag>}
      >
        <p>{record.forward_disclosure.note}</p>
      </SecBox>
    </>
  )
}
