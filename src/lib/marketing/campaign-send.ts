/**
 * REACH-1 / SCHEDULED-SEND-1 — a campaign's people, written down and then texted. Used by the Send button and by the five-minute job that sends
 * a campaign at the time its owner chose. The job never picks people: it texts those who were written down when the owner approved the number.
 */
import { noted } from '@/lib/db/saved'
import { sendSMS } from '@/lib/clicksend'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { chunks, firstName, smsAudience, stopsAll, textMany, type LeftOut, type Person } from './reach'
import { LATE_MS } from './campaign-status'
import { businessToday } from '@/lib/date-au'
import { readStop, stoppedShops } from '@/lib/aria/stop-all'

export type Campaign = Record<string, unknown> & { id: string; business_id: string }
export type Shop = Record<string, unknown>
export const sayFor = (c: Campaign, b: Shop) => (p: Person) => {
  const vars: Record<string, string> = {
    first_name: firstName(p.name), business_name: (b.name as string) ?? '', days_since_visit: String(p.days_since_visit ?? ''),
    total_spend: `$${Number(p.total_spent ?? 0).toFixed(2)}`, visit_count: String(p.visit_count ?? 0),
    google_url: (b.google_business_url as string) ?? '', offer: '$10 off', balance: p.balance_cents ? 'A$' + (p.balance_cents / 100).toFixed(2) : '',
  }
  return String(c.message ?? '').replace(/\{(\w+)\}/g, (_, key) => vars[key] ?? '')
}
/** M30 — a text that says {balance} goes only to people who have one, with the figure as it is now. Throws when it cannot be read: a wrong amount is never sent. */
async function withBalance<A extends { people: Person[]; left_out: LeftOut }>(c: Campaign, a: A): Promise<A> {
  if (!/\{balance\}/.test(String(c.message ?? ''))) return a
  const { spendableNow } = await import('@/lib/loyalty/unused-money')
  const has = await spendableNow(c.business_id, a.people.map(p => p.id), businessToday()), people = a.people.flatMap(p => (has.get(p.id) ? [{ ...p, balance_cents: has.get(p.id) }] : []))
  return { ...a, people, left_out: { ...a.left_out, no_balance: a.people.length - people.length } }
}
/** Who this campaign would reach now. `picked` = the hand-picked list, when it is one. */
export async function peopleFor(c: Campaign): Promise<{ people: Person[]; left_out: LeftOut; picked: string[] | null }> {
  let picked: string[] | null = null
  if (c.target_type === 'manual') {
    const { data, error } = await allRows(supabaseAdmin.from('campaign_recipients').select('customer_id').eq('campaign_id', c.id).order('id'))
    if (error) throw new Error('The chosen customers could not be read: ' + error.message)
    picked = (data ?? []).map(p => p.customer_id as string)
  }
  const a = await withBalance(c, await smsAudience(c.business_id, {
    ids: picked ?? undefined,
    segment: c.target_type === 'segment' && c.target_segment ? c.target_segment as string : undefined,
    tag: c.target_type === 'tag' && c.target_tag ? c.target_tag as string : undefined,
  }))
  return { ...a, picked }
}
/** Writes everyone down. Only for a campaign that has never sent: it puts a row back to waiting whatever it said. Returns what went wrong, or null. */
export async function writeDown(c: Campaign, people: Person[]): Promise<string | null> {
  // Anyone written down before and not on today's list is out.
  const old = await allRows(supabaseAdmin.from('campaign_recipients').select('customer_id').eq('campaign_id', c.id).eq('status', 'pending').order('id'))
  if (old.error) return old.error.message
  const on = new Set(people.map(p => p.id)), dropped = (old.data ?? []).map(r => r.customer_id as string).filter(id => !on.has(id))
  for (const some of chunks(dropped, 100)) {
    const { error } = await supabaseAdmin.from('campaign_recipients').update({ status: 'failed', error_message: 'not_eligible' }).eq('campaign_id', c.id).in('customer_id', some)
    if (error) return error.message
  }
  for (const some of chunks(people)) {
    const { error } = await supabaseAdmin.from('campaign_recipients').upsert(some.map(p => ({
      campaign_id: c.id, customer_id: p.id, business_id: c.business_id, channel: (c.channel as string) ?? 'sms', status: 'pending', error_message: null,
    })), { onConflict: 'campaign_id,customer_id' })
    if (error) return error.message
  }
  return null
}
const waitingFor = (id: string) => allRows(supabaseAdmin.from('campaign_recipients').select('id, customer_id').eq('campaign_id', id).eq('status', 'pending').is('error_message', null).order('id'))
export async function waitingCount(id: string): Promise<number> {
  const { data, error } = await waitingFor(id)
  if (error) throw new Error(error.message)
  return (data ?? []).length
}
export interface SendResult { ok: true; sent: number; failed: number; left: number; more: boolean; stopped: boolean; total: number; /** M11P3 — the owner pressed Stop everything while it was sending. */ stopped_by_you?: boolean }
/** Texts everyone written down who has not been texted. Consent and opt-outs are read again now. */
export async function runCampaign(c: Campaign, b: Shop, until: number): Promise<SendResult> {
  const bid = c.business_id, say = sayFor(c, b)
  // error_message 'sending' = being texted now. A row left like that by a crash is not texted again: it may have gone out.
  const { data: waiting, error: waitErr } = await waitingFor(c.id)
  if (waitErr) throw new Error(waitErr.message)
  const rows = (waiting ?? []) as Array<{ id: string; customer_id: string }>
  const now = new Map((rows.length ? (await withBalance(c, await smsAudience(bid, { ids: rows.map(r => r.customer_id) }))).people : []).map(p => [p.id, p]))
  const mark = async (id: string, v: { status: string; error_message: string | null; sent_at?: string }) => noted(await supabaseAdmin.from('campaign_recipients').update(v).eq('id', id), 'campaign_recipients update')

  // M11P3 — "Stop everything" pressed while texts are going holds the rest. Looked at every three seconds. Pressed before this send began, it does
  // not stop a send a person starts themselves; the five-minute job asks before it starts one.
  const began = new Date().toISOString(); let looked = Date.now(), halted = false
  const stoppedNow = async () => {
    if (halted || Date.now() - looked < 3_000) return halted
    looked = Date.now()
    try { const s = await readStop(bid); halted = s.stopped_at !== null && s.stopped_at > began } catch (e) { console.error('[campaigns/send] stop not read, so held:', (e as Error).message); halted = true }
    return halted
  }
  const run = await textMany(rows, async row => {
    if (await stoppedNow()) return 'stop'
    const { data: mine, error: claimErr } = await supabaseAdmin.from('campaign_recipients').update({ error_message: 'sending' }).eq('id', row.id).eq('status', 'pending').is('error_message', null).select('id')
    if (claimErr) { console.error('[campaigns/send] could not mark a person, so stopped before texting them:', claimErr.message); return 'stop' }
    if (!mine?.length) return 'skip'
    const p = now.get(row.customer_id)
    if (!p) { await mark(row.id, { status: 'failed', error_message: 'not_eligible' }); return 'failed' }
    const r = await sendSMS(p.phone, say(p), { category: 'marketing', businessId: bid, customerId: p.id })
    if (stopsAll(r.error)) { await mark(row.id, { status: 'pending', error_message: null }); return 'stop' }
    await mark(row.id, r.ok ? { status: 'sent', error_message: null, sent_at: new Date().toISOString() } : { status: 'failed', error_message: (r.error ?? 'sms_error').slice(0, 200) })
    return r.ok ? 'sent' : 'failed'
  }, until)

  const count = async (status: string) => {
    const { count: n, error } = await supabaseAdmin.from('campaign_recipients').select('id', { count: 'exact', head: true }).eq('campaign_id', c.id).eq('status', status)
    if (error) console.error('[campaigns/send] sent, but not counted:', error.message)
    return n ?? 0
  }
  const [sentAll, failedAll] = await Promise.all([count('sent'), count('failed')])
  const { error: doneErr } = await supabaseAdmin.from('campaigns').update({
    sent_count: sentAll, failed_count: failedAll,
    // The five-minute job leaves a stopped one alone until someone carries on, or it would knock every five minutes.
    error: run.stopped && !halted ? 'text_account_refused' : null,
    ...(run.left ? {} : { status: 'completed', sent_at_final: new Date().toISOString(), completed_at: new Date().toISOString() }),
  }).eq('id', c.id)
  if (doneErr) console.error('[campaigns/send] sent, but the result was not saved:', doneErr.message)

  return { ok: true, sent: run.sent, failed: run.failed, left: run.left, more: run.left > 0 && !run.stopped, stopped: run.stopped, total: sentAll + failedAll + run.left, ...(halted ? { stopped_by_you: true } : {}) }
}


