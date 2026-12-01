import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { useConversation } from '@/app/conversation'
import { useView } from '@/app/view-store'
import { Button } from '@/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  BOUND_LABEL,
  RUNG_LABEL,
  formatValue,
  optionLabel,
  toContractJson,
  toMarkdown,
  words,
} from '@/core/format'
import { verifyChain } from '@/core/replay'
import type { LadderLevel, LogEntry, PredictionStatus, State } from '@/core/schema'
import type { VersionView } from '@/core/view'
import { Tag } from '@/features/conversation/parts'
import { APP_VERSION } from '@/app/version'
import { cn } from '@/lib/utils'
import { repository, settingsStore } from '@/store'
import { ImportError, type PreparedImport } from '@/store/transfer'
import { copyJson, copyMarkdown, copyText } from '../copy'
import { Facts, List, PanelTable, SecBox } from '../ui'

// Clearance, stress tests, flourishing, predictions, decision state, trajectory and export.

const LADDER: LadderLevel[] = ['observe', 'recommend', 'simulate', 'prepare', 'request_warrant']

function calibrationText(state: State): string {
  const c = state.calibration
  if (c.resolved === 0) return 'No predictions graded yet.'
  return `${c.held} of ${c.resolved} graded predictions held · graded by you`
}

export function Clearance({ view }: { view: VersionView }) {
  const { state, record } = view
  const ceiling = LADDER.indexOf(state.ceiling)
  const passing = state.invariants.filter((i) => i.ok).length

  return (
    <>
      <ol aria-label="Action ladder" className="grid grid-cols-5 gap-1 max-sm:grid-cols-2">
        {LADDER.map((level, i) => {
          const note =
            level === 'request_warrant'
              ? 'you decide'
              : i < ceiling
                ? 'allowed'
                : i === ceiling
                  ? 'ceiling'
                  : 'locked'
          return (
            <li
              key={level}
              className={cn(
                'flex min-h-14 flex-col justify-center gap-0.5 rounded-sm border px-1.5 py-2.5 text-center text-xs leading-tight',
                i < ceiling && 'border-primary/40 bg-primary/10',
                i === ceiling && 'border-primary bg-primary/20 font-semibold',
                (i > ceiling || level === 'request_warrant') &&
                  'border-dashed text-muted-foreground',
              )}
            >
              <span>{RUNG_LABEL[level]}</span>
              <span className="text-[11px]">{note}</span>
            </li>
          )
        })}
      </ol>
      <PanelTable label="Actions by rung">
        <thead>
          <tr>
            <th scope="col">Rung</th>
            <th scope="col">Action</th>
            <th scope="col">Status</th>
          </tr>
        </thead>
        <tbody>
          {state.action_bounds.map((bound) => (
            <tr key={bound.level}>
              <td className="whitespace-nowrap">{RUNG_LABEL[bound.level]}</td>
              <td>{bound.action}</td>
              <td className="whitespace-nowrap">{BOUND_LABEL[bound.status]}</td>
            </tr>
          ))}
        </tbody>
      </PanelTable>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-(--gap)">
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
            Basis (computed)
          </p>
          <Facts
            rows={[
              [
                'Evidence',
                `${Math.round(state.evidence.strength * 100)}% · ${state.evidence.known} of ${state.evidence.required} inputs`,
              ],
              [
                'Risk',
                `${state.scores.risk}% · ${words(state.risk.irreversibility_window)} to reverse`,
              ],
              ['Calibration', calibrationText(state)],
              [
                'Executable',
                record.reality.executable_under_constraints
                  ? 'Yes, under current constraints'
                  : 'Not under current constraints',
              ],
              ['Invariants', `${passing} of ${state.invariants.length} pass`],
            ]}
          />
        </div>
        <div className="flex flex-col gap-2">
          <p className="font-mono text-[11px] tracking-[0.08em] text-muted-foreground uppercase">
            Invariant checks
          </p>
          <ul className="flex flex-col gap-1 text-[13px]">
            {state.invariants.map((check) => (
              <li key={check.id} className="flex gap-2">
                <span className={cn('whitespace-nowrap', check.ok ? 'text-up' : 'text-down')}>
                  {check.ok ? '✓ Pass' : '✗ Fail'}
                </span>
                <span>{check.detail}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <p className="text-[13px] text-muted-foreground">
        The engine computes the ceiling from the state; the model doesn't assert it. There is no
        execute rung: Settle advises; you act.
      </p>
    </>
  )
}

export function Stress({ view }: { view: VersionView }) {
  const { state, record } = view
  const executable = record.reality.executable_under_constraints ? 'Yes' : 'No'
  return (
    <>
      <SecBox
        accent="adv"
        title="Failure mode"
        aside={<Tag>{words(state.risk.irreversibility_window)} to reverse</Tag>}
      >
        <p>{state.risk.failure_mode}</p>
      </SecBox>
      <SecBox accent="adv" title="Adversarial">
        <Facts
          rows={[
            ['Risk', record.adversarial.risk],
            ['Exploit surface', record.adversarial.exploit_surface],
          ]}
        />
      </SecBox>
      <SecBox accent="fal" title="Falsifiability">
        <p className="font-semibold">Assumptions</p>
        <List ordered items={state.assumptions} />
        <p className="font-semibold">Break conditions</p>
        <ul className="flex flex-col gap-1.5">
          {record.falsifiability.break_conditions.map((b, i) => (
            <li key={i} className="flex flex-wrap items-start justify-between gap-2">
              <span>{b.event}</span>
              <Tag>
                {words(b.effect)}
                {b.option_id ? `: ${optionLabel(state, b.option_id)}` : ''}
              </Tag>
            </li>
          ))}
        </ul>
        <p>
          <span className="font-semibold">Would change this: </span>
          {record.falsifiability.what_would_change_this}
        </p>
      </SecBox>
      <SecBox accent="real" title="Reality">
        <Facts
          rows={[
            ['What resists', record.reality.resists],
            ['Resources', record.reality.resources],
            ['Dependencies', record.reality.dependencies],
            ['Executable', executable],
          ]}
        />
      </SecBox>
    </>
  )
}

export function Flourishing({ view }: { view: VersionView }) {
  const f = view.record.flourishing
  return (
    <Facts
      rows={[
        ['Direction', f.direction],
        ['Leverage', f.leverage],
        ['Stability', f.stability],
        ['Agency', f.agency_rebalance],
        ['Trajectory', f.trajectory_shift],
      ]}
    />
  )
}

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' })
const GRADES: { status: PredictionStatus; label: string }[] = [
  { status: 'held', label: 'Held' },
  { status: 'missed', label: 'Did not hold' },
  { status: 'open', label: 'Too early' },
]

export function Predictions({ view, isLatest }: { view: VersionView; isLatest: boolean }) {
  const grade = useConversation((s) => s.grade)
  const { state } = view
  return (
    <>
      <p className="text-[13px] text-muted-foreground">
        Each decision turn registers one prediction with a check date. You grade it; the model never
        grades its own predictions.
      </p>
      {state.predictions.map((p) => (
        <div key={p.id} className="flex flex-col gap-2 rounded-lg border bg-card p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
            <span>
              v{p.made_in} · check by {DATE.format(Date.parse(p.check_at))}
            </span>
            <Tag>{p.status === 'missed' ? 'did not hold' : p.status}</Tag>
          </div>
          <p>{p.text}</p>
          <div
            role="group"
            aria-label={`Grade the prediction from v${p.made_in}`}
            className="flex flex-wrap gap-2"
          >
            {GRADES.map(({ status, label }) => (
              <Button
                key={status}
                variant="outline"
                size="sm"
                className="min-h-11"
                aria-pressed={p.status === status}
                disabled={!isLatest}
                onClick={() => void grade(p.id, status)}
              >
                {label}
              </Button>
            ))}
          </div>
        </div>
      ))}
      <p>{calibrationText(state)}</p>
    </>
  )
}

/** The state the model sees next turn (docs/06): without invariants, matrix basis and frame. */
function modelState(state: State) {
  const copy: Partial<State> = structuredClone(state)
  delete copy.invariants
  delete copy.frame
  return { ...copy, matrix: state.matrix.map((row) => ({ ...row, basis: undefined })) }
}

export function DecisionState({
  view,
  log,
  decisionId,
}: {
  view: VersionView
  log: readonly LogEntry[]
  decisionId: string
}) {
  const { state } = view
  const [broken, setBroken] = useState<number | null | undefined>(undefined)
  useEffect(() => {
    let live = true
    void verifyChain(log).then((seq) => live && setBroken(seq))
    return () => {
      live = false
    }
  }, [log])
  const json = JSON.stringify(modelState(state), null, 2)

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Tag>
          {broken === undefined
            ? 'Checking the chain…'
            : broken === null
              ? `Chain intact · ${log.length} entries`
              : `Chain broken at entry ${broken}`}
        </Tag>
        <Tag>Head #{state.log_head.slice(0, 12)}</Tag>
      </div>
      <PanelTable label="Inputs">
        <thead>
          <tr>
            <th scope="col">Input</th>
            <th scope="col">Value</th>
            <th scope="col">Known since</th>
            <th scope="col">Source</th>
          </tr>
        </thead>
        <tbody>
          {state.frame.inputs.map((input) => {
            const known = state.inputs[input.id]
            return (
              <tr key={input.id}>
                <th scope="row">{input.label}</th>
                <td className="font-mono">{formatValue(known?.value ?? null, input.unit)}</td>
                <td>{known ? `v${known.since_v}` : '–'}</td>
                <td>{known ? words(known.source) : '–'}</td>
              </tr>
            )
          })}
        </tbody>
      </PanelTable>
      <div className="flex flex-col gap-1.5">
        <p className="font-semibold">Belief history</p>
        <ol className="flex flex-col gap-1.5">
          {[...state.belief.history, { v: state.belief.since_v, text: state.belief.text }].map(
            (b) => (
              <li key={`${b.v}-${b.text}`}>
                <span className="mr-2 font-mono text-xs text-muted-foreground">v{b.v}</span>
                {b.text}
              </li>
            ),
          )}
        </ol>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold">State sent to the model next turn</p>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={() => void copyText(json, 'State copied')}>
            Copy state
          </Button>
          <ExportFileButton decisionId={decisionId} />
          <ImportButton />
        </div>
      </div>
      <pre
        tabIndex={0}
        aria-label="Current decision state"
        className="max-h-80 overflow-auto rounded-lg border bg-background p-3.5 font-mono text-xs leading-relaxed break-words whitespace-pre-wrap"
      >
        {json}
      </pre>
    </>
  )
}

function ExportFileButton({ decisionId }: { decisionId: string }) {
  const download = async () => {
    const file = await repository.exportDecision(decisionId, { appVersion: APP_VERSION })
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(file, null, 2)], { type: 'application/json' }),
    )
    const link = document.createElement('a')
    link.href = url
    link.download = `${file.decision.title.replace(/[^\w-]+/g, '-').toLowerCase() || 'decision'}.settle.json`
    link.click()
    URL.revokeObjectURL(url)
  }
  return (
    <Button variant="outline" size="sm" onClick={() => void download()}>
      Export decision file
    </Button>
  )
}

