import type { LogEntry, Prediction, State } from '@/core/schema'

/**
 * Predictions to ask about now (docs/08, Due prediction): open, past their check date, and never
 * graded. Asked once: any grade, including "too early", retires the card.
 */
export function duePredictions(
  state: State,
  log: readonly LogEntry[],
  nowMs: number,
): Prediction[] {
  const graded = new Set(log.flatMap((e) => (e.kind === 'grade' ? [e.prediction_id] : [])))
  return state.predictions.filter(
    (p) => p.status === 'open' && !graded.has(p.id) && Date.parse(p.check_at) <= nowMs,
  )
}
