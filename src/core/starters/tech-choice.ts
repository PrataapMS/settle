import type { FrameDraft } from '@/core/schema'

export const techChoice: FrameDraft = {
  decision_type: 'technology_choice',
  title: 'Choose a technology',
  currency: null,
  options: [
    { id: 'option_a', label: 'Option A' },
    { id: 'option_b', label: 'Option B' },
  ],
  criteria: [
    { id: 'requirements_fit', label: 'Fit with requirements', weight: 30 },
    { id: 'total_cost', label: 'Total cost of ownership', weight: 20 },
    { id: 'team_skills', label: 'Team skills and learning curve', weight: 20 },
    { id: 'maturity', label: 'Maturity and support', weight: 15 },
    { id: 'lock_in', label: 'Lock-in and exit cost', weight: 15 },
  ],
  inputs: [
    {
      id: 'licence_cost_year',
      label: 'Licence or subscription cost',
      type: 'number',
      unit: 'money/year',
      required: true,
    },
    {
      id: 'running_cost_month',
      label: 'Hosting and running cost',
      type: 'number',
      unit: 'money/month',
      required: false,
    },
    { id: 'budget_year', label: 'Budget', type: 'number', unit: 'money/year', required: true },
    {
      id: 'adoption_weeks',
      label: 'Time to adopt or migrate',
      type: 'number',
      unit: 'weeks',
      required: true,
    },
    {
      id: 'deadline_weeks',
      label: 'Time until it must be in use',
      type: 'number',
      unit: 'weeks',
      required: true,
    },
    {
      id: 'security_review_passed',
      label: 'Passes security and compliance review',
      type: 'boolean',
      unit: '',
      required: true,
    },
  ],
  metrics: [
    {
      id: 'yearly_cost',
      label: 'Yearly cost',
      unit: 'money/year',
      expr: 'licence_cost_year + running_cost_month * 12',
    },
    {
      id: 'budget_ratio',
      label: 'Yearly cost as share of budget',
      unit: 'ratio',
      expr: 'yearly_cost / budget_year',
    },
    {
      id: 'schedule_slack_weeks',
      label: 'Slack before the deadline',
      unit: 'weeks',
      expr: 'deadline_weeks - adoption_weeks',
    },
  ],
  gates: [
    {
      id: 'g_budget',
      label: 'Within budget',
      subject: 'budget_ratio',
      op: '<=',
      threshold: 1,
      threshold_text: 'Yearly cost within the budget',
      protective: true,
      depends_on: ['licence_cost_year', 'running_cost_month', 'budget_year'],
    },
    {
      id: 'g_schedule',
      label: 'Schedule slack',
      subject: 'schedule_slack_weeks',
      op: '>=',
      threshold: 2,
      threshold_text: 'In use at least 2 weeks before the deadline',
      protective: false,
      depends_on: ['adoption_weeks', 'deadline_weeks'],
    },
  ],
}
