import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { computeDrift, PAYMENTS_RECORDED_FROM } from '@/lib/pos/payment-drift'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'

/**
 * M146 ARIA-INVARIANT-1 — THE ONE LIST OF FACTS THAT MUST ALWAYS HOLD in a shop's own records.
 *
 * Read by code every night, a few hundred rows at a time: everything from the last day and a half, then a slice
 * of older rows that moves back each night, so a big shop is covered over some days instead of loading the
 * database at once. It REPORTS. Nothing here changes a record, and there is deliberately no repair button: a
 * balance that does not add up is a question for a person.
 *
 * Three answers, never two: it holds · it does not, with examples · it could not be read. A check that could not
 * run is never shown as a pass.
 */
export const DOC = 'data_checks' as const
export const SLICE = 300
const EXAMPLES = 5, KEPT = 200
/** Brought in from another till: its payments stayed there. */
const IMPORTED = new Set(['square', 'shopify', 'lightspeed', 'kounta', 'import'])
const DAY = 86_400_000
const cents = (n: unknown) => Math.round((Number(n) || 0) * 100)
const money = (c: number) => (c < 0 ? '-$' : '$') + (Math.abs(c) / 100).toFixed(2)

export interface Found { ref: string; says: string }
/** `seen`: the records looked at, for a check that reads a slice a night. Left out = all of them were. */
export interface Checked { rows: number; found: Found[]; next?: string | null; seen?: string[] }
export interface CheckResult { key: string; state: 'holds' | 'broken' | 'unknown'; rows: number; broken: number; examples: Found[]; at: string; kept?: Found[] }
export interface ChecksDoc { at: string | null; results: CheckResult[]; cursors: Record<string, string | null> }
type Db = typeof supabaseAdmin
interface Scope { db: Db; businessId: string; now: Date; cursor: string | null }
export interface Invariant { key: string; says: string; why: string; check: (s: Scope) => Promise<Checked> }

