/** MS-MONEY (M109) — the reads, the switch and the daily run of the invoice chase. Server only. No model writes or changes a word. */
import { ariaStopped } from '@/lib/aria/stop-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { toAESTWallClock } from '@/lib/date-au'
import { isAuPublicHoliday, normaliseAuState } from '@/lib/au-public-holidays'
import { publicOrigin } from '@/lib/public/site-url'
import { normalisePhone, sendSMS } from '@/lib/clicksend'
import { canSendNow, customerKey, fill, fingerprint, nextTexts, normaliseChase, owing, textProblem, textsToday, type ChaseDoc, type ChaseInvoice, type ChaseSent } from './chase'

const DOC = 'invoice_chase' as const
const change = <R>(bid: string, fn: (d: ChaseDoc) => { doc: ChaseDoc; result?: R }) => mutateDoc<ChaseDoc, R>(bid, DOC, normaliseChase, fn)
const COLS = 'id, business_id, invoice_number, status, bill_to_name, bill_to_email, customer_id, total, due_date, sent_at, signature_token, auto_reminders'
const clockOf = (now: Date, tz: string) => { const w = toAESTWallClock(now.toISOString(), tz); return { today: w.toISOString().slice(0, 10), hour: w.getUTCHours(), weekday: w.getUTCDay() } }

/** Unpaid invoices, each with the customer's own number. A customer who texted STOP has no number here. */
async function unpaid(bid: string): Promise<ChaseInvoice[]> {
  const { data, error } = await allRows(supabaseAdmin.from('invoices').select(COLS).eq('business_id', bid).in('status', ['sent', 'overdue']).order('id'))
  if (error) throw new Error('invoices read failed: ' + error.message)
  const rows = (data ?? []) as unknown as ChaseInvoice[], ids = [...new Set(rows.map(r => r.customer_id).filter((x): x is string => !!x))], phones = new Map<string, string>()
  if (ids.length) {
    const [people, stops] = await Promise.all([
      allRowsFor(ids, some => supabaseAdmin.from('customers').select('id, phone').eq('business_id', bid).in('id', some).order('id')),
      allRows(supabaseAdmin.from('sms_suppression').select('id, phone').eq('business_id', bid).order('id')),
    ])
    if (people.error) throw new Error('customers read failed: ' + people.error.message)
    if (stops.error) throw new Error('opt-outs read failed: ' + stops.error.message)
    const stopped = new Set(((stops.data ?? []) as unknown as Array<{ phone: string }>).map(s => s.phone))
    for (const p of (people.data ?? []) as Array<{ id: string; phone: string | null }>) { const n = normalisePhone(p.phone); if (n && !stopped.has(n)) phones.set(p.id, n) }
  }
  return rows.map(r => ({ ...r, total: Number(r.total) || 0, phone: (r.customer_id && phones.get(r.customer_id)) || null }))
}
async function businessOf(bid: string) {
  const { data, error } = await supabaseAdmin.from('businesses').select('name, business_state').eq('id', bid).maybeSingle()
  if (error) throw new Error('business read failed: ' + error.message)
  const b = data as { name?: string | null; business_state?: string | null } | null
  return { name: b?.name || 'your supplier', state: normaliseAuState(b?.business_state) }
}

export interface ChaseView {
  on: boolean; days: number[]; texts: string[]; /** Sent back with "turn on": proof these exact texts were on the screen. */ print: string
  /** Each text as a customer would get it. `real` = a real unpaid invoice, otherwise a made-up one. */ preview: { real: boolean; to: string; texts: string[] }
  next: Array<{ invoice_id: string; number: string; name: string; customer: string; step: number; on: string; by: 'sms' | 'email' | null; stopped: boolean }>
  stopped: string[]; sent: Record<string, ChaseSent[]>; problem: string | null
}
export async function chaseView(bid: string, draft?: { days: number[]; texts: string[] }, now = new Date()): Promise<ChaseView> {
  const [doc, invoices, b, tz] = await Promise.all([loadDoc(bid, DOC).then(r => normaliseChase(r.config)), unpaid(bid), businessOf(bid), resolveBusinessTimezone(bid)])
  const { today } = clockOf(now, tz), use = { ...doc, ...(draft ?? {}) }, next = nextTexts(use, invoices, today), real = next[0]?.invoice
  const sample: ChaseInvoice = real ?? { id: 'example', invoice_number: 'INV-0000', status: 'sent', bill_to_name: 'Sam Example', bill_to_email: null, customer_id: null, phone: null, total: 100, due_date: today, sent_at: null, signature_token: 'example', auto_reminders: true }
  return {
    on: doc.on, days: use.days, texts: use.texts, print: fingerprint(use.days, use.texts), problem: textProblem(use.days, use.texts),
    preview: { real: !!real, to: sample.bill_to_name, texts: use.texts.map(t => fill(t, sample, b.name, publicOrigin())) },
    next: next.slice(0, 50).map(n => ({ invoice_id: n.invoice.id, number: n.invoice.invoice_number, name: n.invoice.bill_to_name, customer: customerKey(n.invoice), step: n.step, on: n.on < today ? today : n.on, by: n.invoice.phone ? 'sms' : n.invoice.bill_to_email ? 'email' : null, stopped: n.why_not === 'stopped' })),
    stopped: Object.keys(doc.stopped), sent: Object.fromEntries(invoices.flatMap(i => (doc.sent[i.id] ? [[i.id, doc.sent[i.id]]] : []))),
  }
}
/** null = on. The print must be of these exact days and texts, which the screen only has after showing each one filled in. */
export async function turnOn(bid: string, days: number[], texts: string[], print: string): Promise<string | null> {
  const bad = textProblem(days, texts); if (bad) return bad
  if (print !== fingerprint(days, texts)) return 'Read each text as your customer will see it, then turn it on.'
  await change(bid, d => ({ doc: { ...d, on: true, days, texts, seen: print } })); return null
}
export const turnOff = async (bid: string) => { await change(bid, d => ({ doc: { ...d, on: false } })) }
export const stopCustomer = async (bid: string, key: string, stop: boolean, now = new Date()) => { await change(bid, d => { const stopped = { ...d.stopped }; if (stop) stopped[key] = now.toISOString(); else delete stopped[key]; return { doc: { ...d, stopped } } }) }
/** Businesses whose chase is on: the older built-in overdue emails leave their customers to it. */
export async function chasingBusinesses(): Promise<string[]> {
  const { data, error } = await supabaseAdmin.from('agent_settings').select('business_id, config').eq('agent_type', DOC).eq('config->>on', 'true').limit(1000)
  if (error) throw new Error('chase settings read failed: ' + error.message)
  return ((data ?? []) as Array<{ business_id: string; config: unknown }>).filter(r => normaliseChase(r.config).on).map(r => r.business_id)
}

