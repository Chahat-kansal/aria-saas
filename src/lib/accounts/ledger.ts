/**
 * MS-BOOK (M103) — trade accounts in the database. Rows are only ever added to pos_customer_transactions; each has an id made from what caused it, so the same sale,
 * refund or press twice is one row. pos_customers.current_balance_cents and credit_limit_cents are copies for older screens, never read here as the truth, except once:
 * a balance from before this ledger becomes its first row. This is money owed to the shop for goods already sold. Aria holds none of it. Server only.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { createDecision } from '@/lib/decisions/createDecision'
import { resolveMembership } from '@/lib/access/membership'
import { BillRefused, idFrom, isUuid } from '@/lib/pos/open-bills'
import { balanceOf, money, normaliseAccounts, standing, type Account, type AccountsDoc, type Entry, type Standing, type TillAccount } from './rules'

const db = () => supabaseAdmin as unknown as SupabaseClient
const must = <T,>(r: { data: T; error: { message: string } | null }): T => { if (r.error) throw new Error(r.error.message); return r.data }
/** True when the row is new; false when this very thing was already written. */
const once = (r: { error: { message: string; code?: string } | null }) => { if (r.error && r.error.code !== '23505') throw new Error(r.error.message); return !r.error }

export const loadAccounts = async (bid: string): Promise<AccountsDoc> => normaliseAccounts((await loadDoc(bid, 'house_accounts')).config)
/** The owner, or a manager once the owner has said managers may. */
export async function mayChange(userId: string, bid: string, managers: boolean): Promise<{ owner: boolean; ok: boolean }> {
  const m = await resolveMembership(userId, bid); return { owner: !!m?.is_owner, ok: !!m && (m.is_owner || (managers && m.role === 'manager')) }
}

type Row = { id: string; customer_id: string; transaction_type: Entry['type']; amount_cents: number; description: string | null; sale_id: string | null; created_at: string }
export async function entries(bid: string, customerId?: string): Promise<Entry[]> {
  let q = db().from('pos_customer_transactions').select('id, customer_id, transaction_type, amount_cents, description, sale_id, created_at').eq('business_id', bid)
  if (customerId) q = q.eq('customer_id', customerId)
  return (must(await allRows<Row>(q.order('id'))) ?? []).map(r => ({ id: r.id, customer_id: r.customer_id, type: r.transaction_type, cents: Number(r.amount_cents), what: r.description ?? '', sale_id: r.sale_id, at: r.created_at }))
}
async function add(bid: string, e: Omit<Entry, 'at'>, user: string | null): Promise<boolean> {
  return once(await db().from('pos_customer_transactions').insert({ id: e.id, business_id: bid, customer_id: e.customer_id, transaction_type: e.type, amount_cents: e.cents, description: e.what.slice(0, 300), sale_id: e.sale_id, created_by: user, created_at: new Date().toISOString() }))
}
/** The copy the older screens read. Not being able to write it changes nothing that is owed. */
async function copy(bid: string, customerId: string): Promise<number> {
  const owes = balanceOf(await entries(bid, customerId))
  const { error } = await db().from('pos_customers').update({ current_balance_cents: owes }).eq('id', customerId).eq('business_id', bid)
  if (error) console.error('[accounts] balance copy not written:', customerId, error.message)
  return owes
}

interface Customer { id: string; name: string; phone: string | null; email: string | null; account_number: string | null; current_balance_cents: number | null }
const COLS = 'id, name, phone, email, account_number, current_balance_cents'
async function customer(bid: string, id: string): Promise<Customer> {
  const c = isUuid(id) ? must(await db().from('pos_customers').select(COLS).eq('id', id).eq('business_id', bid).is('deleted_at', null).maybeSingle()) as Customer | null : null
  if (!c) throw new BillRefused('This customer was not found.', 404)
  return c
}

/** Who a sale is charged to. The goods are gone, so a customer removed since is still charged, and one merged into another is charged there. */
async function buyer(bid: string, id: string): Promise<Customer> {
  const read = async (x: string) => must(await db().from('pos_customers').select(COLS + ', merged_into').eq('id', x).eq('business_id', bid).maybeSingle()) as unknown as (Customer & { merged_into: string | null }) | null
  const c = await read(id), to = c?.merged_into ? await read(c.merged_into) : null
  if (!c) throw new BillRefused('This customer was not found.', 404)
  return to ?? c
}
/** Before a sale is written: on account needs a customer of this shop. Null = fine. */
export async function cannotCharge(bid: string, customerId: string | null | undefined): Promise<string | null> {
  if (!customerId) return 'On account needs a customer on the sale.'
  try { await buyer(bid, customerId); return null } catch (e) { if (e instanceof BillRefused) return e.message; throw e }
}

