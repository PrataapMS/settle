import type { VersionView } from '@/core/view'
import {
  BOUND_LABEL,
  causeLine,
  formatComputed,
  GATE_LABEL,
  headline,
  optionLabel,
  RUNG_LABEL,
  unitOf,
  words,
} from './labels'

// One document model for a version, rendered to Markdown and to HTML, so both copy formats always
// carry the same content.

/** Inline text: plain strings, or bold runs. */
export type Inline = string | { bold: string }

export type Block =
  | { kind: 'heading'; level: 2 | 3; text: string }
  | { kind: 'para'; parts: Inline[] }
  | { kind: 'table'; head: string[]; align: ('left' | 'right')[]; rows: Inline[][] }
  | { kind: 'list'; ordered: boolean; items: Inline[][] }
  | { kind: 'checklist'; items: { done: boolean; text: string }[] }

const labelled = (label: string, text: string): Block => ({
  kind: 'para',
  parts: [{ bold: `${label}:` }, ` ${text}`],
})

export function versionBlocks(view: VersionView): Block[] {
  const { state, record, entry, checked } = view
  const options = state.frame.options
  const blocks: Block[] = [
    { kind: 'heading', level: 2, text: `v${view.v}: ${state.verdict}` },
    { kind: 'para', parts: [headline(view)] },
  ]
  const cause = causeLine(entry, state)
  if (cause) blocks.push({ kind: 'para', parts: [cause] })
  blocks.push(labelled('Direction', state.direction), labelled('Load-bearing claim', record.claim))

  blocks.push(
    { kind: 'heading', level: 3, text: 'Decision matrix' },
    {
      kind: 'table',
      head: ['Criterion', 'Weight', ...options.map((o) => o.label), 'Basis'],
      align: ['left', 'right', ...options.map(() => 'right' as const), 'left'],
      rows: [
        ...state.matrix.map((row) => [
          row.label,
          `${row.weight}%`,
          ...options.map((o) => {
            const cell = row.scores[o.id]
            return cell ? `${cell.score}/5${cell.assumed ? ' (est.)' : ''}` : ''
          }),
          row.basis,
        ]),
        [
          { bold: 'Weighted score' },
          '100%',
          ...options.map((o) => ({ bold: String(state.totals[o.id] ?? '') })),
          '',
        ],
      ],
    },
    { kind: 'para', parts: [record.sensitivity] },
  )

  blocks.push(
    { kind: 'heading', level: 3, text: 'Gates' },
    {
      kind: 'table',
      head: ['Gate', 'Threshold', 'Status', 'Value'],
      align: ['left', 'left', 'left', 'left'],
      rows: state.gates.map((g) => [
        `${g.label}${g.protective ? '' : ' (advisory)'}${g.is_new ? ' (new)' : ''}`,
        g.threshold_text,
        GATE_LABEL[g.status],
        formatComputed(g.value, unitOf(state, g.subject)),
      ]),
    },
  )

  blocks.push(
    { kind: 'heading', level: 3, text: 'Needs answers' },
    { kind: 'list', ordered: true, items: record.needs_answers.map((q) => [q]) },
    { kind: 'heading', level: 3, text: 'Next 72 hours' },
    {
      kind: 'checklist',
      items: record.next_72h.map((text, i) => ({ done: checked.includes(i), text })),
    },
    { kind: 'heading', level: 3, text: 'Clearance' },
    { kind: 'para', parts: ['Ceiling: ', { bold: RUNG_LABEL[state.ceiling] }] },
    {
      kind: 'list',
      ordered: false,
      items: state.action_bounds.map((b) => [
        { bold: `${RUNG_LABEL[b.level]} (${BOUND_LABEL[b.status]}):` },
        ` ${b.action}`,
      ]),
    },
    { kind: 'heading', level: 3, text: 'Assumptions' },
    { kind: 'list', ordered: false, items: state.assumptions.map((a) => [a]) },
    { kind: 'heading', level: 3, text: 'Stress tests' },
    {
      kind: 'list',
      ordered: false,
      items: [
        [
          { bold: `Failure mode (${words(state.risk.irreversibility_window)}):` },
          ` ${state.risk.failure_mode}`,
        ],
        [{ bold: 'Adversarial risk:' }, ` ${record.adversarial.risk}`],
        [{ bold: 'Exploit surface:' }, ` ${record.adversarial.exploit_surface}`],
        ...record.falsifiability.break_conditions.map((b): Inline[] => {
          const option = b.option_id ? `, ${optionLabel(state, b.option_id)}` : ''
          return [{ bold: `Break condition (${words(b.effect)}${option}):` }, ` ${b.event}`]
        }),
        [{ bold: 'What would change this:' }, ` ${record.falsifiability.what_would_change_this}`],
        [{ bold: 'Reality:' }, ` ${record.reality.resists}`],
      ],
    },
    labelled('Prediction to check', record.prediction.text),
    labelled(
      `Would sharpen this (${record.forward_disclosure.gap_category})`,
      record.forward_disclosure.note,
    ),
  )
  return blocks
}
