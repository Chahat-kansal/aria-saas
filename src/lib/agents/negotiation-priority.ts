/** COLUMN-TRUTH — one rule for how pressing a supplier talk is, used by the agent and by the screen. */
export function negotiationPriority(
  p: { price_creep_pct?: number | null; contract_renewal_date?: string | null; total_overcharge_12m?: number | null; vs_competitor_supplier_pct?: number | null },
  now: number = Date.now(),
): 'urgent' | 'high' | 'medium' | 'low' {
  const creep = Number(p.price_creep_pct ?? 0)
  const renews = p.contract_renewal_date ? (new Date(p.contract_renewal_date).getTime() - now) / 86400000 : Infinity
  if (creep > 8 || renews <= 30) return 'urgent'
  if (creep > 5 || renews <= 90 || Number(p.total_overcharge_12m ?? 0) > 500) return 'high'
  if (creep > 3 || Number(p.vs_competitor_supplier_pct ?? 0) > 5) return 'medium'
  return 'low'
}
