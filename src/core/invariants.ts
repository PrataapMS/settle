import { applyProposal, validateFrame } from './frame'
import type { DecisionRecord, FrameDraft, FrameProposal, InvariantResult } from './schema'

// The checks that reject a turn or frame change (docs/04, Invariants). Details are plain language
// and match tools/reference_engine.py; the repair prompt shows the failing ones to the model.

const TERMINAL = ['.', '!', '?', ')', '”', '’', '"']

/**
 * Runs all ten checks. `frame` is the frame after any auto-applied proposal parts; `held` is the
 * proposal held for the user, if any, checked as if applied.
 */
export function invariants(
  frame: FrameDraft,
  record: DecisionRecord,
  held: FrameProposal | null = null,
): InvariantResult[] {
  const out: InvariantResult[] = []

  const weights = frame.criteria.reduce((sum, c) => sum + c.weight, 0)
  out.push({ id: 'weights_sum_100', ok: weights === 100, detail: `weights sum to ${weights}` })

  const options = frame.options.map((o) => o.id)
  const scores = record.matrix.flatMap((r) => r.scores.map((s) => s.score))
  out.push({
    id: 'scores_in_range',
    ok: scores.every((s) => Number.isInteger(s) && s >= 1 && s <= 5),
    detail: 'every score is an integer from 1 to 5',
  })

  const sameIds = (a: string[], b: string[]) => {
    const sortedB = [...b].sort()
    return a.length === b.length && [...a].sort().every((id, i) => id === sortedB[i])
  }
  const complete =
    sameIds(
      record.matrix.map((r) => r.criterion_id),
      frame.criteria.map((c) => c.id),
    ) &&
    record.matrix.every((r) =>
      sameIds(
        r.scores.map((s) => s.option_id),
        options,
      ),
    )
  out.push({
    id: 'matrix_complete',
    ok: complete,
    detail: 'every criterion scored once for every option',
  })

  const types = new Map(frame.inputs.map((i) => [i.id, i.type]))
  const unknown = record.inputs.filter((i) => !types.has(i.id)).map((i) => i.id)
  out.push({
    id: 'inputs_in_frame',
    ok: unknown.length === 0,
    detail: unknown.length
      ? `unknown inputs: ${unknown.join(', ')}`
      : 'all inputs are defined in the frame',
  })

  const badTypes = record.inputs
    .filter(({ id, value }) => {
      const type = types.get(id)
      if (value === null || type === undefined) return false
      if (type === 'number') return typeof value !== 'number' || !Number.isFinite(value)
      if (type === 'boolean') return typeof value !== 'boolean'
      return typeof value !== 'string'
    })
    .map((i) => i.id)
  out.push({
    id: 'input_types_match',
    ok: badTypes.length === 0,
    detail: badTypes.length
      ? `wrong value type for: ${badTypes.join(', ')}`
      : 'every input value matches its type',
  })

  const badRefs = record.falsifiability.break_conditions.filter(
    (b) =>
      (b.option_id !== null && !options.includes(b.option_id)) ||
      ((b.effect === 'favours_option' || b.effect === 'flips_decision') && b.option_id === null),
  )
  out.push({
    id: 'option_refs_valid',
    ok: badRefs.length === 0,
    detail: 'break conditions reference real options where needed',
  })

  const percent = (n: number) => Number.isInteger(n) && n >= 0 && n <= 100
  out.push({
    id: 'scores_0_100',
    ok: percent(record.scores.confidence) && percent(record.scores.risk),
    detail: 'confidence and risk are integers from 0 to 100',
  })

  const cut = (['reply', 'claim', 'summary', 'direction'] as const).filter(
    (k) => !TERMINAL.some((t) => record[k].trimEnd().endsWith(t)),
  )
  out.push({
    id: 'no_truncated_text',
    ok: cut.length === 0,
    detail: cut.length
      ? `cut fields: ${cut.join(', ')}`
      : 'reply, claim, summary and direction end cleanly',
  })

  const frameErrors = validateFrame(frame)
  out.push({
    id: 'frame_valid',
    ok: frameErrors.length === 0,
    detail: frameErrors.join('; ') || 'frame is valid',
  })

  const heldErrors = held ? validateFrame(applyProposal(frame, held)) : []
  out.push({
    id: 'proposal_valid',
    ok: heldErrors.length === 0,
    detail: heldErrors.length
      ? heldErrors.join('; ')
      : 'any pending proposal would leave a valid frame',
  })

  return out
}
