/**
 * TEAM-3 — early pay, stored and read. One document per business (agent_settings, agent_type 'early_pay', through the shared
 * compare-and-swap writer): the owner's settings, and every request with the authorisation the person signed word for word and,
 * if they withdrew it, when. A withdrawal belongs to the request it was made for. What has come off a pay is NOT stored here: it is read from approved pay runs, so the two can
 * never disagree. Server only. Every read checks its error (RULE 7).
 */
import { dollars } from './dollars'
import { allRows } from '@/lib/pos/read-all'
import { createHash, randomUUID } from 'node:crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getRevenueForWindow } from '@/lib/aria/revenue-snapshot'
import { taxByPeriod, type EarnedShift } from './early-pay-tax'
import { readHr } from './person-hr'
import { venueToday } from './schedule-week'
import { loadCheckedDays } from './timesheet-check-load'
import { payoutConnected, requestPayout } from './pay-connect'
import type { EarlyOwed } from './pay-extras'
import { authorisationText, availability, cashEffect, DEFAULT_SETTINGS, normaliseEarlyPay, owing, tipShare, type EarlyPayDoc, type EarlyPayRequest, type EarlyPaySettings } from './early-pay'

const LOOK_BACK_DAYS = 35
export const loadEarlyPay = async (businessId: string): Promise<EarlyPayDoc> => normaliseEarlyPay((await loadDoc(businessId, 'early_pay')).config)

interface RunRow { status: string; pay_frequency?: string | null; period_end: string; line_items: unknown }
async function recentRuns(businessId: string, since: string): Promise<RunRow[]> {
  const { data, error } = await supabaseAdmin.from('payroll_runs').select('status,pay_frequency,period_end,line_items').eq('business_id', businessId).gte('period_end', since)
  if (error) throw new Error('payroll_runs read failed: ' + error.message)
  return (data ?? []) as RunRow[]
}
const linesOf = (r: RunRow) => (Array.isArray(r.line_items) ? r.line_items : []) as Array<{ timesheet_ids?: string[]; early_pay?: Array<{ id: string; cents: number }> }>

/** Cents already taken off APPROVED pay runs, per early-pay request. */
export async function recoveredById(businessId: string): Promise<Record<string, number>> {
  const { data, error } = await supabaseAdmin.from('payroll_runs').select('status,period_end,line_items').eq('business_id', businessId).eq('status', 'approved')
  if (error) throw new Error('payroll_runs read failed: ' + error.message)
  const out: Record<string, number> = {}
  for (const r of (data ?? []) as RunRow[]) for (const l of linesOf(r)) for (const e of l.early_pay ?? []) out[e.id] = (out[e.id] ?? 0) + (Number(e.cents) || 0)
  return out
}

/** For the pay run: what each person still has to come off, skipping anyone who has withdrawn their authorisation. */
export async function owedByStaff(businessId: string): Promise<Map<string, EarlyOwed[]>> {
  const doc = await loadEarlyPay(businessId), out = new Map<string, EarlyOwed[]>()
  if (!doc.requests.some(r => r.status === 'paid')) return out
  for (const r of owing(doc.requests, await recoveredById(businessId))) {
    if (r.withdrawn_on) continue
    out.set(r.staff_member_id, [...(out.get(r.staff_member_id) ?? []), { id: r.id, cents: r.owing_cents, paid_on: (r.paid_at ?? r.asked_at).slice(0, 10) }])
  }
  return out
}

interface Person { id: string; first_name: string; last_name: string; status: string | null; end_date: string | null; date_of_birth: string | null; pay_frequency: string | null; tax_free_threshold: boolean | null; custom_fields: unknown; bank_bsb: string | null; bank_account: string | null; bank_account_number: string | null }
const PERSON = 'id,first_name,last_name,status,end_date,date_of_birth,pay_frequency,tax_free_threshold,custom_fields,bank_bsb,bank_account,bank_account_number'
const isActive = (p: Person) => (p.status === 'active' || p.status === 'probation') && !p.end_date
const outFor = (doc: EarlyPayDoc, staffId: string, recovered: Record<string, number>) =>
  doc.requests.filter(r => r.staff_member_id === staffId && (r.status === 'waiting' || r.status === 'approved')).reduce((s, r) => s + r.amount_cents, 0)
  + owing(doc.requests.filter(r => r.staff_member_id === staffId), recovered).reduce((s, r) => s + r.owing_cents, 0)