async function email(to: string, subject: string, text: string, from: string): Promise<boolean> {
  const key = process.env.RESEND_API_KEY, domain = process.env.RESEND_FROM_DOMAIN; if (!key || !domain) return false
  const safe = text.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!)).replace(/(https:\/\/\S+)/g, '<a href="$1">$1</a>')
  const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: JSON.stringify({ from: `${from.replace(/[<>"\r\n]/g, ' ')} <invoices@${domain}>`, to, subject, text, html: `<p style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6">${safe}</p>` }) })
  return r.ok
}

/** One business, one day. Each text is claimed in the record before it goes, so two runs at once cannot send it twice. */
export async function chaseBusiness(bid: string, now = new Date()): Promise<{ sent: number; failed: number; quiet: boolean }> {
  const tz = await resolveBusinessTimezone(bid), c = clockOf(now, tz), b = await businessOf(bid), out = { sent: 0, failed: 0, quiet: false }
  if (!canSendNow(c.hour, c.weekday, b.state ? isAuPublicHoliday(c.today, b.state) : null)) return { ...out, quiet: true }
  const doc = normaliseChase((await loadDoc(bid, DOC)).config)
  if (await ariaStopped(bid)) return { ...out, quiet: true } // M11P3
  for (const n of textsToday(doc, await unpaid(bid), c.today)) {
    const i = n.invoice, by = i.phone ? 'sms' as const : 'email' as const
    // Paid, cancelled or moved since the list was read? Then nothing goes.
    const { data: still, error } = await supabaseAdmin.from('invoices').select(COLS).eq('id', i.id).eq('business_id', bid).maybeSingle()
    if (error) { console.error('[chase] invoice unread, not sent:', error.message); continue }
    const fresh = still ? { ...(still as unknown as ChaseInvoice), total: Number((still as { total: unknown }).total) || 0, phone: i.phone } : null
    if (!fresh || !owing(fresh, c.today)) continue
    const mark = (state: ChaseSent['state']) => (d: ChaseDoc) => ({ ...d, sent: { ...d.sent, [i.id]: [...(d.sent[i.id] ?? []).filter(s => !(s.step === n.step && s.on === c.today)), { step: n.step, on: c.today, by, state }] } })
    const { result: mine } = await change<boolean>(bid, d => d.on && !d.stopped[customerKey(i)] && !(d.sent[i.id] ?? []).some(s => s.step === n.step && (s.state !== 'failed' || s.on === c.today)) ? { doc: mark('sending')(d), result: true } : { doc: d, result: false })
    if (!mine) continue
    const text = fill(doc.texts[n.step], fresh, b.name, publicOrigin())
    const ok = await (by === 'sms' ? sendSMS(i.phone!, text, { businessId: bid, category: 'transactional' }).then(r => r.ok) : email(i.bill_to_email!, `Invoice ${i.invoice_number} from ${b.name}`, text, b.name)).catch((e: Error) => { console.error('[chase] not sent:', e.message); return false })
    await change(bid, d => ({ doc: mark(ok ? 'sent' : 'failed')(d) }))
    if (ok) out.sent++; else out.failed++
  }
  return out
}
export async function runChase(now = new Date()): Promise<Record<string, unknown>> {
  const t = { businesses: 0, sent: 0, failed: 0, quiet: 0, errors: 0 }
  for (const bid of await chasingBusinesses()) {
    t.businesses++
    try { const r = await chaseBusiness(bid, now); t.sent += r.sent; t.failed += r.failed; if (r.quiet) t.quiet++ } catch (e) { t.errors++; console.error('[chase] a business was skipped:', (e as Error).message) }
  }
  return t
}
