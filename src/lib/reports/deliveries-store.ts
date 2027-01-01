/** M267 — the sends themselves, each written down before it goes (deliveries.ts has the rules). Two agent_settings documents, no new table. Server only. */
import { randomUUID } from 'node:crypto'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { sendSMS } from '@/lib/clicksend'
import { normalisePhone } from '@/lib/phone'
import { pushToDevices } from '@/lib/push/notifyOwner'
import { makeLink } from '@/lib/staff/private-link'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { claimed, emailEvent, LINK_DAYS, MOST_TEXTS, NO_EXTRA, normaliseDeliveries, normaliseExtras, settled, textFor, textReceipt, whyFailed, type Delivery, type Extra, type Way } from './deliveries'

const change = (bid: string, f: (items: Delivery[]) => Delivery[] | null) => mutateDoc<{ items: Delivery[] }, boolean>(bid, 'report_sends', normaliseDeliveries, d => { const next = f(d.items); return next ? { doc: { items: next }, result: true } : { doc: d, result: false } }, 12)
export const loadDeliveries = async (bid: string): Promise<Delivery[]> => normaliseDeliveries((await loadDoc(bid, 'report_sends')).config).items
export const loadExtras = async (bid: string): Promise<Record<string, Extra>> => normaliseExtras((await loadDoc(bid, 'report_channels')).config).reports
export async function saveExtra(bid: string, reportId: string, e: Extra): Promise<{ extra: Extra } | { error: string }> {
  if (e.sms.length > MOST_TEXTS) return { error: `A report can go to ${MOST_TEXTS} mobiles at most.` }
  const sms: Extra['sms'] = []
  for (const s of e.sms) { const phone = normalisePhone(s.phone); if (!phone) return { error: `“${s.phone}” is not a mobile number.` }; if (!sms.some(x => x.phone === phone)) sms.push({ name: s.name.trim().slice(0, 60), phone }) }
  const extra = { push: e.push, sms }
  await mutateDoc(bid, 'report_channels', normaliseExtras, d => ({ doc: { reports: { ...d.reports, [reportId]: extra } } }))
  return { extra }
}

export interface ToSend { report_id: string; label: string; day: string }
type Sent = { ok: boolean; error?: string; ref?: string | null; note?: string | null }
/**
 * Written down, sent, then what happened. 'taken' = it was written down already, so it is not sent here. An email may go even when it could not be
 * written down (the report's own row is claimed too, and the sender drops a repeat); a text or a phone alert may not.
 */
export async function sendOnce(bid: string, r: ToSend, way: Way, to: string, send: (d: Delivery) => Promise<Sent>, go = 1): Promise<'sent' | 'failed' | 'taken' | 'not_written'> {
  const d: Delivery = { id: randomUUID(), report_id: r.report_id, label: r.label, day: r.day, way, to, state: 'sending', at: new Date().toISOString(), note: null, ref: null, checked_at: null, go }
  let written = true
  try { if (!(await change(bid, items => claimed(items, d))).result) return 'taken' } catch (e) { console.error(`[reports] ${way} not written down${way === 'email' ? '' : ', so not sent'}:`, (e as Error).message); if (way !== 'email') return 'not_written'; written = false }
  let s: Sent
  try { s = await send(d) } catch (e) { s = { ok: false, error: (e as Error).message } }
  if (written) try { await change(bid, items => settled(items, d.id, { state: s.ok ? 'sent' : 'failed', note: s.ok ? s.note ?? null : whyFailed(s.error), ref: s.ref ?? null })) } catch (e) { console.error(`[reports] what happened to ${way} ${d.id} was not written down:`, (e as Error).message) }
  return s.ok ? 'sent' : 'failed'
}

/** A report another job emailed: written on the same list afterwards, so the owner has one place to look. */
export async function noteEmail(bid: string, r: ToSend, to: string, ok: boolean): Promise<void> {
  const d: Delivery = { id: randomUUID(), report_id: r.report_id, label: r.label, day: r.day, way: 'email', to, state: ok ? 'sent' : 'failed', at: new Date().toISOString(), note: ok ? 'The email company took it.' : whyFailed(null), ref: null, checked_at: null, go: 1, elsewhere: true }
  try { await change(bid, items => claimed(items, d)) } catch (e) { console.error('[reports] email not listed:', (e as Error).message) }
}

const days = (ymd: string) => Math.floor(Date.parse(ymd + 'T00:00:00Z') / 86_400_000)
/** Signed, for one report on one day, and dead after LINK_DAYS. */
export const reportLink = (bid: string, reportId: string, day: string) => `/api/public/report/${makeLink('report', bid, reportId, days(day))}`
export function linkDay(version: number, now = Date.now()): string | null { const old = Math.floor(now / 86_400_000) - version; return old < -1 || old > LINK_DAYS ? null : new Date(version * 86_400_000).toISOString().slice(0, 10) }

