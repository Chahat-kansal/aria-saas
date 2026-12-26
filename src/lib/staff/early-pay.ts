/**
 * TEAM-3 — EARLY PAY: a person asks for part of the wages they have already earned, before pay day. Pure rules.
 *
 * THE SHAPE, chosen so it is wages and not a loan: only pay already EARNED (finished hours, priced by the award engine, less
 * estimated tax from pay-tax.ts); paid by the employer from the business's own bank; no fee, no interest, nothing owed beyond
 * the wages themselves; Aria never holds or moves the money. OFF for every venue until the owner switches it on.
 *
 * It comes off the next pay only under a written authorisation, per Fair Work (deducting-pay page, read 23 Dec 2026): agreed
 * in writing, mainly for the employee's benefit, the amount stated, and it "can be withdrawn by the employee in writing at
 * any time". Under 18: a parent or guardian has to agree in writing, so no early pay for a minor without that on record, and
 * none for anyone whose date of birth is unknown. A pay never goes below zero. Someone who leaves is flagged, not chased.
 */
import { dollars } from './dollars'
export interface EarlyPaySettings {
  on: boolean
  /** Share of earned pay (after estimated tax) a person may take early, 1 to 100. */
  share_pct: number
  max_request_cents: number | null
  /** Most a person may have out at once (not yet taken off a pay). */
  max_period_cents: number | null
  /** No requests this many days before pay day. Needs the pay day below. */
  blackout_days: number
  /** true = a request inside the limits is approved without waiting for the owner. */
  auto_approve: boolean
  /** A pay day, and how often pay day comes round. Both needed for the blackout. */
  pay_day_anchor: string | null
  pay_every_days: 7 | 14 | 28 | null
  /** How tips are shared: by hours worked in the period, or not set. */
  tips_split: 'by_hours' | null
}
export type EarlyPayStatus = 'waiting' | 'approved' | 'declined' | 'paid' | 'cancelled'
export interface EarlyPayRequest {
  id: string; staff_member_id: string; name: string; amount_cents: number; asked_at: string; status: EarlyPayStatus
  earned_cents: number; tax_estimate_cents: number
  authorisation: { text: string; typed_name: string; at: string; hash: string }
  decided_at: string | null; decided_by: string | null; note: string | null
  paid_at: string | null; paid_how: 'own_bank' | 'cash' | 'partner' | null; payout_reference: string | null
  /** The venue date the person withdrew THIS agreement. Stays on the request for good: signing a new one never brings it back. */
  withdrawn_on: string | null
  /** The owner and the person sorted out what was still out, outside pay (paid back, or let go). Nothing is owed after this. */
  settled: { at: string; by: string; note: string } | null
}
export interface EarlyPayDoc { settings: EarlyPaySettings; requests: EarlyPayRequest[] }

export const DEFAULT_SETTINGS: EarlyPaySettings = { on: false, share_pct: 50, max_request_cents: null, max_period_cents: null, blackout_days: 0, auto_approve: false, pay_day_anchor: null, pay_every_days: null, tips_split: null }
const YMD = /^\d{4}-\d{2}-\d{2}$/
const cents = (v: unknown) => { const n = Math.round(Number(v)); return v != null && v !== '' && Number.isFinite(n) && n > 0 ? n : null }
export const money = dollars

