/**
 * PARITY-FEAT-1 P4 — goal constants safe for the browser (no server imports). goals.ts re-exports them.
 */
export const GOAL_METRICS = ['revenue', 'gross_profit_pct', 'waste_cost', 'labour_pct', 'avg_ticket', 'covers', 'new_customers', 'custom'] as const
export const GOAL_UNITS = ['aud', 'pct', 'count'] as const
export const GOAL_STATUSES = ['active', 'paused', 'achieved', 'abandoned', 'archived'] as const
export const MAX_GOAL_TITLE = 120
export const MAX_GOAL_INSTRUCTIONS = 8000

export const METRIC_LABEL: Record<typeof GOAL_METRICS[number], string> = {
  revenue: 'Revenue', gross_profit_pct: 'Gross profit %', waste_cost: 'Waste cost', labour_pct: 'Labour %',
  avg_ticket: 'Average sale', covers: 'Covers', new_customers: 'New customers', custom: 'Other',
}

