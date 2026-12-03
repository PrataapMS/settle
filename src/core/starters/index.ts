import { z } from 'zod'
import type { FrameDraft } from '@/core/schema'
import { jobOffer } from './job-offer'
import { majorPurchase } from './major-purchase'
import { rentOrBuy } from './rent-or-buy'
import { techChoice } from './tech-choice'

// Starter frames for common decisions (docs/03, Starter frames). The browser sends only the id;
// the Worker gives the frame to the frame-turn prompt as a suggestion to adapt. Nothing about a
// starter is written to the decision log.

export const STARTER_IDS = ['rent_or_buy', 'job_offer', 'major_purchase', 'tech_choice'] as const
export const StarterId = z.enum(STARTER_IDS)
export type StarterId = z.infer<typeof StarterId>

export const STARTERS: Readonly<Record<StarterId, { label: string; frame: FrameDraft }>> = {
  rent_or_buy: { label: 'Rent or buy', frame: rentOrBuy },
  job_offer: { label: 'Job offer', frame: jobOffer },
  major_purchase: { label: 'Major purchase', frame: majorPurchase },
  tech_choice: { label: 'Technology choice', frame: techChoice },
}

/** A copy of the starter's frame, safe to change. */
export function starterFrame(id: StarterId): FrameDraft {
  return structuredClone(STARTERS[id].frame)
}
