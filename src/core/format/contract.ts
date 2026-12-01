import type { VersionView } from '@/core/view'

// The JSON copy format (docs/08): the version's record plus the computed state fields. Every
// engine-owned value comes from the state; the record carries only what the model wrote.

export function toContractJson(view: VersionView): string {
  const { state, record } = view
  const contract = {
    format: 'settle-contract',
    version: 1,
    decision_id: state.decision_id,
    title: state.title,
    v: state.v,
    cause: state.cause,
    base_v: state.base_v,
    updated_at: state.updated_at,
    frame_version: state.frame_version,
    record,
    computed: {
      metrics: state.metrics,
      gates: state.gates,
      totals: state.totals,
      evidence: state.evidence,
      ceiling: state.ceiling,
      action_bounds: state.action_bounds,
      system_confidence: state.system_confidence,
      deltas: state.deltas,
      belief: state.belief,
      predictions: state.predictions,
      calibration: state.calibration,
      invariants: state.invariants,
    },
    log_head: state.log_head,
  }
  return `${JSON.stringify(contract, null, 2)}\n`
}