/** Documents written before 24 Dec 2026 kept one withdrawal per person; it belongs to every request they had signed by then. */
export function normaliseEarlyPay(raw: unknown): EarlyPayDoc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>, s = (r.settings && typeof r.settings === 'object' ? r.settings : {}) as Record<string, unknown>
  const share = Number(s.share_pct), every = Number(s.pay_every_days), old = (r.withdrawn && typeof r.withdrawn === 'object' ? r.withdrawn : {}) as Record<string, string>
  return {
    settings: {
      on: s.on === true, share_pct: Number.isFinite(share) && share >= 1 && share <= 100 ? Math.round(share) : DEFAULT_SETTINGS.share_pct,
      max_request_cents: cents(s.max_request_cents), max_period_cents: cents(s.max_period_cents),
      blackout_days: Math.min(14, Math.max(0, Math.round(Number(s.blackout_days) || 0))), auto_approve: s.auto_approve === true,
      pay_day_anchor: typeof s.pay_day_anchor === 'string' && YMD.test(s.pay_day_anchor) ? s.pay_day_anchor : null,
      pay_every_days: every === 7 || every === 14 || every === 28 ? every : null, tips_split: s.tips_split === 'by_hours' ? 'by_hours' : null,
    },
    requests: (Array.isArray(r.requests) ? r.requests : []).filter((q): q is EarlyPayRequest => !!q && typeof q === 'object' && typeof (q as EarlyPayRequest).id === 'string' && (q as EarlyPayRequest).amount_cents > 0).slice(-400)
      .map(q => ({ ...q, withdrawn_on: q.withdrawn_on !== undefined ? q.withdrawn_on : old[q.staff_member_id] ?? null, settled: q.settled ?? null })),
  }
}

/** The next pay day on or after `today`, or null when the owner has not said when pay day is. */
export function nextPayDay(s: Pick<EarlyPaySettings, 'pay_day_anchor' | 'pay_every_days'>, today: string): string | null {
  if (!s.pay_day_anchor || !s.pay_every_days) return null
  const day = 86_400_000, a = Date.parse(s.pay_day_anchor + 'T12:00:00Z'), t = Date.parse(today + 'T12:00:00Z'), step = s.pay_every_days * day
  const n = t <= a ? a - Math.floor((a - t) / step) * step : a + Math.ceil((t - a) / step) * step
  return new Date(n).toISOString().slice(0, 10)
}

export function ageOnDay(dob: string | null, today: string): number | null {
  if (!dob || !YMD.test(dob.slice(0, 10))) return null
  const y = Number(today.slice(0, 4)) - Number(dob.slice(0, 4))
  return today.slice(5, 10) < dob.slice(5, 10) ? y - 1 : y
}

export interface AvailabilityInput {
  settings: EarlyPaySettings; today: string
  person: { active: boolean; date_of_birth: string | null; guardian_agreed_on: string | null }
  /** Gross earned and not yet in a pay run; null = it could not be priced (a shift with no pay rate). */
  earned_cents: number | null
  tax_estimate_cents: number
  /** Early pay asked for or paid and not yet taken off a pay. */
  out_cents: number
  /** Paid early under an agreement they have since withdrawn, and not sorted out yet. */
  withdrawn_out_cents?: number
}
export interface Availability { available_cents: number | null; why_not: string | null; after_tax_cents: number | null; pay_day: string | null }

export function availability(i: AvailabilityInput): Availability {
  const s = i.settings, pay_day = nextPayDay(s, i.today), no = (why_not: string): Availability => ({ available_cents: null, why_not, after_tax_cents: null, pay_day })
  if (!s.on) return no('Early pay is not switched on at your workplace.')
  if (!i.person.active) return no('Early pay is for people currently on the team.')
  const age = ageOnDay(i.person.date_of_birth, i.today)
  if (age == null) return no('Your date of birth is not on file, so early pay cannot be offered yet. Ask your manager to add it.')
  if (age < 18 && !i.person.guardian_agreed_on) return no('You are under 18, so a parent or guardian has to agree in writing before any early pay. Ask your manager.')
  if (i.earned_cents == null) return no('Some of your hours have no pay rate on file, so what you have earned is unknown. Ask your manager to add your rate.')
  if (pay_day && s.blackout_days > 0) {
    const days = Math.round((Date.parse(pay_day + 'T12:00:00Z') - Date.parse(i.today + 'T12:00:00Z')) / 86_400_000)
    if (days <= s.blackout_days) return no(days === 0 ? 'Today is pay day, so early pay is closed.' : `Pay day is in ${days} ${days === 1 ? 'day' : 'days'}, so early pay is closed until then.`)
  }
  if ((i.withdrawn_out_cents ?? 0) > 0) return no(`You withdrew your agreement with ${money(i.withdrawn_out_cents!)} still out. Sort that out with your manager first, then you can ask again.`)
  const afterTax = Math.max(0, i.earned_cents - i.tax_estimate_cents)
  let cap = Math.floor(afterTax * s.share_pct / 100) - i.out_cents
  if (s.max_period_cents != null) cap = Math.min(cap, s.max_period_cents - i.out_cents)
  if (s.max_request_cents != null) cap = Math.min(cap, s.max_request_cents)
  if (cap <= 0) return { available_cents: 0, why_not: afterTax <= 0 ? 'Nothing earned yet since your last pay.' : 'You have already taken what is available before pay day.', after_tax_cents: afterTax, pay_day }
  return { available_cents: cap, why_not: null, after_tax_cents: afterTax, pay_day }
}