const appUrl = () => process.env.NEXT_PUBLIC_APP_URL ?? 'https://ariaos.site'
const bySms = (bid: string, shop: string, r: ToSend) => async (d: Delivery): Promise<Sent> => { const x = await sendSMS(d.to, textFor(shop, r.label, appUrl() + reportLink(bid, r.report_id, r.day)), { category: 'transactional', businessId: bid }); return { ok: x.ok, error: x.error, ref: x.message_id ?? null } }
/** To the owner's own phones, never the whole team's. No figure is on the lock screen. */
const byPush = (bid: string, shop: string, r: ToSend) => async (): Promise<Sent> => {
  const { data, error } = await supabaseAdmin.from('businesses').select('user_id').eq('id', bid).maybeSingle(), owner = (data as { user_id?: string } | null)?.user_id
  if (error || !owner) return { ok: false, error: 'fetch: the owner was not read' }
  const x = await pushToDevices(bid, { title: shop, body: `Your report "${r.label}" is ready.`, url: reportLink(bid, r.report_id, r.day), tag: 'report-' + r.report_id }, owner)
  return x.status === 'sent' && x.delivered > 0 ? { ok: true, note: `Handed to ${x.delivered} ${x.delivered === 1 ? 'phone' : 'phones'}. A phone does not say when it is seen.` } : { ok: false, error: x.status === 'not_configured' ? 'not configured' : 'no phone' }
}
export const OWN_PHONES = 'Your phones'
/** The ways the owner picked for this report. Nothing picked, nothing read twice, nothing sent. */
export async function sendExtras(bid: string, shop: string, r: ToSend): Promise<void> {
  let e: Extra
  try { e = (await loadExtras(bid))[r.report_id] ?? NO_EXTRA } catch (err) { console.error('[reports] the picked ways were not read, nothing extra sent:', (err as Error).message); return }
  if (e.push) await sendOnce(bid, r, 'push', OWN_PHONES, byPush(bid, shop, r))
  for (const s of e.sms) await sendOnce(bid, r, 'sms', s.phone, bySms(bid, shop, r))
}

/** Sent again by a person. The next number is claimed the same way, so two taps are one send. */
export async function sendAgain(bid: string, id: string, shop: string, email: (d: Delivery, once: string) => Promise<Sent>): Promise<{ ok: true } | { error: string; status: number }> {
  const items = await loadDeliveries(bid), d = items.find(x => x.id === id)
  if (!d) return { error: 'That send is no longer on the list.', status: 404 }
  if (d.elsewhere) return { error: 'This one is made in Ask Aria or Team. Send it again from there.', status: 409 }
  const later = items.find(x => x.report_id === d.report_id && x.day === d.day && x.way === d.way && x.to === d.to && x.go > d.go)
  if (later) return { error: 'It has already been sent again. Look at the newer line.', status: 409 }
  if (d.state === 'sending' && Date.now() - Date.parse(d.at) < 15 * 60_000) return { error: 'It is still being sent. Give it a few minutes.', status: 409 }
  const r = { report_id: d.report_id, label: d.label, day: d.day }, go = d.go + 1
  const how = d.way === 'sms' ? bySms(bid, shop, r) : d.way === 'push' ? byPush(bid, shop, r) : (n: Delivery) => email(n, `report-again/${d.report_id}/${d.day}/${go}/${d.to}`)
  const x = await sendOnce(bid, r, d.way, d.to, how, go)
  return x === 'sent' ? { ok: true } : x === 'taken' ? { error: 'It is already being sent again.', status: 409 } : x === 'not_written' ? { error: 'It could not be written down, so it was not sent. Try again.', status: 500 } : { error: 'It did not go. The reason is on the new line.', status: 502 }
}

/** Ask the senders about what has gone and is not settled: at most 20, none asked twice within five minutes. */
export async function checkArrivals(bid: string): Promise<Delivery[]> {
  const items = await loadDeliveries(bid), now = Date.now(), due = items.filter(d => d.state === 'sent' && d.ref && d.way !== 'push' && now - Date.parse(d.at) < 7 * 86_400_000 && (!d.checked_at || now - Date.parse(d.checked_at) > 5 * 60_000)).slice(0, 20)
  if (!due.length) return items
  const ask = async (url: string, auth: string) => { const r = await fetch(url, { headers: { Authorization: auth }, signal: AbortSignal.timeout(8000) }); return r.ok ? await r.json() as Record<string, unknown> : null }
  const found = await Promise.all(due.map(async d => {
    try {
      if (d.way === 'email') { const k = process.env.RESEND_API_KEY; return { d, x: k ? emailEvent((await ask(`https://api.resend.com/emails/${encodeURIComponent(d.ref!)}`, `Bearer ${k}`))?.last_event) : null } }
      const u = process.env.CLICKSEND_USERNAME, k = process.env.CLICKSEND_API_KEY
      return { d, x: u && k ? textReceipt((await ask(`https://rest.clicksend.com/v3/sms/receipts/${encodeURIComponent(d.ref!)}`, 'Basic ' + Buffer.from(u + ':' + k).toString('base64')))?.data) : null }
    } catch { return { d, x: null } }
  }))
  const at = new Date().toISOString()
  try { await change(bid, list => found.reduce((l, f) => settled(l, f.d.id, { ...(f.x ?? {}), checked_at: at }), list)) } catch (e) { console.error('[reports] arrivals not written down:', (e as Error).message) }
  return loadDeliveries(bid)
}