/** The five-minute job. Only campaigns whose number was approved (recipients_count), whose time has come, and not more than a day late. */
export async function sendDueCampaigns(until: number, now = Date.now()): Promise<{ started: number; sent: number; left: number; errors: string[] }> {
  const out = { started: 0, sent: 0, left: 0, errors: [] as string[] }, from = new Date(now - LATE_MS).toISOString(), to = new Date(now).toISOString()
  const [due, going] = await Promise.all([
    supabaseAdmin.from('campaigns').select('*').eq('status', 'scheduled').is('sent_at', null).not('recipients_count', 'is', null).gte('scheduled_at', from).lte('scheduled_at', to).order('scheduled_at').limit(100),
    supabaseAdmin.from('campaigns').select('*').eq('status', 'active').is('error', null).is('completed_at', null).not('scheduled_at', 'is', null).gte('sent_at', from).order('sent_at').limit(100),
  ])
  if (due.error || going.error) throw new Error('campaigns that are due could not be read: ' + (due.error ?? going.error)!.message)
  const ready = [...(going.data ?? []), ...(due.data ?? [])] as Campaign[], halted = await stoppedShops(ready.map(c => c.business_id))
  for (const c of ready) {
    if (Date.now() >= until) break
    if (halted.has(c.business_id)) continue // M11P3 — it waits
    try {
      if (c.status === 'scheduled') {
        const { data: mine, error } = await supabaseAdmin.from('campaigns').update({ status: 'active', sent_at: new Date().toISOString() }).eq('id', c.id).eq('status', 'scheduled').is('sent_at', null).not('recipients_count', 'is', null).select('id')
        if (error) throw new Error(error.message)
        if (!mine?.length) continue
        out.started++
      }
      const { data: shop, error: shopErr } = await supabaseAdmin.from('businesses').select('*').eq('id', c.business_id).maybeSingle()
      if (shopErr || !shop) throw new Error(shopErr?.message ?? 'the business is gone')
      const r = await runCampaign(c, shop as Shop, until)
      out.sent += r.sent; out.left += r.left
      if (r.stopped) out.errors.push(`${c.id}: the text account refused`)
    } catch (e) { console.error('[campaigns-due]', c.id, (e as Error).message); out.errors.push(`${c.id}: ${(e as Error).message}`) }
  }
  return out
}