const withdrawnOut = (doc: EarlyPayDoc, staffId: string, recovered: Record<string, number>) => owing(doc.requests, recovered).filter(r => r.staff_member_id === staffId && r.withdrawn_on).reduce((s, r) => s + r.owing_cents, 0)
/** What the staff app says: an unsorted withdrawal first, else whether the last thing they signed was withdrawn. */
const lastWithdrawal = (doc: EarlyPayDoc, staffId: string, recovered: Record<string, number>) => { const mine = doc.requests.filter(r => r.staff_member_id === staffId); return owing(mine, recovered).find(r => r.withdrawn_on)?.withdrawn_on ?? mine.at(-1)?.withdrawn_on ?? null }

/**
 * Before a pay run is approved: is every early-pay amount on it still allowed to come off? A run is worked out first and
 * approved later; in between, the person may have withdrawn, or another run may have taken it. A sentence to refuse, or null.
 */
export async function earlyPayStillGood(businessId: string, lineItems: unknown): Promise<string | null> {
  const want: Record<string, number> = {}
  for (const l of (Array.isArray(lineItems) ? lineItems : []) as Array<{ early_pay?: Array<{ id: string; cents: number }> }>) for (const e of l.early_pay ?? []) want[e.id] = (want[e.id] ?? 0) + (Number(e.cents) || 0)
  if (!Object.keys(want).length) return null
  const [doc, recovered] = await Promise.all([loadEarlyPay(businessId), recoveredById(businessId)]), open = new Map(owing(doc.requests, recovered).map(r => [r.id, r]))
  for (const [id, cents] of Object.entries(want)) {
    const r = open.get(id), name = doc.requests.find(q => q.id === id)?.name ?? 'Someone'
    if (r?.withdrawn_on) return `${name} withdrew their agreement after this pay run was made, so their early pay cannot be taken off it. Make the pay run again, then approve that one.`
    if (!r || r.owing_cents < cents) return `The early pay on ${name}’s line has already been sorted out or taken off another pay. Make the pay run again, then approve that one.`
  }
  return null
}

/** Finished hours not yet in an approved pay run, priced by the award engine. earned_cents null = a shift could not be priced. */
export async function earnedFor(businessId: string, staffId: string, now: Date): Promise<{ earned_cents: number | null; hours: number; from: string; today: string; all_hours: number; shifts: EarnedShift[]; last_run_end: (frequency: string) => string | null }> {
  const today = venueToday(await resolveBusinessTimezone(businessId), now), from = addDaysYmd(today, -LOOK_BACK_DAYS)
  const [runs, checked] = await Promise.all([recentRuns(businessId, addDaysYmd(from, -10)), loadCheckedDays(businessId, from, today, { now })])
  const paid = new Set(runs.filter(r => r.status === 'approved').flatMap(r => linesOf(r).flatMap(l => l.timesheet_ids ?? [])))
  const unpaid = checked.sheets.filter(s => s.to != null && !s.running && !paid.has(s.id)), mine = unpaid.filter(s => s.staff_member_id === staffId)
  return {
    earned_cents: mine.some(s => s.pay_cents == null) ? null : mine.reduce((t, s) => t + (s.pay_cents ?? 0), 0),
    hours: +mine.reduce((t, s) => t + (s.hours ?? 0), 0).toFixed(2), all_hours: +unpaid.reduce((t, s) => t + (s.hours ?? 0), 0).toFixed(2),
    from: mine.length ? mine.reduce((m, s) => (s.date < m ? s.date : m), today) : today, today,
    shifts: mine.map(s => ({ date: s.date, cents: s.pay_cents ?? 0 })),
    last_run_end: f => runs.filter(r => r.status === 'approved' && (r.pay_frequency ?? 'weekly') === f).map(r => r.period_end.slice(0, 10)).sort().pop() ?? null,
  }
}

