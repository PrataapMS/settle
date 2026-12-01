import { ExprError, identifiers, parseExpr } from './expr'
import type { FrameDraft, FrameEditChanges, FrameProposal } from './schema'

// Frame operations (docs/03): validation, splitting and applying proposals, and user edits.
// Messages match tools/reference_engine.py so invariant details read the same.

const OPS = new Set(['<=', '>=', '<', '>', '=='])

/** Every rule a frame breaks (docs/03, Validation); empty when the frame is valid. */
export function validateFrame(frame: FrameDraft): string[] {
  const errors: string[] = []
  const unique = (ids: string[]) => new Set(ids).size === ids.length

  const options = frame.options.map((o) => o.id)
  if (options.length < 2 || options.length > 5)
    errors.push(`${options.length} options; need 2 to 5`)
  if (!unique(options)) errors.push('duplicate option id')

  const criteria = frame.criteria
  if (criteria.length < 3 || criteria.length > 7)
    errors.push(`${criteria.length} criteria; need 3 to 7`)
  if (!unique(criteria.map((c) => c.id))) errors.push('duplicate criterion id')
  if (!criteria.every((c) => Number.isInteger(c.weight) && c.weight >= 0))
    errors.push('weights must be non-negative integers')
  const sum = criteria.reduce((total, c) => total + c.weight, 0)
  if (sum !== 100) errors.push(`criteria weights sum to ${sum}, not 100`)

  const inputIds = frame.inputs.map((i) => i.id)
  if (!unique([...inputIds, ...frame.metrics.map((m) => m.id)]))
    errors.push('duplicate input or metric id')
  const nonNumeric = new Set(frame.inputs.filter((i) => i.type !== 'number').map((i) => i.id))
  const numeric = new Set(frame.inputs.filter((i) => i.type === 'number').map((i) => i.id))
  for (const m of frame.metrics) {
    try {
      const used = identifiers(parseExpr(m.expr))
      const bad = used.filter((id) => nonNumeric.has(id)).sort()
      if (bad.length) errors.push(`metric ${m.id} uses non-numeric input ${bad.join(', ')}`)
      const unknown = used.filter((id) => !numeric.has(id) && !nonNumeric.has(id)).sort()
      if (unknown.length) errors.push(`metric ${m.id}: unknown identifier ${unknown.join(', ')}`)
    } catch (e) {
      if (!(e instanceof ExprError)) throw e
      errors.push(`metric ${m.id}: ${e.message}`)
    }
    numeric.add(m.id)
  }

  const inputSet = new Set(inputIds)
  if (!unique(frame.gates.map((g) => g.id))) errors.push('duplicate gate id')
  for (const g of frame.gates) {
    if (!g.id.startsWith('g_')) errors.push(`gate ${g.id}: id must start with g_`)
    if (!numeric.has(g.subject))
      errors.push(`gate ${g.id}: subject ${g.subject} is not a numeric input or metric`)
    if (!OPS.has(g.op)) errors.push(`gate ${g.id}: op ${g.op} not allowed`)
    if (typeof g.threshold !== 'number' || !Number.isFinite(g.threshold))
      errors.push(`gate ${g.id}: threshold must be a number`)
    for (const d of g.depends_on) {
      if (!inputSet.has(d)) errors.push(`gate ${g.id}: depends_on unknown input ${d}`)
    }
  }
  return errors
}

/** The parts of a proposal that change a frame; `reason` is only shown to the user. */
export type ProposalParts = Omit<FrameProposal, 'reason'>

/**
 * Splits a proposal (docs/04, Frame proposals): inputs, metrics and advisory gates apply at once;
 * weight changes and protective gates are held for the user. An empty part is null.
 */
export function splitProposal(proposal: FrameProposal): {
  auto: ProposalParts | null
  held: FrameProposal | null
} {
  const auto: ProposalParts = {
    add_inputs: proposal.add_inputs,
    add_metrics: proposal.add_metrics,
    add_gates: proposal.add_gates.filter((g) => !g.protective),
    change_weights: [],
  }
  const heldGates = proposal.add_gates.filter((g) => g.protective)
  const held =
    heldGates.length || proposal.change_weights.length
      ? {
          reason: proposal.reason,
          add_inputs: [],
          add_metrics: [],
          add_gates: heldGates,
          change_weights: proposal.change_weights,
        }
      : null
  const hasAuto = auto.add_inputs.length || auto.add_metrics.length || auto.add_gates.length
  return { auto: hasAuto ? auto : null, held }
}

/** A copy of the frame with the proposal applied. The caller assigns a new `frame_version`. */
export function applyProposal<F extends FrameDraft>(frame: F, proposal: ProposalParts): F {
  const next = structuredClone(frame)
  next.inputs.push(...structuredClone(proposal.add_inputs))
  next.metrics.push(...structuredClone(proposal.add_metrics))
  next.gates.push(...structuredClone(proposal.add_gates))
  const weights = new Map(proposal.change_weights.map((c) => [c.criterion_id, c.weight]))
  for (const c of next.criteria) c.weight = weights.get(c.id) ?? c.weight
  return next
}

/**
 * A copy of the frame with a user's edit applied (docs/03, Lifecycle). Throws if the edit names
 * an id the frame doesn't have. The caller validates the result and assigns `frame_version`.
 */
export function applyFrameEdit<F extends FrameDraft>(frame: F, changes: FrameEditChanges): F {
  const next = structuredClone(frame)
  const find = <T extends { id: string }>(list: T[], id: string): T => {
    const found = list.find((x) => x.id === id)
    if (!found) throw new Error(`frame_edit refers to unknown id ${id}`)
    return found
  }
  for (const w of changes.weights ?? []) find(next.criteria, w.criterion_id).weight = w.weight
  for (const t of changes.thresholds ?? []) find(next.gates, t.gate_id).threshold = t.threshold
  for (const p of changes.protective ?? []) find(next.gates, p.gate_id).protective = p.protective
  for (const r of changes.required ?? []) find(next.inputs, r.input_id).required = r.required
  for (const u of changes.units ?? []) find(next.inputs, u.input_id).unit = u.unit
  const lists = {
    option: next.options,
    criterion: next.criteria,
    input: next.inputs,
    metric: next.metrics,
    gate: next.gates,
  }
  for (const l of changes.labels ?? []) {
    const list: { id: string; label: string }[] = lists[l.kind]
    find(list, l.id).label = l.label
  }
  return next
}