export interface AccountRow extends Account { id: string; name: string; phone: string | null; email: string | null; account_number: string | null; standing: Standing }
/** Every customer with an account, or who still owes on one. */
export async function listAccounts(bid: string, now = Date.now()): Promise<{ doc: AccountsDoc; rows: AccountRow[] }> {
  const [doc, all] = await Promise.all([loadAccounts(bid), entries(bid)])
  const by = new Map<string, Entry[]>(); for (const e of all) (by.get(e.customer_id) ?? by.set(e.customer_id, []).get(e.customer_id)!).push(e)
  const ids = [...new Set([...Object.keys(doc.accounts), ...by.keys()])]; if (!ids.length) return { doc, rows: [] }
  const who = must(await allRowsFor(ids, some => db().from('pos_customers').select(COLS).eq('business_id', bid).in('id', some).order('id'))) as Customer[]
  const rows = (who ?? []).map(c => { const a = doc.accounts[c.id] ?? { on: false, limit_cents: 0, days: null }; return { id: c.id, name: c.name, phone: c.phone, email: c.email, account_number: c.account_number, ...a, standing: standing(by.get(c.id) ?? [], a.days ?? doc.days, now) } })
  return { doc, rows: rows.filter(r => r.on || r.standing.owes !== 0 || doc.accounts[r.id]).sort((a, b) => b.standing.overdue - a.standing.overdue || b.standing.owes - a.standing.owes || a.name.localeCompare(b.name)) }
}
/** What a till keeps, so it can still sell on account when the signal goes. */
export async function tillAccounts(bid: string): Promise<TillAccount[]> {
  const { rows } = await listAccounts(bid); return rows.filter(r => r.on).map(r => ({ id: r.id, name: r.name, phone: r.phone, limit_cents: r.limit_cents, owes_cents: r.standing.owes }))
}
/** For "Needs you". */
export async function overdueAccounts(bid: string, now = Date.now()): Promise<{ accounts: number; cents: number; worst: string; late: number } | null> {
  const late = (await listAccounts(bid, now)).rows.filter(r => r.standing.overdue > 0).sort((a, b) => b.standing.late - a.standing.late); if (!late.length) return null
  let cents = 0; for (const r of late) cents += r.standing.overdue
  return { accounts: late.length, cents, worst: late[0].name, late: late[0].standing.late }
}

/** What they owed before this ledger began is its first row, once. Called before anything else is added. */
async function opening(bid: string, c: Customer, user: string | null): Promise<void> {
  const before = Number(c.current_balance_cents) || 0
  if (before !== 0 && !(await entries(bid, c.id)).length) await add(bid, { id: idFrom('house-opening', c.id), customer_id: c.id, type: 'adjustment', cents: before, what: 'Owed before this account was opened in Aria', sale_id: null }, user)
}
export async function setAccount(bid: string, user: string, id: string, a: Account): Promise<void> {
  const c = await customer(bid, id); await opening(bid, c, user)
  await mutateDoc<AccountsDoc>(bid, 'house_accounts', normaliseAccounts, d => ({ doc: normaliseAccounts({ ...d, accounts: { ...d.accounts, [id]: a } }) }))
  const { error } = await db().from('pos_customers').update({ credit_limit_cents: a.on ? a.limit_cents : 0 }).eq('id', id).eq('business_id', bid)
  if (error) console.error('[accounts] limit copy not written:', id, error.message)
}
export const setShop = (bid: string, p: { managers?: boolean; days?: number }) => mutateDoc<AccountsDoc>(bid, 'house_accounts', normaliseAccounts, d => ({ doc: normaliseAccounts({ ...d, ...p }) }))

export interface Charge { saleId: string; customerId: string; cents: number; saleNumber: string | null; /** pos_users id of the manager who said yes at the till. */ approvedBy: string | null; late: boolean; user: string | null }
/**
 * A sale paid "On account". The goods have gone, so this never says no: a sale over the limit, or for a customer whose account is off, is written down and put in
 * front of the owner. Throws only when it could not be written; the till then sends the sale again and this finds what is missing.
 */
export async function chargeSale(bid: string, c: Charge): Promise<void> {
  if (c.cents <= 0) return
  const whoIs = await buyer(bid, c.customerId); await opening(bid, whoIs, c.user); c = { ...c, customerId: whoIs.id }
  const fresh = await add(bid, { id: idFrom('house-charge', c.saleId), customer_id: c.customerId, type: 'charge', cents: c.cents, what: `Sale ${c.saleNumber ?? ''}`.trim(), sale_id: c.saleId }, c.user)
  const owes = await copy(bid, c.customerId); if (!fresh) return
  try {
    const a = (await loadAccounts(bid)).accounts[c.customerId], over = a?.on ? owes - a.limit_cents : 0
    if (a?.on && (over <= 0 || c.approvedBy)) return
    const who = whoIs.name
    const title = a?.on ? `${who} is ${money(over)} over their account limit` : `${who} was sold to on account, but has no open account`
    const why = `Sale ${c.saleNumber ?? ''} put ${money(c.cents)} on account. They now owe ${money(owes)}${a?.on ? ` and the limit is ${money(a.limit_cents)}` : ''}. ${c.late ? 'The till had no connection, so it used the last balance it knew.' : 'No manager’s OK reached Aria for it.'}`
    await createDecision({ business_id: bid, domain: 'money', kind: 'account_over_limit', title, subtitle: why, amount_cents: c.cents, payload: { ref: 'sale:' + c.saleId, customer_id: c.customerId }, aria_reason: why, priority: 'high', category: 'payments' })
  } catch (e) { console.error('[accounts] overrun not raised:', c.saleId, (e as Error).message) }
}
/** A sale on account was voided or refunded: what it put on the account comes off again, once. `forId` is the void or refund. */
export async function creditSale(bid: string, c: { forId: string; saleId: string; customerId: string | null; cents: number; why: string; user: string | null }): Promise<void> {
  // The customer who was charged, whoever is on the sale now.
  const charged = must(await db().from('pos_customer_transactions').select('customer_id').eq('id', idFrom('house-charge', c.saleId)).eq('business_id', bid).maybeSingle()) as { customer_id: string } | null
  const who = charged?.customer_id ?? c.customerId; if (!who) throw new Error('the sale has no customer')
  await add(bid, { id: idFrom('house-credit', c.forId), customer_id: who, type: 'credit', cents: -Math.abs(c.cents), what: c.why, sale_id: c.saleId }, c.user); await copy(bid, who)
}