async function person(businessId: string, staffId: string): Promise<Person | null> {
  const { data, error } = await supabaseAdmin.from('staff_members').select(PERSON).eq('id', staffId).eq('business_id', businessId).limit(1).maybeSingle()
  if (error) throw new Error('staff_members read failed: ' + error.message)
  return (data as Person | null) ?? null
}
async function employerName(businessId: string): Promise<string> {
  const { data, error } = await supabaseAdmin.from('businesses').select('name').eq('id', businessId).limit(1).maybeSingle()
  if (error) throw new Error('businesses read failed: ' + error.message)
  return String((data as { name?: string } | null)?.name ?? '').trim() || 'my employer'
}

async function position(businessId: string, staffId: string, now: Date) {
  const [doc, p, earned, recovered] = await Promise.all([loadEarlyPay(businessId), person(businessId, staffId), earnedFor(businessId, staffId, now), recoveredById(businessId)])
  if (!p) return null
  const often = p.pay_frequency ?? 'weekly'
  const tax = earned.earned_cents == null ? 0 : taxByPeriod(earned.shifts, often, p.tax_free_threshold !== false, earned.last_run_end(often))
  const input = (d: EarlyPayDoc) => ({ settings: d.settings, today: earned.today, person: { active: isActive(p), date_of_birth: p.date_of_birth, guardian_agreed_on: readHr(p.custom_fields).guardian_agreed_on }, earned_cents: earned.earned_cents, tax_estimate_cents: tax, out_cents: outFor(d, staffId, recovered), withdrawn_out_cents: withdrawnOut(d, staffId, recovered) })
  return { doc, p, earned, tax, recovered, input }
}

/** What the staff app shows. `amountCents` picks the amount the authorisation wording is written for (default: all that is available). */
export async function staffView(businessId: string, staffId: string, now = new Date(), amountCents?: number) {
  const s = await position(businessId, staffId, now)
  if (!s) return null
  const { doc, p, earned, tax, recovered } = s, a = availability(s.input(doc)), name = `${p.first_name} ${p.last_name}`.trim()
  let tips: { cents: number | null; note: string } = { cents: null, note: 'Tips are not part of early pay.' }
  if (doc.settings.on) {
    const { data, error } = await allRows(supabaseAdmin.from('pos_sale_splits').select('tip_amount').eq('business_id', businessId).gt('tip_amount', 0).gte('created_at', earned.from + 'T00:00:00Z').order('id'))
    tips = tipShare(doc.settings, error ? null : Math.round(((data ?? []) as Array<{ tip_amount: number | string }>).reduce((t, r) => t + (Number(r.tip_amount) || 0), 0) * 100), earned.hours, earned.all_hours)
  }
  const amount = amountCents && amountCents > 0 ? Math.round(amountCents) : a.available_cents ?? 0
  return {
    on: doc.settings.on, available_cents: a.available_cents, why_not: a.why_not, earned_cents: earned.earned_cents, earned_hours: earned.hours, tax_estimate_cents: tax, after_tax_cents: a.after_tax_cents,
    already_taken_cents: outFor(doc, staffId, recovered),
    limit: { share_pct: doc.settings.share_pct, max_request_cents: doc.settings.max_request_cents, max_period_cents: doc.settings.max_period_cents },
    period: { from: earned.from, to: earned.today, pay_day: a.pay_day },
    authorisation: { withdrawn_on: lastWithdrawal(doc, staffId, recovered), amount_cents: amount, text: amount > 0 ? authorisationText({ employee: name, employer: await employerName(businessId), amount_cents: amount, today: earned.today }) : null },
    tips, fees: 'There is no fee and no interest. It is your own pay, early.',
    history: doc.requests.filter(r => r.staff_member_id === staffId).slice(-30).reverse().map(r => ({ id: r.id, asked_at: r.asked_at, amount_cents: r.amount_cents, status: r.status, paid_at: r.paid_at, taken_off_pay_cents: Math.min(r.amount_cents, recovered[r.id] ?? 0) })),
  }
}