function ImportButton() {
  const input = useRef<HTMLInputElement>(null)
  const [clash, setClash] = useState<PreparedImport | null>(null)

  const commit = async (prepared: PreparedImport, replace: boolean) => {
    await repository.commitImport(prepared, { replace })
    settingsStore.getState().update({ current_decision: prepared.file.decision.id })
    toast(
      prepared.engineChanged
        ? `Imported “${prepared.file.decision.title}”. Its numbers were recomputed by this version of Settle.`
        : `Imported “${prepared.file.decision.title}”`,
    )
  }

  const onFile = async (file: File) => {
    try {
      const prepared = await repository.prepareImport(file)
      if (prepared.clash) setClash(prepared)
      else await commit(prepared, false)
    } catch (error) {
      toast(error instanceof ImportError ? error.message : 'That file could not be imported.')
    }
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => input.current?.click()}>
        Import
      </Button>
      <input
        ref={input}
        type="file"
        accept=".json,application/json"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        onChange={(event) => {
          const file = event.target.files?.[0]
          event.target.value = ''
          if (file) void onFile(file)
        }}
      />
      {clash && (
        <div
          role="alertdialog"
          aria-label="Replace this decision?"
          className="flex w-full flex-wrap items-center gap-2 rounded-md border p-3 text-[13px]"
        >
          <span className="flex-1">
            “{clash.file.decision.title}” is already on this device. Replace it with the file?
          </span>
          <Button
            size="sm"
            variant="destructive"
            onClick={() => void commit(clash, true).then(() => setClash(null))}
          >
            Replace
          </Button>
          <Button size="sm" variant="outline" onClick={() => setClash(null)}>
            Cancel
          </Button>
        </div>
      )}
    </>
  )
}