export const HOW = { cash: 'cash', card: 'card', bank: 'bank transfer' } as const
export type How = keyof typeof HOW
const PAID = 'Payment received, '
/**
 * Money in for the account. Not a sale: the goods were counted as sales when they went out. Cash goes through the drawer, like a layby payment, so the count at close is right.
 */
export async function takePayment(bid: string, p: { id: string; customerId: string; cents: number; how: How; note: string | null; user: string }): Promise<number> {
  if (!isUuid(p.id) || !Number.isInteger(p.cents) || p.cents <= 0) throw new BillRefused('Type the amount you received.', 400)
  const c = await customer(bid, p.customerId); await opening(bid, c, p.user); const had = await entries(bid, c.id)
  const same = had.find(e => e.id === p.id); if (same && same.cents !== -p.cents) throw new BillRefused('This payment was already saved with another amount. Look at the account again.')
  if (!same) { const owes = balanceOf(had); if (p.cents > owes) throw new BillRefused(owes > 0 ? `They owe ${money(owes)}, so that is the most you can take.` : 'They owe nothing on this account.') }
  await add(bid, { id: p.id, customer_id: c.id, type: 'payment', cents: -p.cents, what: PAID + HOW[p.how] + (p.note ? `. ${p.note}` : ''), sale_id: null }, p.user)
  if (p.how === 'cash') once(await db().from('pos_cash_movements').insert({ id: idFrom('house-cash', p.id), business_id: bid, type: 'cash_in', amount: p.cents / 100, note: 'Account payment', created_at: new Date().toISOString() }))
  return copy(bid, c.id)
}
/** Account money that is on the card machine's own total but is not a sale. */
export const paidByCard = (rows: Array<{ amount_cents: number; description: string | null }>): number => { let n = 0; for (const r of rows) if ((r.description ?? '').startsWith(PAID + HOW.card)) n -= Number(r.amount_cents) || 0; return n }

/** Something typed by hand, always with a reason: goods charged without a sale, a credit note, or putting a mistake right. */
export async function writeByHand(bid: string, p: { id: string; customerId: string; type: 'charge' | 'credit' | 'adjustment'; cents: number; why: string; user: string }): Promise<number> {
  const why = p.why.replace(/[\u0000-\u001f]+/g, ' ').trim()
  if (!why) throw new BillRefused('Say why. It stays on the account.', 400)
  if (!isUuid(p.id) || !Number.isInteger(p.cents) || p.cents === 0 || Math.abs(p.cents) > MAX) throw new BillRefused('Type an amount.', 400)
  const c = await customer(bid, p.customerId); await opening(bid, c, p.user); const cents = p.type === 'charge' ? Math.abs(p.cents) : p.type === 'credit' ? -Math.abs(p.cents) : p.cents
  const same = (await entries(bid, c.id)).find(e => e.id === p.id); if (same && same.cents !== cents) throw new BillRefused('This line was already saved with another amount. Look at the account again.')
  await add(bid, { id: p.id, customer_id: c.id, type: p.type, cents, what: `${p.type === 'charge' ? 'Charge' : p.type === 'credit' ? 'Credit note' : 'Correction'}: ${why}`, sale_id: null }, p.user)
  return copy(bid, c.id)
}
const MAX = 10_000_000

export interface Statement { customer: { id: string; name: string; email: string | null; account_number: string | null }; days: number; standing: Standing; lines: Array<Entry & { balance: number }> }
export async function statement(bid: string, id: string, now = Date.now()): Promise<Statement> {
  const [c, rows, doc] = await Promise.all([customer(bid, id), entries(bid, id), loadAccounts(bid)]), days = doc.accounts[id]?.days ?? doc.days
  let run = 0
  return { customer: { id: c.id, name: c.name, email: c.email, account_number: c.account_number }, days, standing: standing(rows, days, now), lines: [...rows].sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id)).map(e => ({ ...e, balance: (run += e.cents) })) }
}
