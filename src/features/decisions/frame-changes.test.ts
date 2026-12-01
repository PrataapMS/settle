import { describe, expect, it } from 'vitest'
import { applyFrameEdit } from '@/core/frame'
import type { FrameDraft } from '@/core/schema'
import { conversation } from '@/test/fixtures'
import { frameChanges } from './frame-changes'

const first = conversation('rent-or-buy').events[0] as { output: { frame: FrameDraft } }
const frame = first.output.frame

describe('frameChanges', () => {
  it('is empty for an unchanged frame', () => {
    expect(frameChanges(frame, structuredClone(frame))).toEqual({})
  })

  it('lists every kind of edit, and applying them reproduces the edited frame', () => {
    const edited = structuredClone(frame)
    edited.options[0]!.label = 'Keep renting'
    edited.criteria[0]!.weight -= 5
    edited.criteria[1]!.weight += 5
    edited.inputs[0]!.unit = 'yrs'
    edited.inputs[1]!.required = !edited.inputs[1]!.required
    edited.gates[0]!.threshold = 6
    edited.gates[0]!.protective = false

    const changes = frameChanges(frame, edited)

    expect(changes).toEqual({
      weights: [
        { criterion_id: frame.criteria[0]!.id, weight: frame.criteria[0]!.weight - 5 },
        { criterion_id: frame.criteria[1]!.id, weight: frame.criteria[1]!.weight + 5 },
      ],
      thresholds: [{ gate_id: frame.gates[0]!.id, threshold: 6 }],
      protective: [{ gate_id: frame.gates[0]!.id, protective: false }],
      required: [{ input_id: frame.inputs[1]!.id, required: edited.inputs[1]!.required }],
      units: [{ input_id: frame.inputs[0]!.id, unit: 'yrs' }],
      labels: [{ kind: 'option', id: 'rent', label: 'Keep renting' }],
    })
    expect(applyFrameEdit(frame, changes)).toEqual(edited)
  })
})
