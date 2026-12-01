import { splitProposal, applyProposal } from './frame'
import { invariants } from './invariants'
import type { DecisionRecord, FrameDraft, FrameProposal } from './schema'

/**
 * The invariant checks a model turn must pass before it can be logged, run exactly as replay
 * runs them: against the frame with the proposal's auto parts applied, and with the held part
 * (new, or else the pending one) checked as if accepted. Returns `id: detail` for each failure.
 */
export function turnProblems(
  frame: FrameDraft,
  pending: FrameProposal | null,
  record: DecisionRecord,
): string[] {
  let candidate = frame
  let held = pending
  if (record.frame_proposal) {
    const parts = splitProposal(record.frame_proposal)
    if (parts.held) held = parts.held
    if (parts.auto) candidate = applyProposal(frame, parts.auto)
  }
  return invariants(candidate, record, held)
    .filter((result) => !result.ok)
    .map((result) => `${result.id}: ${result.detail}`)
}
