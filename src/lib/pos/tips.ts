/**
 * POS-2 — tips on the till. Off until the owner turns them on, always optional, never chosen beforehand. Pure.
 *
 * A tip is not the shop's sales: it is never in total_amount. It sits on the payment it was given with
 * (pos_sale_payments.tip_amount) and is summed on pos_sales.tip_total. Cash tips are in the drawer count.
 */
export interface TipSettings { on: boolean; percents: number[] }
export const DEFAULT_TIPS: TipSettings = { on: false, percents: [5, 10, 15] }
export const MAX_TIP = 9999
const obj = (v: unknown) => (v && typeof v === 'object' ? v : {}) as Record<string, unknown>

/** From businesses.enterprise_policies, where the till's other owner choices are. */
export function readTips(policies: unknown): TipSettings {
  const t = obj(obj(policies).tips)
  const percents = (Array.isArray(t.percents) ? t.percents : DEFAULT_TIPS.percents).map(Number).filter(n => n > 0 && n <= 100).slice(0, 3)
  return { on: t.on === true, percents: percents.length ? percents : DEFAULT_TIPS.percents }
}
/** Cash has no coins under 5c. */
export function tipOf(choice: { percent: number } | { amount: number } | null, total: number, cash: boolean): number {
  if (!choice) return 0
  const n = 'percent' in choice ? (total * choice.percent) / 100 : choice.amount
  const v = Math.min(MAX_TIP, Math.max(0, Number(n) || 0))
  return cash ? Math.round(v * 20) / 20 : Math.round(v * 100) / 100
}

export interface TippedSale { id: string; served_by: string | null; payment_method: string | null; tip_total: number | string | null; total_amount: number | string | null; created_at: string }
export interface TipRow { name: string; sales: number; cash: number; card: number; total: number }
/** Who served, and how the tips came in. `cashTips` holds the cash part of bills paid more than one way. */
export function tipReport(sales: TippedSale[], cashTips: Map<string, number>): { rows: TipRow[]; cash: number; card: number; total: number } {
  const c = (n: unknown) => Math.round((Number(n) || 0) * 100)
  const by = new Map<string, { sales: number; cash: number; all: number }>()
  for (const s of sales) {
    const all = c(s.tip_total); if (all <= 0) continue
    const cash = s.payment_method === 'cash' ? all : Math.min(all, c(cashTips.get(s.id)))
    const name = s.served_by?.trim() || 'No name on the sale', r = by.get(name) ?? { sales: 0, cash: 0, all: 0 }
    by.set(name, { sales: r.sales + 1, cash: r.cash + cash, all: r.all + all })
  }
  const rows = [...by].map(([name, r]) => ({ name, sales: r.sales, cash: r.cash / 100, card: (r.all - r.cash) / 100, total: r.all / 100 })).sort((a, b) => a.name.localeCompare(b.name))
  let cash = 0, all = 0
  for (const r of by.values()) { cash += r.cash; all += r.all }
  return { rows, cash: cash / 100, card: (all - cash) / 100, total: all / 100 }
}
