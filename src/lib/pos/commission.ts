/**
 * POS-1 — commission per person from the rules an owner has saved. The report read columns the table does not have
 * (staff_id, rate_pct), so a saved rule counted for nothing, and the form never sent what the save asks for.
 */
export interface CommissionRule { id: string; name: string; rule_type: string | null; rate: number | string | null; min_sale_cents?: number | null; applies_to_pos_users?: string[] | null }
export interface CommissionRow { name: string; total: number; rule: string; commission: number }

export const ruleText = (r: CommissionRule): string => (r.rule_type === 'fixed_per_sale' ? `$${(Number(r.rate) || 0).toFixed(2)} a sale` : `${Number(r.rate) || 0}% of sale`)
  + (r.min_sale_cents ? ` from $${(r.min_sale_cents / 100).toFixed(2)}` : '')

/** A rule for the person comes before a rule for everyone; the newest first within each. A refund takes its percentage back. */
export function commissionRows(sales: Array<{ total_amount: number | null; served_by?: string | null }>, rules: CommissionRule[]): CommissionRow[] {
  const known = rules.filter(r => r.rule_type === 'percentage' || r.rule_type === 'fixed_per_sale')
  const by = new Map<string, CommissionRow>()
  for (const s of sales) {
    const name = s.served_by || 'Unknown', amt = Number(s.total_amount) || 0
    const rule = known.find(r => r.applies_to_pos_users?.includes(name)) ?? known.find(r => !r.applies_to_pos_users?.length)
    const row = by.get(name) ?? { name, total: 0, rule: rule ? ruleText(rule) : 'No rule', commission: 0 }
    row.total += amt
    if (rule && Math.round(Math.abs(amt) * 100) >= (rule.min_sale_cents ?? 0)) row.commission += rule.rule_type === 'fixed_per_sale' ? (amt > 0 ? Number(rule.rate) || 0 : 0) : amt * (Number(rule.rate) || 0) / 100
    by.set(name, row)
  }
  return [...by.values()].map(r => ({ ...r, commission: Math.round(r.commission * 100) / 100 })).sort((a, b) => b.commission - a.commission || b.total - a.total)
}
