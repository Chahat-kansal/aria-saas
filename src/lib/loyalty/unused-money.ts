/**
 * MS-NOTICE (M30) — money customers paid ahead and have not spent: prepaid balances and gift cards. How much, how old, whose.
 *
 * It is the customers' money. Nothing here calls it income, takes it back, sets an end date or changes a balance: this file only reads.
 * The one thing it makes is a draft text that reminds people to use it, which goes through the ordinary campaign list: agreed to texts,
 * not opted out, and nothing sent until the owner has seen the number and pressed Send (api/marketing/campaigns/[id]/send).
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { chunks } from '@/lib/marketing/reach'

type Row = Record<string, unknown>
export const REMINDER = 'You still have money here'
export const REMINDER_TEXT = '{business_name}: you still have {balance} to spend with us. It is your money, and it is here whenever you want to use it.'
const cents = (v: unknown) => Math.round((Number(v) || 0) * 100)

export interface Held { id: string; kind: 'prepaid' | 'gift_card'; /** The till customer, when one is known. */ customer_id: string | null; name: string | null; /** Last four of a gift card's code. */ ends: string | null; cents: number; /** When the oldest unspent part was paid in. null = not recorded. */ since: string | null; last_used: string | null; /** A gift card whose printed date has passed: the till refuses it, and the money is still theirs. */ past_date: boolean }

/** Money is spent oldest first, so what is left is the newest money paid in. Returns when the oldest of that came in; null when the ledger does not explain the balance. Pure. */
export function oldestUnspent(left: number, paidIn: Array<{ at: string; cents: number }>): string | null {
  let need = left
  for (const p of [...paidIn].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) { need -= p.cents; if (need <= 0) return p.at }
  return null
}
export interface Ages { label: string; cents: number; count: number }
/** Pure. */
export function byAge(all: Held[], now: number): Ages[] {
  const days = (h: Held) => (h.since ? (now - Date.parse(h.since)) / 86400_000 : null)
  const bands: Array<[string, (d: number | null) => boolean]> = [['Under 3 months', d => d !== null && d < 91], ['3 to 12 months', d => d !== null && d >= 91 && d < 365], ['Over a year', d => d !== null && d >= 365], ['Date not recorded', d => d === null]]
  return bands.map(([label, is]) => { const hit = all.filter(h => is(days(h))); return { label, cents: hit.reduce((n, h) => n + h.cents, 0), count: hit.length } }).filter(b => b.count)
}

const must = <T,>(r: { data: T[] | null; error: { message: string } | null }, what: string): T[] => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data ?? [] }
/** Throws when something cannot be read: part of a total must never look like all of it. */
export async function unusedMoney(businessId: string, today: string): Promise<Held[]> {
  const [accounts, cards] = await Promise.all([
    allRows(supabaseAdmin.from('loyalty_preload_accounts').select('id, customer_id, balance').eq('business_id', businessId).gt('balance', 0).order('id')),
    allRows(supabaseAdmin.from('pos_gift_cards').select('id, code, balance, recipient_name, customer_id, issued_at, created_at, last_used_at, expires_at, voided_at, is_active').eq('business_id', businessId).gt('balance', 0).order('id')),
  ])
  const held = must(accounts, 'prepaid balances') as unknown as Row[], live = (must(cards, 'gift cards') as unknown as Row[]).filter(c => c.is_active !== false && !c.voided_at)
  const ids = [...new Set([...held, ...live].map(r => r.customer_id).filter(Boolean).map(String))]
  const [people, ledger, topups] = await Promise.all([
    allRowsFor(ids, some => supabaseAdmin.from('pos_customers').select('id, name').eq('business_id', businessId).in('id', some).order('id')),
    allRowsFor(held.map(h => String(h.customer_id)), some => supabaseAdmin.from('loyalty_preload_ledger').select('id, customer_id, entry_type, amount, created_at').eq('business_id', businessId).in('customer_id', some).order('id')),
    allRowsFor(live.map(c => String(c.id)), some => supabaseAdmin.from('gift_card_transactions').select('id, gift_card_id, type, amount, created_at').eq('business_id', businessId).in('type', ['issue', 'topup']).in('gift_card_id', some).order('id')),
  ])
  const names = new Map((must(people, 'customers') as unknown as Row[]).map(p => [String(p.id), (p.name as string) || null])), moves = must(ledger, 'prepaid history') as unknown as Row[], paid = must(topups, 'gift card history') as unknown as Row[]
  const last = (rows: Row[]) => rows.map(r => String(r.created_at)).sort((a, b) => Date.parse(a) - Date.parse(b)).at(-1) ?? null
  return [
    ...held.map((h): Held => { const mine = moves.filter(m => m.customer_id === h.customer_id), left = cents(h.balance); return {
      id: String(h.id), kind: 'prepaid', customer_id: String(h.customer_id), name: names.get(String(h.customer_id)) ?? null, ends: null, cents: left, past_date: false, last_used: last(mine.filter(m => m.entry_type === 'spend')),
      since: oldestUnspent(left, mine.filter(m => ['load', 'bonus'].includes(String(m.entry_type))).map(m => ({ at: String(m.created_at), cents: Math.abs(cents(m.amount)) }))),
    } }),
    ...live.map((c): Held => { const ins = paid.filter(t => t.gift_card_id === c.id).map(t => ({ at: String(t.created_at), cents: Math.abs(cents(t.amount)) })), left = cents(c.balance), made = (c.issued_at ?? c.created_at) as string | null; return {
      id: String(c.id), kind: 'gift_card', customer_id: c.customer_id ? String(c.customer_id) : null, name: (c.recipient_name as string) || (c.customer_id ? names.get(String(c.customer_id)) ?? null : null), ends: String(c.code ?? '').slice(-4) || null, cents: left,
      since: oldestUnspent(left, ins) ?? made ?? null, last_used: (c.last_used_at as string) ?? null, past_date: !!c.expires_at && String(c.expires_at).slice(0, 10) < today,
    } }),
  ].sort((a, b) => b.cents - a.cents || a.id.localeCompare(b.id))
}