/** What the person agrees to, in their own name, each time. Kept word for word with the request. */
export function authorisationText(p: { employee: string; employer: string; amount_cents: number; today: string }): string {
  return `I, ${p.employee}, ask ${p.employer} to pay me ${money(p.amount_cents)} of wages I have already earned, before pay day. `
    + `I agree in writing that ${p.employer} may take ${money(p.amount_cents)} from my next pay, or from the pays after it if that pay is too small, to make up for this early payment and for nothing else. `
    + 'There is no fee and no interest. This is for my benefit. I can withdraw this agreement in writing at any time, and if I do, nothing more is taken from my pay under it. '
    + `Dated ${p.today.split('-').reverse().join('/')}.`
}

/** What is still to come off a pay, per request: the amount paid less what approved pay runs have already taken. */
export function owing(requests: EarlyPayRequest[], recovered: Record<string, number>): Array<EarlyPayRequest & { owing_cents: number }> {
  return requests.filter(r => r.status === 'paid' && !r.settled).map(r => ({ ...r, owing_cents: Math.max(0, r.amount_cents - (recovered[r.id] ?? 0)) })).filter(r => r.owing_cents > 0)
}

/** The owner's line before approving: this moves pay forward, it does not add to it. Unknown stays unknown. */
export function cashEffect(c: { amount_cents: number; takings_7d_cents: number | null; bills_7d_cents: number | null; other_waiting_cents: number }): string {
  const parts = [`This pays ${money(c.amount_cents)} of the next pay run now. The pay run total does not change.`]
  parts.push(c.takings_7d_cents == null ? 'Takings for the last 7 days could not be read.' : `The till took ${money(c.takings_7d_cents)} in the last 7 days.`)
  parts.push(c.bills_7d_cents == null ? 'Aria has no unpaid bills on record with a due date in the next 7 days, so it cannot say what else is due.' : `Bills on record due in the next 7 days: ${money(c.bills_7d_cents)}.`)
  if (c.other_waiting_cents > 0) parts.push(`Other early pay waiting or approved and not yet paid: ${money(c.other_waiting_cents)}.`)
  if (c.takings_7d_cents != null && c.bills_7d_cents != null) { const left = c.takings_7d_cents - c.bills_7d_cents - c.other_waiting_cents - c.amount_cents; parts.push(left < 0 ? `Together that is ${money(-left)} more than the week’s takings.` : `That leaves ${money(left)} of the week’s takings.`) }
  return parts.join(' ')
}

/** A person's share of the period's tips, when the till recorded tips AND the owner has said how they are shared. */
export function tipShare(s: Pick<EarlyPaySettings, 'tips_split'>, tips_cents: number | null, my_hours: number, all_hours: number): { cents: number | null; note: string } {
  if (tips_cents == null) return { cents: null, note: 'Tips could not be read from the till.' }
  if (tips_cents <= 0) return { cents: 0, note: 'The till has recorded no tips since the last pay.' }
  if (!s.tips_split) return { cents: null, note: `The till recorded ${money(tips_cents)} in tips since the last pay. Your share is unknown: your workplace has not set how tips are shared.` }
  if (!(all_hours > 0)) return { cents: null, note: 'Tips are shared by hours worked, and no finished hours are on record yet.' }
  return { cents: Math.floor(tips_cents * my_hours / all_hours), note: 'Your share of tips by hours worked so far. It is paid on your workplace’s own rule, not through early pay.' }
}
