/**
 * REACH-1 — who a marketing text goes to, and sending it to all of them.
 *
 * Four senders each picked people their own way and stopped at 200, 500 or 1,000. They also sent one at a time inside a 60-second limit, so a long
 * list stopped partway with no way to go on. Now: one list (agreed to texts, not opted out, a mobile number, one text per number), the count is shown
 * first and must come back with the send, people are written down before the first text, and a long list carries on where it stopped.
 */
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { toE164AU } from '@/lib/phone'
import { CLICKSEND_RATE_AUD_CENTS } from '@/lib/clicksend'
import { smsParts, withStop } from './sms-parts'

export interface Person { id: string; name: string | null; phone: string; days_since_visit: number | null; total_spent: number | null; visit_count: number | null; /** M30 — what they can still spend, only on a text that says it. */ balance_cents?: number }
export interface LeftOut { no_consent: number; opted_out: number; no_mobile: number; same_number: number; asked_lately?: number; no_balance?: number }
/** `ids` alone, or any of the others. */
export interface Pick { segment?: string; tag?: string; ids?: string[]; lastVisitBefore?: string; createdSince?: string }
type Row = Omit<Person, 'phone'> & { phone: string | null; sms_consent: boolean | null; marketing_consent: boolean | null }

/** Pure. Order kept. */
export function choose(rows: Row[], optedOut: Set<string>): { people: Person[]; left_out: LeftOut } {
  const left_out: LeftOut = { no_consent: 0, opted_out: 0, no_mobile: 0, same_number: 0 }, people: Person[] = [], seen = new Set<string>()
  for (const r of rows) {
    const phone = toE164AU(r.phone)
    if (!phone || !/^\+61[45]/.test(phone)) left_out.no_mobile++
    else if (r.sms_consent !== true || r.marketing_consent !== true) left_out.no_consent++
    else if (optedOut.has(phone)) left_out.opted_out++
    else if (seen.has(phone)) left_out.same_number++
    else { seen.add(phone); people.push({ id: r.id, name: r.name, phone, days_since_visit: r.days_since_visit, total_spent: r.total_spent, visit_count: r.visit_count }) }
  }
  return { people, left_out }
}
/** Throws when something cannot be read: "nobody opted out" must never mean "the list was not read". */
export async function smsAudience(bid: string, pick: Pick): Promise<{ people: Person[]; left_out: LeftOut }> {
  const COLS = 'id,name,phone,days_since_visit,total_spent,visit_count,sms_consent,marketing_consent'
  let q = supabaseAdmin.from('pos_customers').select(COLS).eq('business_id', bid).is('deleted_at', null).is('merged_into', null)
  if (pick.segment) q = q.eq('segment', pick.segment)
  if (pick.tag) q = q.contains('tags', [pick.tag])
  if (pick.lastVisitBefore) q = q.lt('last_visit', pick.lastVisitBefore)
  if (pick.createdSince) q = q.gte('created_at', pick.createdSince)
  const [rows, out] = await Promise.all([
    pick.ids
      ? allRowsFor(pick.ids, some => supabaseAdmin.from('pos_customers').select(COLS).eq('business_id', bid).is('deleted_at', null).is('merged_into', null).in('id', some).order('id'))
      : allRows(q.order('id')),
    allRows(supabaseAdmin.from('sms_suppression').select('phone').eq('business_id', bid).order('id')),
  ])
  if (rows.error) throw new Error('The customers could not be read: ' + rows.error.message)
  if (out.error) throw new Error('The opt-out list could not be read: ' + out.error.message)
  const all = ((rows.data ?? []) as unknown as Row[]).sort((a, b) => (a.id < b.id ? -1 : 1))
  return choose(all, new Set((out.data ?? []).map(o => String((o as { phone: string }).phone))))
}

export const smsConnected = () => !!(process.env.CLICKSEND_USERNAME && process.env.CLICKSEND_API_KEY)
/** What the owner sees before anything goes. */
export function previewOf(people: Person[], left_out: LeftOut, text: (p: Person) => string) {
  const texts = people.reduce((n, p) => n + smsParts(withStop(text(p))), 0)
  return NextResponse.json({ preview: true, count: people.length, left_out, texts, cost_cents: texts * CLICKSEND_RATE_AUD_CENTS, rate_cents: CLICKSEND_RATE_AUD_CENTS, connected: smsConnected(), sample: people[0] ? withStop(text(people[0])) : null })
}
/** Nothing goes out unless the number the owner saw is the number it would reach. */
export function notConfirmed(confirm: unknown, count: number): NextResponse | null {
  if (!count) return NextResponse.json({ error: 'Nobody here has agreed to texts and has a mobile number, so nothing was sent', sent: 0 }, { status: 400 })
  if (!smsConnected()) return NextResponse.json({ error: 'SMS is not connected yet, so nothing was sent', not_configured: true, sent: 0 }, { status: 400 })
  if (Number(confirm) === count) return null
  return NextResponse.json({ error: confirm == null ? `This would text ${count} people. Check the number first, then send` : `The list changed: it is now ${count} people. Check it, then send again`, needs_count: true, count, sent: 0 }, { status: 409 })
}

export type One = 'sent' | 'failed' | 'skip' | 'stop'
/** No credit, no account, or a login the text service refuses: the next person would fail too. Stop, and keep them for later. */
export const stopsAll = (error?: string) => /INSUFFICIENT_CREDIT|SMS not configured|envelope error/i.test(error ?? '')
export const SEND_MS = 240_000
/** Five at a time, in order, until done, out of time, or stopped. `reached` = how many of the list were taken, always the first ones. */
export async function textMany<T>(items: T[], one: (t: T) => Promise<One>, until: number): Promise<{ sent: number; failed: number; reached: number; left: number; stopped: boolean }> {
  let at = 0, sent = 0, failed = 0, stopped = false
  const back: number[] = []
  const worker = async () => {
    while (at < items.length && !stopped && Date.now() < until) {
      const mine = at++
      let r: One
      try { r = await one(items[mine]) } catch (e) { console.error('[reach] one text failed:', (e as Error).message); r = 'failed' }
      if (r === 'sent') sent++
      else if (r === 'failed') failed++
      else if (r === 'stop') { stopped = true; back.push(mine) }
    }
  }
  await Promise.all(Array.from({ length: Math.min(5, items.length) }, worker))
  return { sent, failed, reached: at, left: items.length - at + back.length, stopped }
}
export const firstName = (n: string | null, none = '') => String(n ?? '').trim().split(/\s+/)[0] || none
export const chunks = <T>(a: T[], n = 500): T[][] => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n))
