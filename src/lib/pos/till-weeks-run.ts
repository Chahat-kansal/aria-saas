/** MS-WATCH (M129, M130) — the reads behind till-weeks.ts, and one quiet card a week. Reads only, apart from that card. A read that fails throws: "nothing changed" never means "nothing was read". Server only. */
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { readAll } from '@/lib/pos/read-all'
import { createDecision } from '@/lib/decisions/createDecision'
import { toAESTWallClock } from '@/lib/date-au'
import { PAST_DAYS, RECENT_DAYS, weeksFacts, type WeekAct, type WeeksAnswer, type WeekSale } from './till-weeks'

type Row = Record<string, unknown>
const DAY = 86_400_000, KINDS: Record<string, WeekAct['kind']> = { void: 'void', refund: 'refund', return: 'refund', drawer_opened: 'no_sale' }
const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null)

export async function readTillWeeks(db: SupabaseClient, bid: string, tz: string, now = new Date()): Promise<WeeksAnswer> {
  const end = now.getTime(), start = end - (RECENT_DAYS + PAST_DAYS) * DAY, weeks: Array<[string, string]> = []
  for (let a = start; a < end; a += 7 * DAY) weeks.push([new Date(a).toISOString(), new Date(Math.min(end, a + 7 * DAY)).toISOString()])
  const within = <T,>(q: (from: string, to: string, a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>) => Promise.all(weeks.map(([f, t]) => readAll<T>((a, b) => q(f, t, a, b)))).then(l => l.flat())
  const first = (actions: string[]) => db.from('pos_audit_log').select('created_at').eq('business_id', bid).in('action', actions).order('created_at', { ascending: true }).limit(1).then(r => { if (r.error) throw new Error(r.error.message); const at = (r.data as Row[] | null)?.[0]?.created_at; return at ? Date.parse(String(at)) : null })
  const [sold, lines, acts, users, v, r, n] = await Promise.all([
    within<Row>((f, t, a, b) => db.from('pos_sales').select('id, sale_number, created_at, served_by, pos_user_id, total_amount').eq('business_id', bid).eq('status', 'completed').not('is_training', 'is', true).gte('created_at', f).lt('created_at', t).order('id').range(a, b)),
    within<Row>((f, t, a, b) => db.from('pos_sale_items').select('id, sale_id, quantity, unit_price, discount_percent').eq('business_id', bid).gt('discount_percent', 0).gte('created_at', f).lt('created_at', t).order('id').range(a, b)),
    readAll<Row>((a, b) => db.from('pos_audit_log').select('id, action, created_at, pos_user_id, sale_id, amount, reason_note').eq('business_id', bid).in('action', Object.keys(KINDS)).gte('created_at', new Date(start).toISOString()).order('id').range(a, b)),
    readAll<Row>((a, b) => db.from('pos_users').select('id, name, display_name').eq('business_id', bid).order('id').range(a, b)),
    first(['void']), first(['refund', 'return']), first(['drawer_opened']),
  ])
  const names: Record<string, string> = {}, ids = new Map<string, string | null>()
  for (const u of users) { const name = text(u.display_name) ?? text(u.name); if (!name) continue; names[String(u.id)] = name; for (const w of new Set([name, text(u.name) ?? name])) ids.set(w.toLowerCase(), ids.has(w.toLowerCase()) ? null : String(u.id)) } // two people with one name: the sale does not say which
  const off = new Map<string, { off: number; pct: number }>()
  for (const l of lines) { const k = String(l.sale_id), o = off.get(k) ?? { off: 0, pct: 0 }, pct = Number(l.discount_percent) || 0; off.set(k, { off: o.off + (Number(l.unit_price) || 0) * (Number(l.quantity) || 0) * pct / 100, pct: Math.max(o.pct, pct) }) }
  const sales: WeekSale[] = sold.map(s => ({ id: String(s.id), number: text(s.sale_number), at: String(s.created_at), person: text(s.pos_user_id) ?? ids.get((text(s.served_by) ?? '').toLowerCase()) ?? null, total: Number(s.total_amount) || 0, off: Math.round((off.get(String(s.id))?.off ?? 0) * 100) / 100, pct: off.get(String(s.id))?.pct ?? 0 }))
  // Only the person the till named. The login on a shared till is not who did it.
  return weeksFacts({ now: end, sales, names, tz, since: { void: v, refund: r, no_sale: n }, acts: acts.map(a => ({ kind: KINDS[String(a.action)], at: String(a.created_at), person: text(a.pos_user_id), sale_id: text(a.sale_id), number: null, amount: a.amount === null || a.amount === undefined ? null : Number(a.amount), note: text(a.reason_note) })) })
}

export const TILL_WEEKS_KIND = 'till_weeks'
/** Mondays. The card names nobody: others can see what is waiting. It is not raised again for the same things within four weeks. */
export async function runTillWeeks(db: SupabaseClient, bid: string, tz: string, now = new Date()): Promise<{ facts: number; decisionId: string | null; skipped?: string }> {
  if (toAESTWallClock(now.toISOString(), tz).getUTCDay() !== 1) return { facts: 0, decisionId: null, skipped: 'not_monday' }
  const { facts } = await readTillWeeks(db, bid, tz, now), n = facts.length
  if (!n) return { facts: 0, decisionId: null, skipped: 'nothing_to_raise' }
  const marks = facts.map(f => createHash('sha256').update(`${bid}:${f.person ?? 'shop'}:${f.kind}`).digest('hex').slice(0, 16))
  const { data, error } = await db.from('aria_autopilot_actions').select('action_data').eq('business_id', bid).eq('kind', TILL_WEEKS_KIND).gte('created_at', new Date(now.getTime() - RECENT_DAYS * DAY).toISOString()).limit(20)
  if (error) throw new Error('[till-weeks] earlier cards not read: ' + error.message)
  const told = new Set(((data ?? []) as Array<{ action_data: { marks?: string[] } | null }>).flatMap(d => d.action_data?.marks ?? []))
  if (marks.every(m => told.has(m))) return { facts: n, decisionId: null, skipped: 'already_raised' }
  const says = 'More discounts, cancelled sales, refunds or drawer openings for every 100 sales than before. Open Reports, Cashier in the till to see the numbers and the sales behind them. There are ordinary reasons for all of these, and Aria has done nothing about it.'
  return { facts: n, decisionId: await createDecision({ business_id: bid, domain: 'money', kind: TILL_WEEKS_KIND, title: n === 1 ? 'Something at the till has changed over the last weeks' : `${n} things at the till have changed over the last weeks`, subtitle: says, aria_reason: says, payload: { marks }, priority: 'routine', category: 'security', agent_type: 'till_weeks', notify: false }) }
}