export function Trajectory({ views, view }: { views: VersionView[]; view: VersionView }) {
  const selectVersion = useView((s) => s.selectVersion)
  const latest = views.at(-1)!
  const superseded = new Set(latest.state.superseded)
  const options = latest.state.frame.options

  return (
    <PanelTable label="Trajectory">
      <thead>
        <tr>
          <th scope="col">State</th>
          <th scope="col">Cause</th>
          <th scope="col">Verdict</th>
          <th scope="col">Conf.</th>
          <th scope="col">Risk</th>
          {options.map((o) => (
            <th key={o.id} scope="col">
              {o.label}
            </th>
          ))}
          <th scope="col">Ceiling</th>
        </tr>
      </thead>
      <tbody>
        {views.map(({ v, state }) => (
          <tr
            key={v}
            aria-current={v === view.v ? 'true' : undefined}
            className={cn(
              v === view.v && 'bg-primary/10',
              superseded.has(v) && 'text-muted-foreground line-through',
            )}
          >
            <th scope="row">
              <Button
                variant="link"
                className="h-auto p-0 font-mono"
                onClick={() => selectVersion(v === latest.v ? null : v)}
              >
                v{v}
              </Button>
            </th>
            <td>{words(state.cause)}</td>
            <td className="min-w-48">{state.verdict}</td>
            <td className="font-mono">{state.scores.confidence}%</td>
            <td className="font-mono">{state.scores.risk}%</td>
            {options.map((o) => (
              <td key={o.id} className="font-mono">
                {state.totals[o.id] ?? '–'}
              </td>
            ))}
            <td>{RUNG_LABEL[state.ceiling]}</td>
          </tr>
        ))}
      </tbody>
    </PanelTable>
  )
}

