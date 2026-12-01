import type { MetaCommand } from '@/api/rule-router'
import { BOUND_LABEL, RUNG_LABEL, words } from '@/core/format'
import type { State } from '@/core/schema'

// Templated answers to /commands (docs/02, step B1): built from the state, no model call.

const pct = (x: number) => Math.round(x * 100)
const signed = (n: number) => (n > 0 ? `up ${n}` : n < 0 ? `down ${-n}` : 'unchanged')

export function metaAnswer(command: MetaCommand, state: State, previous: State | null): string {
  switch (command) {
    case 'transparency':
      return [
        `This message is about the analysis, not the decision, so the decision state stays exactly as it was at v${state.v}. It is logged as a meta turn and changes no belief, score or prediction.`,
        'You can inspect five layers: the assumptions behind the direction, how evidence strength and the action ceiling were computed, the break conditions, what changed from the previous version, and the disclosure limit: the panel shows the validated record, not the model’s private reasoning. Pick one below.',
      ].join('\n\n')
    case 'assumptions':
      return state.assumptions.length === 0
        ? `v${state.v} rests on no stated assumptions.`
        : [
            `The direction at v${state.v} rests on these assumptions:`,
            state.assumptions.map((a, i) => `${i + 1}. ${a}`).join('\n'),
          ].join('\n\n')
    case 'clearance': {
      const lines = state.action_bounds.map(
        (b) => `${RUNG_LABEL[b.level]} (${BOUND_LABEL[b.status]}): ${b.action}`,
      )
      return [
        `The ceiling at v${state.v} is ${RUNG_LABEL[state.ceiling]}. The engine sets it from evidence ${pct(state.evidence.strength)}%, risk ${state.scores.risk}% and the protective gates; the model can’t raise it.`,
        lines.join('\n'),
      ].join('\n\n')
    }
    case 'changes': {
      if (!previous)
        return `v${state.v} is the first version, the baseline later versions are compared against.`
      const totals = state.frame.options
        .map(
          (o) => `${o.label} ${signed((state.totals[o.id] ?? 0) - (previous.totals[o.id] ?? 0))}`,
        )
        .join(', ')
      return [
        `From v${previous.v} to v${state.v}: confidence ${signed(state.scores.confidence - previous.scores.confidence)} points, risk ${signed(state.scores.risk - previous.scores.risk)} points, evidence ${signed(pct(state.evidence.strength) - pct(previous.evidence.strength))} points; totals ${totals}.`,
        previous.ceiling === state.ceiling
          ? `The ceiling stays at ${RUNG_LABEL[state.ceiling]}.`
          : `The ceiling moves from ${RUNG_LABEL[previous.ceiling]} to ${RUNG_LABEL[state.ceiling]}.`,
      ].join(' ')
    }
    case 'state': {
      const passed = state.gates.filter((g) => g.status === 'pass').length
      return [
        `v${state.v}: ${state.verdict}`,
        `Confidence ${state.scores.confidence}%, risk ${state.scores.risk}% (${words(state.risk.irreversibility_window)}), evidence ${pct(state.evidence.strength)}% (${state.evidence.known} of ${state.evidence.required} inputs), gates ${passed} of ${state.gates.length} passing, ceiling ${RUNG_LABEL[state.ceiling]}. Log head #${state.log_head.slice(0, 12)}.`,
      ].join('\n\n')
    }
  }
}
