import type { FrameDraft } from '@/core/schema'

export const jobOffer: FrameDraft = {
  decision_type: 'job_offer',
  title: 'Take the job offer or stay',
  currency: null,
  options: [
    { id: 'stay', label: 'Stay in the current job' },
    { id: 'accept', label: 'Accept the offer' },
  ],
  criteria: [
    { id: 'total_pay', label: 'Total pay and benefits', weight: 25 },
    { id: 'growth', label: 'Growth and learning', weight: 25 },
    { id: 'stability', label: 'Stability and security', weight: 20 },
    { id: 'work_fit', label: 'Team, manager and work fit', weight: 15 },
    { id: 'life_balance', label: 'Commute and work-life balance', weight: 15 },
  ],
  inputs: [
    {
      id: 'current_pay_year',
      label: 'Current total pay',
      type: 'number',
      unit: 'money/year',
      required: true,
    },
    {
      id: 'offer_pay_year',
      label: 'Offered total pay',
      type: 'number',
      unit: 'money/year',
      required: true,
    },
    {
      id: 'offer_in_writing',
      label: 'The offer is in writing',
      type: 'boolean',
      unit: '',
      required: true,
    },
    {
      id: 'savings_months',
      label: 'Savings to cover a gap',
      type: 'number',
      unit: 'months of expenses',
      required: true,
    },
    {
      id: 'commute_change_min',
      label: 'Change in daily commute',
      type: 'number',
      unit: 'minutes a day',
      required: false,
    },
  ],
  metrics: [
    {
      id: 'pay_change_pct',
      label: 'Pay change',
      unit: '%',
      expr: '(offer_pay_year - current_pay_year) / current_pay_year * 100',
    },
  ],
  gates: [
    {
      id: 'g_savings',
      label: 'Savings buffer',
      subject: 'savings_months',
      op: '>=',
      threshold: 3,
      threshold_text: '3+ months of essential expenses saved in case the new job falls through',
      protective: true,
      depends_on: ['savings_months'],
    },
    {
      id: 'g_pay',
      label: 'Pay step',
      subject: 'pay_change_pct',
      op: '>=',
      threshold: 10,
      threshold_text: 'At least 10% more total pay to justify the switch',
      protective: false,
      depends_on: ['current_pay_year', 'offer_pay_year'],
    },
  ],
}