export function Export({ view }: { view: VersionView }) {
  return (
    <>
      <p className="text-[13px] text-muted-foreground">
        Copy in the header keeps headings and tables when pasted into Docs, Notion or email.
        Markdown and JSON copy the raw text below.
      </p>
      <Tabs defaultValue="markdown">
        <TabsList>
          <TabsTrigger value="markdown">Markdown</TabsTrigger>
          <TabsTrigger value="json">JSON</TabsTrigger>
        </TabsList>
        <TabsContent value="markdown" className="flex flex-col gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="self-end"
            onClick={() => void copyMarkdown(view)}
          >
            Copy Markdown
          </Button>
          <pre
            tabIndex={0}
            aria-label="Markdown export"
            className="max-h-80 overflow-auto rounded-lg border bg-background p-3.5 font-mono text-xs whitespace-pre-wrap"
          >
            {toMarkdown(view)}
          </pre>
        </TabsContent>
        <TabsContent value="json" className="flex flex-col gap-2">
          <Button
            variant="ghost"
            size="sm"
            className="self-end"
            onClick={() => void copyJson(view)}
          >
            Copy JSON
          </Button>
          <pre
            tabIndex={0}
            aria-label="JSON export"
            className="max-h-80 overflow-auto rounded-lg border bg-background p-3.5 font-mono text-xs whitespace-pre-wrap"
          >
            {toContractJson(view)}
          </pre>
        </TabsContent>
      </Tabs>
    </>
  )
}
