import type { FrameDraft, FrameEditChanges } from '@/core/schema'

type Kind = NonNullable<FrameEditChanges['labels']>[number]['kind']

/** The `frame_edit` changes that turn `before` into `after` (docs/03, Lifecycle); {} when equal. */
export function frameChanges(before: FrameDraft, after: FrameDraft): FrameEditChanges {
  const pairs = <T extends { id: string }>(a: T[], b: T[]) =>
    b.flatMap((item) => {
      const was = a.find((x) => x.id === item.id)
      return was ? [[was, item] as const] : []
    })

  const labels = (
    [
      ['option', before.options, after.options],
      ['criterion', before.criteria, after.criteria],
      ['input', before.inputs, after.inputs],
      ['metric', before.metrics, after.metrics],
      ['gate', before.gates, after.gates],
    ] as [Kind, { id: string; label: string }[], { id: string; label: string }[]][]
  ).flatMap(([kind, a, b]) =>
    pairs(a, b)
      .filter(([was, now]) => was.label !== now.label)
      .map(([, now]) => ({ kind, id: now.id, label: now.label })),
  )
  const criteria = pairs(before.criteria, after.criteria)
  const inputs = pairs(before.inputs, after.inputs)
  const gates = pairs(before.gates, after.gates)

  const changes: FrameEditChanges = {
    weights: criteria
      .filter(([was, now]) => was.weight !== now.weight)
      .map(([, now]) => ({ criterion_id: now.id, weight: now.weight })),
    thresholds: gates
      .filter(([was, now]) => was.threshold !== now.threshold)
      .map(([, now]) => ({ gate_id: now.id, threshold: now.threshold })),
    protective: gates
      .filter(([was, now]) => was.protective !== now.protective)
      .map(([, now]) => ({ gate_id: now.id, protective: now.protective })),
    required: inputs
      .filter(([was, now]) => was.required !== now.required)
      .map(([, now]) => ({ input_id: now.id, required: now.required })),
    units: inputs
      .filter(([was, now]) => was.unit !== now.unit)
      .map(([, now]) => ({ input_id: now.id, unit: now.unit })),
    labels,
  }
  return Object.fromEntries(Object.entries(changes).filter(([, list]) => list.length > 0))
}