export type AskResult = { ok: true; id: string; status: 'waiting' | 'approved' } | { ok: false; error: string; status: number }
export async function askEarlyPay(businessId: string, staffId: string, body: { amount_cents: number; authorise: boolean; typed_name: string }, now = new Date()): Promise<AskResult> {
  const s = await position(businessId, staffId, now)
  if (!s) return { ok: false, error: 'Staff record not found.', status: 404 }
  const amount = Math.round(Number(body.amount_cents)), typed = String(body.typed_name ?? '').trim()
  if (!(amount >= 100)) return { ok: false, error: 'Ask for at least $1.', status: 400 }
  if (body.authorise !== true || typed.length < 2) return { ok: false, error: 'Type your name to agree in writing that this comes off your next pay.', status: 400 }
  const name = `${s.p.first_name} ${s.p.last_name}`.trim(), at = now.toISOString()
  const text = authorisationText({ employee: name, employer: await employerName(businessId), amount_cents: amount, today: s.earned.today })
  let refused: string | null = null, made: EarlyPayRequest | null = null
  await mutateDoc<EarlyPayDoc>(businessId, 'early_pay', normaliseEarlyPay, doc => {
    // Checked again on the document as it is NOW: two taps, or a second phone, cannot take the same money twice.
    const a = availability(s.input(doc)); refused = null; made = null
    if (a.available_cents == null || a.why_not && !a.available_cents) { refused = a.why_not ?? 'Early pay is not available.'; return { doc } }
    if (amount > a.available_cents) { refused = `The most you can take now is ${dollars(a.available_cents)}.`; return { doc } }
    made = { id: randomUUID(), staff_member_id: staffId, name, amount_cents: amount, asked_at: at, status: doc.settings.auto_approve ? 'approved' : 'waiting', earned_cents: s.earned.earned_cents ?? 0, tax_estimate_cents: s.tax,
      authorisation: { text, typed_name: typed, at, hash: createHash('sha256').update(`${text}|${typed}|${at}`).digest('hex') }, decided_at: doc.settings.auto_approve ? at : null, decided_by: doc.settings.auto_approve ? 'rule' : null, note: null, paid_at: null, paid_how: null, payout_reference: null, withdrawn_on: null, settled: null }
    return { doc: { ...doc, requests: [...doc.requests, made] } }
  })
  if (refused || !made) return { ok: false, error: refused ?? 'Early pay is not available.', status: 409 }
  return { ok: true, id: (made as EarlyPayRequest).id, status: (made as EarlyPayRequest).status as 'waiting' | 'approved' }
}

/** The person withdraws their written authorisation. Always allowed. Nothing more comes off their pay under it. */
export async function withdrawAuthorisation(businessId: string, staffId: string, now = new Date()): Promise<{ withdrawn_on: string; cancelled: number }> {
  const [tz, recovered] = await Promise.all([resolveBusinessTimezone(businessId), recoveredById(businessId)]), on = venueToday(tz, now); let cancelled = 0
  await mutateDoc<EarlyPayDoc>(businessId, 'early_pay', normaliseEarlyPay, doc => {
    cancelled = 0
    const out = new Set(owing(doc.requests, recovered).map(r => r.id))
    const requests = doc.requests.map(r => { if (r.staff_member_id === staffId && out.has(r.id) && !r.withdrawn_on) return { ...r, withdrawn_on: on }; if (r.staff_member_id === staffId && (r.status === 'waiting' || r.status === 'approved')) { cancelled++; return { ...r, status: 'cancelled' as const, withdrawn_on: on, decided_at: now.toISOString(), note: 'Authorisation withdrawn before it was paid.' } } return r })
    return { doc: { ...doc, requests } }
  })
  return { withdrawn_on: on, cancelled }
}

