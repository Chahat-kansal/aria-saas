/** M94 — money in and out, one list. Pure and client-safe. */
export type FeedSource = 'sales' | 'refunds' | 'cash' | 'expenses' | 'bills' | 'wages' | 'bank'
export const SOURCES: Array<{ key: FeedSource; label: string }> = [
  { key: 'sales', label: 'Sales' }, { key: 'refunds', label: 'Refunds' }, { key: 'cash', label: 'Cash in the drawer' }, { key: 'expenses', label: 'Expenses' },
  { key: 'bills', label: 'Supplier bills paid' }, { key: 'wages', label: 'Wages paid' }, { key: 'bank', label: 'Bank' },
]
export interface FeedRow { id: string; date: string; source: FeedSource; label: string; /** Plus is in, minus is out. */ amount: number; outlet_id: string | null }
export interface FeedSums { in: number; out: number }
export interface Feed {
  from: string; to: string; rows: FeedRow[]; /** Rows past the ones sent. They are in the sums. */ more: number
  /** What Aria recorded, and what the bank saw. Never added together: a card sale is in both. */ recorded: FeedSums; bank: FeedSums
  /** Rows left out because a shop was picked and they name none. */ no_shop: number
  outlets: Array<{ id: string; name: string }>; notes: string[]
}
const r2 = (n: number) => Math.round(n * 100) / 100
/** Newest first, filtered, with its two sums. The sums are of every row that passes, not only the ones sent. */
export function shapeFeed(all: FeedRow[], pick: { source: FeedSource | null; outlet: string | null }, most: number): Pick<Feed, 'rows' | 'more' | 'recorded' | 'bank' | 'no_shop'> {
  const recorded: FeedSums = { in: 0, out: 0 }, bank: FeedSums = { in: 0, out: 0 }, kept: FeedRow[] = []
  let no_shop = 0
  for (const r of all) {
    if (pick.source && r.source !== pick.source) continue
    if (pick.outlet && r.outlet_id !== pick.outlet) { if (!r.outlet_id) no_shop++; continue }
    const s = r.source === 'bank' ? bank : recorded
    if (r.amount >= 0) s.in = r2(s.in + r.amount); else s.out = r2(s.out - r.amount)
    kept.push(r)
  }
  kept.sort((a, b) => b.date.localeCompare(a.date) || Math.abs(b.amount) - Math.abs(a.amount))
  return { rows: kept.slice(0, most), more: Math.max(0, kept.length - most), recorded, bank, no_shop }
}