const must = <T>(r: { data: T | null; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data as T }

interface SaleRow { id: string; sale_number: string | null; created_at: string; payment_method: string | null; total_amount: number | null; original_sale_id?: string | null; parent_sale_id?: string | null; source?: string | null }
/** The newest sales, then the next slice of older ones. `next` is where tomorrow carries on; null starts again from the top. */
async function saleSlice(s: Scope, status: 'completed' | 'refunded', floor: string | null): Promise<{ rows: SaleRow[]; next: string | null }> {
  const cols = 'id, sale_number, created_at, payment_method, total_amount, original_sale_id, parent_sale_id, source'
  const recent = new Date(s.now.getTime() - 1.5 * DAY).toISOString(), settled = new Date(s.now.getTime() - 15 * 60_000).toISOString()
  const base = () => { const q = s.db.from('pos_sales').select(cols).eq('business_id', s.businessId).eq('status', status); return floor ? q.gte('created_at', floor) : q }
  const fresh = must(await allRows(base().gte('created_at', recent).lte('created_at', settled).order('created_at', { ascending: false }).order('id'))) as unknown as SaleRow[]
  const from = s.cursor && s.cursor < recent ? s.cursor : recent
  const older = must(await base().lt('created_at', from).order('created_at', { ascending: false }).limit(SLICE)) as unknown as SaleRow[]
  return { rows: [...fresh, ...older].filter(r => !IMPORTED.has(String(r.source ?? ''))), next: older.length < SLICE ? null : older[older.length - 1].created_at }
}
const name = (r: { sale_number?: string | null; id: string }) => 'Sale ' + (r.sale_number || r.id.slice(0, 8))

export const INVARIANTS: readonly Invariant[] = [
  {
    key: 'payments_add_up', says: 'The payments on a sale add up to the sale',
    why: 'If not, the till and the takings report disagree.',
    async check(s) {
      const { rows, next } = await saleSlice(s, 'completed', PAYMENTS_RECORDED_FROM + 'T00:00:00.000Z')
      if (!rows.length) return { rows: 0, found: [], next, seen: [] }
      const pays = must(await allRowsFor(rows.map(r => r.id), some => s.db.from('pos_sale_payments').select('sale_id, amount').eq('business_id', s.businessId).in('sale_id', some).order('id')))
      const by = new Map(rows.map(r => [r.id, r]))
      const off = computeDrift(rows, pays as never).incidents
      return { rows: rows.length, next, seen: rows.map(r => r.id), found: off.map(d => ({ ref: d.sale_id, says: `${name(by.get(d.sale_id)!)}: the sale is ${money(cents(d.sale_total))}, its payments come to ${money(cents(d.recorded_payments))}` })) }
    },
  },
  {
    key: 'refund_within_sale', says: 'No sale has been refunded for more than it was',
    why: 'More back than was paid is money lost.',
    async check(s) {
      const { rows, next } = await saleSlice(s, 'refunded', null)
      const parents = [...new Set(rows.map(r => r.original_sale_id ?? r.parent_sale_id).filter(Boolean))] as string[]
      if (!parents.length) return { rows: rows.length, found: [], next, seen: [] }
      const sold = must(await allRowsFor(parents, some => s.db.from('pos_sales').select('id, sale_number, total_amount, status').eq('business_id', s.businessId).in('id', some).order('id'))) as unknown as Array<SaleRow & { status: string }>
      // Every refund of those sales, not only the ones in this slice: two halves a week apart are one whole.
      const all = new Map<string, SaleRow>()
      for (const link of ['original_sale_id', 'parent_sale_id'] as const) for (const r of must(await allRowsFor(parents, some => s.db.from('pos_sales').select('id, total_amount, original_sale_id, parent_sale_id').eq('business_id', s.businessId).eq('status', 'refunded').in(link, some).order('id'))) as unknown as SaleRow[]) all.set(r.id, r)
      const back = new Map<string, number>()
      for (const r of all.values()) { const p = r.original_sale_id ?? r.parent_sale_id; if (p && p !== r.id) back.set(p, (back.get(p) ?? 0) + Math.abs(cents(r.total_amount))) }
      const found: Found[] = []
      for (const o of sold) { const b = back.get(o.id) ?? 0; if (b > Math.abs(cents(o.total_amount))) found.push({ ref: o.id, says: `${name(o)}: sold for ${money(cents(o.total_amount))}, refunded ${money(b)}` }) }
      return { rows: rows.length, found, next, seen: parents }
    },
  },
  {
    key: 'one_open_register', says: 'Each till has one register open at most',
    why: 'With two open, a sale can land in the wrong cash count.',
    async check(s) {
      const open = must(await s.db.from('pos_cash_sessions').select('id, register_id, opened_at').eq('business_id', s.businessId).eq('status', 'open').order('opened_at', { ascending: false }).limit(SLICE)) as Array<{ id: string; register_id: string | null; opened_at: string }>
      const by = new Map<string, number>()
      for (const o of open) by.set(o.register_id ?? '', (by.get(o.register_id ?? '') ?? 0) + 1)
      return { rows: open.length, found: [...by].filter(([, n]) => n > 1).map(([r, n]) => ({ ref: r || 'till', says: `${n} registers are open on ${r ? 'one till' : 'the same till'} at once. Close the old ones on the close page.` })) }
    },
  },
  {
    key: 'points_add_up', says: 'A customer’s points are the sum of what they earned and spent',
    why: 'If not, somebody is owed points, or can spend points they never earned.',
    async check(s) {
      let q = s.db.from('pos_customers').select('id, points_balance').eq('business_id', s.businessId).is('deleted_at', null).order('id').limit(SLICE)
      if (s.cursor) q = q.gt('id', s.cursor)
      const people = must(await q) as Array<{ id: string; points_balance: number | null }>
      if (!people.length) return { rows: 0, found: [], next: null, seen: [] }
      const moves = must(await allRowsFor(people.map(p => p.id), some => s.db.from('pos_loyalty_transactions').select('customer_id, points_delta').eq('business_id', s.businessId).in('customer_id', some).order('id'))) as unknown as Array<{ customer_id: string; points_delta: number | null }>
      const sum = new Map<string, number>()
      for (const m of moves) sum.set(m.customer_id, (sum.get(m.customer_id) ?? 0) + (Number(m.points_delta) || 0))
      const off = people.filter(p => Math.abs((Number(p.points_balance) || 0) - (sum.get(p.id) ?? 0)) > 0.005)
      // No names: this is a page about records, and the customer's own page opens from the id.
      return { rows: people.length, seen: people.map(x => x.id), next: people.length < SLICE ? null : people[people.length - 1].id, found: off.map(p => ({ ref: p.id, says: `A customer shows ${Number(p.points_balance) || 0} points, and their history adds up to ${sum.get(p.id) ?? 0}` })) }
    },
  },
  {
    key: 'nothing_below_zero', says: 'No gift card or store credit is below zero',
    why: 'Below zero means more was spent than was on it.',
    async check(s) {
      const [g, c] = await Promise.all([
        s.db.from('pos_gift_cards').select('id, balance', { count: 'exact' }).eq('business_id', s.businessId).lt('balance', 0).order('id').limit(SLICE),
        s.db.from('pos_store_credits').select('id, balance', { count: 'exact' }).eq('business_id', s.businessId).lt('balance', 0).order('id').limit(SLICE),
      ])
      const line = (what: string) => (r: { id: string; balance: number | null }) => ({ ref: r.id, says: `${what} is at ${money(cents(r.balance))}` })
      return { rows: must(g).length + must(c).length, found: [...(must(g) as never[]).map(line('A gift card')), ...(must(c) as never[]).map(line('A store credit'))] }
    },
  },
]

export function normaliseChecks(raw: unknown): ChecksDoc {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<ChecksDoc>
  return { at: typeof d.at === 'string' ? d.at : null, results: Array.isArray(d.results) ? d.results : [], cursors: d.cursors && typeof d.cursors === 'object' ? d.cursors : {} }
}

/** One shop, one check after another (never side by side: the database is small). Saves what it found and where to carry on. */
export async function checkShop(businessId: string, now = new Date(), list: readonly Invariant[] = INVARIANTS): Promise<CheckResult[]> {
  const doc = normaliseChecks((await loadDoc(businessId, DOC)).config)
  const results: CheckResult[] = [], cursors = { ...doc.cursors }
  for (const i of list) {
    const at = now.toISOString()
    try {
      const r = await i.check({ db: supabaseAdmin, businessId, now, cursor: doc.cursors[i.key] ?? null })
      cursors[i.key] = r.next ?? null
      // Something found on an earlier night stays until that record is looked at again and is right.
      const seen = new Set(r.seen ?? []), before = r.seen ? (doc.results.find(x => x.key === i.key)?.kept ?? []).filter(f => !seen.has(f.ref)) : []
      const kept = [...r.found, ...before].slice(0, KEPT)
      results.push({ key: i.key, state: kept.length ? 'broken' : 'holds', rows: r.rows, broken: kept.length, examples: kept.slice(0, EXAMPLES), at, kept })
    } catch (e) {
      console.error('[data-checks]', i.key, 'could not be read:', (e as Error).message)
      results.push({ key: i.key, state: 'unknown', rows: 0, broken: 0, examples: [], at, kept: doc.results.find(x => x.key === i.key)?.kept ?? [] })
    }
  }
  await mutateDoc(businessId, DOC, normaliseChecks, () => ({ doc: { at: now.toISOString(), results, cursors } }))
  return results
}

/** What the page shows: every check in the list, and "not checked yet" for one that has no answer. */
export async function readChecks(businessId: string): Promise<{ at: string | null; checks: Array<{ key: string; says: string; why: string; state: CheckResult['state'] | 'not_yet'; rows: number; broken: number; examples: Found[] }> }> {
  const doc = normaliseChecks((await loadDoc(businessId, DOC)).config), by = new Map(doc.results.map(r => [r.key, r]))
  return { at: doc.at, checks: INVARIANTS.map(i => { const r = by.get(i.key); return { key: i.key, says: i.says, why: i.why, state: r?.state ?? 'not_yet', rows: r?.rows ?? 0, broken: r?.broken ?? 0, examples: r?.examples ?? [] } }) }
}
