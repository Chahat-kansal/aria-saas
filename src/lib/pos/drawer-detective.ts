import type { SupabaseClient } from '@supabase/supabase-js'
import { tendersOf, type RefundSaleRow } from '@/lib/pos/refund-math'
import { readTillMoney, type SessionRow } from '@/lib/pos/till-money'

/**
 * POS-2 — DRAWER DETECTIVE. The count is off: which recorded sales could explain the exact amount?
 *
 * Plain matching, no guesses about people. Who served, who closed and who voided are not read at all, so nothing
 * here can name or point at anyone. A match means "look at this one first", never "this is what happened".
 */
export interface DrawerSale extends RefundSaleRow { id: string; sale_number: string | null; created_at: string; status: string | null; tip_total?: number | string | null; void_reason?: string | null }
export interface DrawerMove { id: string; type: string; amount: number | string; note: string | null; created_at: string }
export interface Clue { id: string; /** What it is: "Sale 1042". */ what: string; at: string; amountCents: number; why: string; /** Set when two together make the amount. */ with?: { id: string; what: string; at: string; amountCents: number } }

const c = (n: unknown) => Math.abs(Math.round((Number(n) || 0) * 100))
const cash5 = (cents: number) => Math.round(cents / 5) * 5
const TAKEN_OUT = new Set(['cash_out', 'cash_drop', 'float_out'])
export const MOST = 8

/** `differenceCents` is counted minus expected: minus is short, plus is over. */
export function cluesFor(differenceCents: number, sales: DrawerSale[], moves: DrawerMove[]): Clue[] {
  const gap = Math.abs(differenceCents), short = differenceCents < 0
  if (gap === 0) return []
  // The drawer moves in 5c, so a card amount of $12.43 is $12.45 when it is really cash.
  const fits = (cents: number) => cents > 0 && (cents === gap || cash5(cents) === gap)
  const could: Clue[] = []
  for (const s of sales) {
    const what = s.sale_number ? `Sale ${s.sale_number}` : 'A sale with no number', refund = s.status === 'refunded' || Number(s.total_amount) < 0
    const add = (amountCents: number, why: string) => could.push({ id: s.id, what: refund ? what.replace('Sale', 'Refund') : what, at: s.created_at, amountCents, why })
    const by = tendersOf(s, []), cash = c(by.cash), card = c(by.card) + c((by as Record<string, number>).eftpos), tip = s.payment_method === 'cash' || s.payment_method === 'card' ? c(s.tip_total) : 0
    // An open bill closed without paying never had money in it.
    if (s.status === 'voided') { if (!short && cash && !/^Not paid/.test(s.void_reason ?? '')) add(cash, 'It was cancelled. If the cash was not given back, the drawer is over by this much.'); continue }
    if (s.status !== 'completed' && s.status !== 'refunded') continue
    if (short) {
      if (refund && card) add(card, 'It is recorded as given back on the card. If it was given back in cash, the drawer is short by this much.')
      if (!refund && cash) add(cash + (s.payment_method === 'cash' ? tip : 0), 'It is recorded as cash. If it was paid by card, the drawer is short by this much. Look for it on the card machine.')
    } else {
      if (refund && cash) add(cash, 'It is recorded as given back in cash. If it went back on the card, the drawer is over by this much.')
      if (!refund && card) add(card + (s.payment_method === 'card' ? tip : 0), 'It is recorded as card. If it was paid in cash, the drawer is over by this much. Look for it on the card machine.')
    }
  }
  const single = could.filter(x => fits(x.amountCents))
  for (const m of moves) {
    const amount = c(m.amount), out = TAKEN_OUT.has(m.type), what = `${out ? 'Cash taken out' : 'Cash put in'}${m.note ? ` (${m.note.slice(0, 60)})` : ''}`
    const add = (why: string) => single.push({ id: m.id, what, at: m.created_at, amountCents: amount, why })
    if (fits(amount) && short !== out) add(out ? 'If the cash stayed in the drawer, it is over by this much.' : 'If the cash was not put in, the drawer is short by this much.')
    if (amount * 2 === gap && short !== out) add(out ? 'If it was really put in, the drawer is over by twice this.' : 'If it was really taken out, the drawer is short by twice this.')
  }
  const order = (a: Clue, b: Clue) => Number(b.amountCents === gap) - Number(a.amountCents === gap) || b.at.localeCompare(a.at)
  if (single.length > 0) return single.sort(order)
  // Two together, only when no one entry fits, and only when few pairs do: many pairs prove nothing.
  const pairs: Clue[] = [], seen = new Map<number, Clue[]>()
  for (const x of could) {
    for (const y of seen.get(gap - x.amountCents) ?? []) if (y.id !== x.id) pairs.push({ ...y, with: { id: x.id, what: x.what, at: x.at, amountCents: x.amountCents }, why: y.why === x.why ? y.why.replace(/^It is/, 'Both are').replace(/If it was/, 'If both were').replace('Look for it', 'Look for them').replace(/^It was cancelled/, 'Both were cancelled') : 'Together they come to this amount.' })
    if (pairs.length > 3) return []
    seen.set(x.amountCents, [...(seen.get(x.amountCents) ?? []), x])
  }
  return pairs
}

export interface DrawerAnswer { differenceCents: number; clues: Clue[]; more: number }
/** Throws when something cannot be read: "nothing matches" must never mean "nothing was read". */
export async function readDrawerClues(db: SupabaseClient, businessId: string, session: SessionRow, countedCents: number): Promise<DrawerAnswer> {
  const till = await readTillMoney(db, businessId, session), differenceCents = countedCents - Math.round(till.expectedCash * 100)
  if (differenceCents === 0) return { differenceCents, clues: [], more: 0 }
  const from = session.opened_at ?? new Date(0).toISOString(), to = session.closed_at ?? null, sales: DrawerSale[] = [], moves: DrawerMove[] = []
  for (let at = 0; ; at += 1000) {
    let q = db.from('pos_sales').select('id, sale_number, created_at, status, total_amount, payment_method, payment_subtype, split_cash, split_card, gift_card_amount, gift_card_code, tip_total, void_reason')
      .eq('business_id', businessId).in('status', ['completed', 'refunded', 'voided']).gte('created_at', from).or(`session_id.eq.${session.id},session_id.is.null`)
    if (to) q = q.lte('created_at', to)
    const { data, error } = await q.order('id').range(at, at + 999)
    if (error) throw new Error(error.message)
    sales.push(...((data ?? []) as DrawerSale[]))
    if ((data ?? []).length < 1000) break
  }
  let m = db.from('pos_cash_movements').select('id, type, amount, note, created_at').eq('business_id', businessId).gte('created_at', from)
  if (to) m = m.lte('created_at', to)
  const moved = await m.limit(1000)
  if (moved.error) throw new Error(moved.error.message)
  moves.push(...((moved.data ?? []) as DrawerMove[]))
  const clues = cluesFor(differenceCents, sales, moves)
  return { differenceCents, clues: clues.slice(0, MOST), more: Math.max(0, clues.length - MOST) }
}