/** What each of these customers can still spend, right now: prepaid money, and any usable gift card in their name. Used at the moment of sending, so nobody is told an old figure. */
export async function spendableNow(businessId: string, customerIds: string[], today: string): Promise<Map<string, number>> {
  const out = new Map<string, number>(), want = new Set(customerIds)
  if (!want.size) return out
  for (const h of await unusedMoney(businessId, today)) if (h.customer_id && want.has(h.customer_id) && !h.past_date) out.set(h.customer_id, (out.get(h.customer_id) ?? 0) + h.cents)
  return out
}

export interface Draft { id: string; message: string; sent: boolean; at: string }
export async function lastReminder(businessId: string): Promise<Draft | null> {
  const { data, error } = await supabaseAdmin.from('campaigns').select('id, message, status, sent_at, created_at').eq('business_id', businessId).eq('name', REMINDER).order('created_at', { ascending: false }).limit(1).maybeSingle()
  if (error) throw new Error('the last reminder: ' + error.message)
  const c = data as Row | null
  return c ? { id: String(c.id), message: String(c.message ?? ''), sent: !!c.sent_at || c.status !== 'scheduled', at: String(c.sent_at ?? c.created_at) } : null
}
/** One waiting draft at a time: asking again changes the words and the people of the one that is there. Nothing is sent from here. */
export async function draftReminder(businessId: string, message: string, today: string): Promise<{ id: string; people: number } | { error: string }> {
  const people = [...new Set((await unusedMoney(businessId, today)).filter(h => h.customer_id && !h.past_date).map(h => h.customer_id!))]
  if (!people.length) return { error: 'None of this money is tied to a customer we have on file, so there is nobody to text.' }
  const had = await lastReminder(businessId), row = { message, target_type: 'manual', aria_rationale: 'Customers with money they have not spent yet' }
  const { data, error } = had && !had.sent
    ? await supabaseAdmin.from('campaigns').update({ ...row, scheduled_at: null, recipients_count: null }).eq('id', had.id).eq('business_id', businessId).eq('status', 'scheduled').is('sent_at', null).select('id').maybeSingle()
    : await supabaseAdmin.from('campaigns').insert({ ...row, business_id: businessId, name: REMINDER, type: 'promotion', channel: 'sms', status: 'scheduled', aria_generated: true }).select('id').maybeSingle()
  if (error || !data) return { error: 'The draft was not saved. Try again.' }
  const id = String((data as Row).id)
  for (const some of chunks(people)) {
    const { error: e } = await supabaseAdmin.from('campaign_recipients').upsert(some.map(c => ({ campaign_id: id, customer_id: c, business_id: businessId, channel: 'sms', status: 'pending' })), { onConflict: 'campaign_id,customer_id' })
    if (e) { console.error('[unused-money] people not saved:', e.message); return { error: 'The draft was saved without all of its people. Press it again.' } }
  }
  return { id, people: people.length }
}