export async function saveEarlyPaySettings(businessId: string, patch: Partial<EarlyPaySettings>): Promise<EarlyPaySettings> {
  const { doc } = await mutateDoc<EarlyPayDoc>(businessId, 'early_pay', normaliseEarlyPay, cur => {
    const next: Record<string, unknown> = { ...cur.settings }
    for (const [k, v] of Object.entries(patch)) if (v !== undefined && k in DEFAULT_SETTINGS) next[k] = v
    return { doc: normaliseEarlyPay({ ...cur, settings: next }) }
  })
  return doc.settings
}

export async function ownerView(businessId: string, now = new Date()) {
  const [doc, recovered] = await Promise.all([loadEarlyPay(businessId), recoveredById(businessId)])
  const ids = [...new Set(doc.requests.map(r => r.staff_member_id))]
  const today = venueToday(await resolveBusinessTimezone(businessId), now)
  let people = new Map<string, Person>(), takings: number | null = null, bills: number | null = null
  const live = doc.requests.filter(r => r.status === 'waiting' || r.status === 'approved')
  if (ids.length) {
    const { data, error } = await supabaseAdmin.from('staff_members').select(PERSON).eq('business_id', businessId).in('id', ids)
    if (error) throw new Error('staff_members read failed: ' + error.message)
    people = new Map(((data ?? []) as Person[]).map(p => [p.id, p]))
  }
  if (live.length) {
    // Only Aria has both: the till's own takings and the bills on record.
    try { takings = Math.round((await getRevenueForWindow(businessId, new Date(now.getTime() - 7 * 86_400_000).toISOString(), now.toISOString())).revenue * 100) } catch { takings = null }
    const b = await allRows(supabaseAdmin.from('supplier_invoices').select('total,amount,status,due_date').eq('business_id', businessId).gte('due_date', today).lte('due_date', addDaysYmd(today, 7)).neq('status', 'paid').order('id'))
    if (b.error) throw new Error('supplier_invoices read failed: ' + b.error.message)
    const rows = (b.data ?? []) as Array<{ total: number | string | null; amount: number | string | null }>
    bills = rows.length ? Math.round(rows.reduce((t, r) => t + (Number(r.total) || Number(r.amount) || 0), 0) * 100) : null
  }
  const owed = owing(doc.requests, recovered)
  return {
    settings: doc.settings, payout_connected: payoutConnected(), today,
    requests: [...doc.requests].reverse().slice(0, 100).map(r => {
      const p = people.get(r.staff_member_id), stillOwing = owed.find(o => o.id === r.id)?.owing_cents ?? 0
      const flags = [p && !isActive(p) && stillOwing > 0 ? `${r.name} has left with $${(stillOwing / 100).toFixed(2)} not yet taken off a pay. Aria will not take it by itself.` : null, r.withdrawn_on && stillOwing > 0 ? `${r.name} withdrew their authorisation on ${r.withdrawn_on.split('-').reverse().join('/')}, so the $${(stillOwing / 100).toFixed(2)} still out cannot be taken from their pay, and they cannot ask for more early pay until it is sorted out. Talk to them.` : null].filter((f): f is string => !!f)
      return {
        id: r.id, staff_member_id: r.staff_member_id, name: r.name, amount_cents: r.amount_cents, asked_at: r.asked_at, status: r.status, earned_cents: r.earned_cents, tax_estimate_cents: r.tax_estimate_cents,
        signed_by: r.authorisation.typed_name, signed_at: r.authorisation.at, authorisation_text: r.authorisation.text, authorisation_hash: r.authorisation.hash,
        paid_at: r.paid_at, paid_how: r.paid_how, taken_off_pay_cents: Math.min(r.amount_cents, recovered[r.id] ?? 0), owing_cents: stillOwing, flags, can_settle: stillOwing > 0 && (!!r.withdrawn_on || !!(p && !isActive(p))), settled: r.settled,
        bank: r.status === 'approved' && p ? { bsb: p.bank_bsb, account: p.bank_account_number ?? p.bank_account } : null,
        cash: r.status === 'waiting' || r.status === 'approved' ? cashEffect({ amount_cents: r.amount_cents, takings_7d_cents: takings, bills_7d_cents: bills, other_waiting_cents: live.filter(o => o.id !== r.id).reduce((t, o) => t + o.amount_cents, 0) }) : null,
      }
    }),
    out_cents: owed.reduce((t, o) => t + o.owing_cents, 0),
  }
}

export type DecideResult = { ok: true; status: EarlyPayRequest['status'] } | { ok: false; error: string; status: number }
export async function decideEarlyPay(businessId: string, userId: string, id: string, action: 'approve' | 'decline' | 'paid' | 'settled', opts: { how?: 'own_bank' | 'cash' | 'partner'; note?: string | null } = {}, now = new Date()): Promise<DecideResult> {
  const cur = (await loadEarlyPay(businessId)).requests.find(r => r.id === id)
  if (!cur) return { ok: false, error: 'That request was not found.', status: 404 }
  let reference: string | null = null
  if (action === 'paid' && opts.how === 'partner') {
    if (cur.status !== 'approved') return { ok: false, error: 'Approve it first.', status: 409 }
    const p = await person(businessId, cur.staff_member_id)
    const sent = await requestPayout({ request_id: id, amount_cents: cur.amount_cents, payee_name: cur.name, bsb: p?.bank_bsb ?? null, account: p?.bank_account_number ?? p?.bank_account ?? null })
    if (sent.status === 'not_connected') return { ok: false, error: 'No payout service is connected. Pay it from your own bank, then tick paid.', status: 409 }
    if (sent.status === 'failed') return { ok: false, error: `The payout service did not take it, so nothing was paid: ${sent.error}`, status: 502 }
    reference = sent.reference
  }
  const recovered = action === 'settled' ? await recoveredById(businessId) : {}, left = action === 'settled' ? !isActive((await person(businessId, cur.staff_member_id)) ?? { status: 'terminated', end_date: null } as Person) : false
  if (action === 'settled' && String(opts.note ?? '').trim().length < 3) return { ok: false, error: 'Say how it was sorted out, for example “paid back in cash”.', status: 400 }
  let res: DecideResult = { ok: false, error: 'That request has already been dealt with.', status: 409 }
  await mutateDoc<EarlyPayDoc>(businessId, 'early_pay', normaliseEarlyPay, doc => {
    const r = doc.requests.find(q => q.id === id), at = now.toISOString()
    // Settling is only for money that can no longer come off a pay: the agreement was withdrawn, or the person has left.
    if (action === 'settled') {
      if (!r || !owing([r], recovered).length || !(r.withdrawn_on || left)) { res = { ok: false, error: r && !r.withdrawn_on && !left ? 'This still comes off their next pay, so there is nothing to sort out.' : 'That request has already been dealt with.', status: 409 }; return { doc } }
      res = { ok: true, status: r.status }
      return { doc: { ...doc, requests: doc.requests.map(q => (q.id === id ? { ...q, settled: { at, by: userId, note: String(opts.note).trim().slice(0, 200) } } : q)) } }
    }
    const ok = !!r && (action === 'approve' ? r.status === 'waiting' : action === 'decline' ? r.status === 'waiting' || r.status === 'approved' : r.status === 'approved')
    if (!r || !ok) { res = { ok: false, error: 'That request has already been dealt with.', status: 409 }; return { doc } }
    const next: EarlyPayRequest = action === 'paid' ? { ...r, status: 'paid', paid_at: at, paid_how: opts.how ?? 'own_bank', payout_reference: reference } : { ...r, status: action === 'approve' ? 'approved' : 'declined', decided_at: at, decided_by: userId, note: opts.note ? String(opts.note).slice(0, 200) : r.note }
    res = { ok: true, status: next.status }
    return { doc: { ...doc, requests: doc.requests.map(q => (q.id === id ? next : q)) } }
  })
  return res
}
