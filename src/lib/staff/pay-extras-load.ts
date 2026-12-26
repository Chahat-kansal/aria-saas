/** TEAM-3 — the reads behind pay-extras.ts: each person's allowances and deductions, approved paid leave in the period, and early pay still to come off. Server only. A failed read throws (RULE 7). */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { superRateFor } from './pay-tax'
import type { PayrollLineItem } from './payroll'
import { staffAccountNumber } from './payroll'
import { readHr } from './person-hr'
import { accrualPerson, baseRateCents, dayHoursOf, type PersonRow } from './leave-accrual-load'
import { COUNTED_FROM, daysOn } from './leave-count'
import { loadLeaveCounter } from './leave-count-load'
import { partOf } from './time-off'
import { AWARD_RULES, classificationOf, personFloor } from './award-rules'
import { leaveLoading } from './leave-loading'
import { loadAwardContext, loadPayPersons } from './roster'
import { applyPayExtras, PAID_LEAVE, type LeaveToPay, type PersonExtras } from './pay-extras'
import { owedByStaff } from './early-pay-store'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { correctionsToPay } from './payroll-corrections'
import { datesBetween, heldBy, itemKey, leaveKey, runsAround, type RunHold } from './payroll-once'

type Member = PersonRow & { pay_frequency: string | null; superannuation_rate: number | null; tax_free_threshold: boolean | null; ytd_gross_cents: number | null; bank_bsb: string | null; bank_account: string | null; bank_account_number: string | null; bank_account_name: string | null; end_date: string | null }

/**
 * TEAM-7 job 3 — `once.held` is what other live pay runs already hold (payroll-once.ts heldBy); when the caller has not read
 * it, it is read here. A day of paid leave or a per-pay allowance or deduction that another run holds is left out, with a
 * note on the person's line, and its key is pushed onto `once.leftOut` so the caller can say how much was left out.
 */
export async function addPayExtras(businessId: string, lines: PayrollLineItem[], periodStart: string, periodEnd: string, once: { held?: Map<string, RunHold>; leftOut?: string[] } = {}): Promise<PayrollLineItem[]> {
  const held = once.held ?? heldBy(await runsAround(businessId, periodStart, periodEnd)), periodDays = datesBetween(periodStart, periodEnd)
  const au = (ymd: string) => `${Number(ymd.slice(8, 10))}/${Number(ymd.slice(5, 7))}`
  const runOf = (h: RunHold) => `the pay run for ${au(h.period_start)} to ${au(h.period_end)} (${h.status === 'approved' ? 'approved' : 'not approved yet'})`
  const [leaveQ, owed, fixes] = await Promise.all([
    supabaseAdmin.from('staff_leave').select('id,staff_id,leave_type,start_date,end_date,days_taken,notes,created_at').eq('business_id', businessId).eq('status', 'approved').lte('start_date', periodEnd).gte('end_date', periodStart),
    owedByStaff(businessId),
    resolveBusinessTimezone(businessId).then(tz => correctionsToPay(businessId, periodEnd, tz)),
  ])
  if (leaveQ.error) throw new Error('staff_leave read failed: ' + leaveQ.error.message)
  const leave = ((leaveQ.data ?? []) as Array<{ id: string; staff_id: string | null; leave_type: string; start_date: string; end_date: string; days_taken: number | string | null; notes?: string | null; created_at?: string | null }>).filter(l => l.staff_id && Number(l.days_taken) > 0)
  // TEAM-8 — leave counted by the working days it covers is paid on those days, so a leave over two pays is split where the work was. Older leave keeps its even spread.
  const counted = leave.filter(l => String(l.created_at ?? '').slice(0, 10) >= COUNTED_FROM && l.start_date !== l.end_date)
  // The loading on annual leave needs the shifts the whole leave covers, whenever it was asked for.
  const annual = leave.filter(l => l.leave_type === 'annual'), look = leave.filter(l => counted.includes(l) || annual.includes(l))
  const [counter, award, minimums] = await Promise.all([
    look.length ? loadLeaveCounter(businessId, look.map(l => l.staff_id!), look.reduce((m, l) => (l.start_date < m ? l.start_date : m), look[0].start_date), look.reduce((m, l) => (l.end_date > m ? l.end_date : m), look[0].end_date)) : null,
    annual.length ? loadAwardContext(businessId) : null, loadPayPersons(businessId, annual.map(l => l.staff_id!)),
  ])
  const ids = [...new Set([...lines.map(l => l.staff_member_id), ...leave.map(l => l.staff_id), ...owed.keys(), ...fixes.keys()].filter((x): x is string => !!x))]
  if (!ids.length) return lines
  const { data, error } = await supabaseAdmin.from('staff_members')
    .select('id,first_name,last_name,position,employment_type,pay_type,pay_rate_cents,pay_per_annum_cents,custom_fields,status,start_date,end_date,pay_frequency,superannuation_rate,tax_free_threshold,ytd_gross_cents,bank_bsb,bank_account,bank_account_number,bank_account_name')
    .eq('business_id', businessId).in('id', ids)
  if (error) throw new Error('staff_members read failed: ' + error.message)
  const people = new Map(((data ?? []) as Member[]).map(m => [m.id, m]))

  // `withItems` false = a leave-only line, which carries no regular allowances or deductions, so none is looked at or counted.
  const extrasFor = (id: string, withItems = true): PersonExtras => {
    const m = people.get(id), x: PersonExtras = { items: [], leave: [], early: [], notes: [] }
    // A per-pay allowance or deduction another run over these dates already holds is not put on this one.
    for (const i of m && withItems ? readHr(m.custom_fields).pay_items : []) {
      const hit = i.per === 'hour' ? undefined : periodDays.map(d => itemKey(id, i.id, d)).find(k => held.has(k))
      if (!hit) { x.items.push(i); continue }
      once.leftOut?.push(hit)
      x.notes!.push(`${i.label} was left out: it is already on ${runOf(held.get(hit)!)}. A regular ${i.kind} is ${i.kind === 'allowance' ? 'paid' : 'taken'} once for the same dates.`)
    }
    for (const l of leave.filter(r => r.staff_id === id)) {
      const from = l.start_date > periodStart ? l.start_date : periodStart, to = l.end_date < periodEnd ? l.end_date : periodEnd
      // Days of this leave that another run already holds are not paid again; what is left is paid in proportion.
      const inPeriod = datesBetween(from, to), paidKeys = inPeriod.map(d => leaveKey(String(l.id), d)).filter(k => held.has(k)), dates = inPeriod.filter(d => !held.has(leaveKey(String(l.id), d)))
      if (paidKeys.length) {
        once.leftOut?.push(...paidKeys)
        x.notes!.push(`${paidKeys.length} day${paidKeys.length === 1 ? '' : 's'} of ${l.leave_type.replace(/_/g, ' ')} leave ${paidKeys.length === 1 ? 'was' : 'were'} left out: ${paidKeys.length === 1 ? 'it is' : 'they are'} already in ${runOf(held.get(paidKeys[0])!)}. Leave is paid once.`)
        if (!dates.length) continue
      }
      const part = daysOn({ ...l, days_taken: Number(l.days_taken) }, dates, counted.includes(l) ? counter!.count(id, l.start_date, l.end_date, partOf(l)) : null)
      if (!(part > 1e-9)) continue   // none of their working days fall in this pay
      if (!PAID_LEAVE.has(l.leave_type)) {
        if (l.leave_type === 'long_service' || l.leave_type === 'other') x.leave.push({ leave_type: l.leave_type, days: part, hours: null, rate_cents: null, leave_id: String(l.id), dates, why_not: l.leave_type === 'long_service' ? 'long service leave is paid under state law, so check the amount with your accountant' : 'Aria does not know whether this leave is paid' })
        continue
      }
      const dh = m ? dayHoursOf(accrualPerson(m)) : null, rate = m ? baseRateCents(m) : null
      const why = !m ? 'the staff record was not found' : m.employment_type === 'casual' ? 'casual staff do not get paid leave' : m.employment_type !== 'full_time' && m.employment_type !== 'part_time' ? 'their employment type is not recorded' : dh == null ? 'their usual day length is not set (Leave → Balances)' : !rate ? 'no pay rate is on file' : null
      const item: LeaveToPay = { leave_type: l.leave_type, days: part, hours: why || dh == null ? null : +(part * dh).toFixed(2) /* what every screen says */, rate_cents: rate, why_not: why, leave_id: String(l.id), dates }
      x.leave.push(item)
      // TEAM-8 — annual leave only. Nothing is added for leave that is not paid here, and what could not be worked out is said on the run.
      if (l.leave_type !== 'annual' || why || !(item.hours! > 0)) continue
      const n = +(item.hours!).toFixed(2), forDays = `Leave loading on ${n} ${n === 1 ? 'hour' : 'hours'} of annual leave`
      if (m!.pay_type === 'salary') { x.notes!.push(`${forDays} was not worked out: they are on a salary, and a salary can already include it. Check their agreement, and add it if it does not.`); continue }
      const c = counter!.count(id, l.start_date, l.end_date, partOf(l)), whole = dates[0] === l.start_date && dates[dates.length - 1] === l.end_date && dates.length === datesBetween(l.start_date, l.end_date).length
      const matches = !!c && c.hours != null && Math.abs(c.days - Number(l.days_taken)) <= 0.011 && (whole || counted.includes(l))
      const p = minimums[id], got = leaveLoading({ awards: award!.awards, base_cents: rate!, minimum: p ? Object.fromEntries(award!.awards.flatMap(k => { const f = personFloor(p, [k], l.start_date).floor[k]; return f != null ? [[k, f]] : [] })) : {}, fast_food_level: classificationOf(AWARD_RULES.fast_food, p?.award_classification)?.id ?? null, days: matches ? c!.by_day : null, dates, hours: item.hours!, leave_id: String(l.id) })
      if ('why_not' in got) x.notes!.push(`${forDays} was not worked out: ${got.why_not}`)
      else { item.loading = got.item; x.notes!.push(...got.notes.map(t => `${forDays}: ${t}`)) }
    }
    // Job 9 — a correction that adds pay goes on this run; one that makes a day worth less is said, not taken.
    for (const c of fixes.get(id) ?? []) {
      if (c.cents >= 0) (x.corrections ??= []).push(c)
      else x.notes!.push(`${c.label}. This makes the pay $${(-c.cents / 100).toFixed(2)} less. Aria has not taken it: agree it with them in writing first.`)
    }
    const left = !!m && (m.status === 'terminated' || !!m.end_date)
    for (const e of owed.get(id) ?? []) {
      if (left) x.notes!.push(`${m ? m.first_name : 'This person'} has left with $${(e.cents / 100).toFixed(2)} of early pay not yet taken off a pay. Aria has not taken it: agree it with them.`)
      else x.early.push(e)
    }
    return x
  }

  const out = lines.map(l => (l.staff_member_id ? applyPayExtras(l, extrasFor(l.staff_member_id)) : l))
  // Someone with paid leave or a correction, and no hours worked this period, still gets a line.
  for (const id of new Set([...leave.map(l => l.staff_id as string), ...fixes.keys()])) {
    if (lines.some(l => l.staff_member_id === id)) continue
    const m = people.get(id); if (!m) continue
    const x = extrasFor(id, false)
    if (!x.leave.length && !x.corrections?.length) continue
    const base: PayrollLineItem = {
      staff_member_id: id, staff_name: `${m.first_name} ${m.last_name}`.trim(), position: m.position ?? 'Staff', employment_type: m.employment_type ?? 'unknown', pay_frequency: m.pay_frequency ?? 'weekly',
      hours_worked: 0, hourly_rate_cents: baseRateCents(m) ?? 0, gross_pay_cents: 0, tax_withheld_cents: 0, superannuation_rate: superRateFor(m.superannuation_rate), super_cents: 0, net_pay_cents: 0, allowances_cents: 0,
      timesheet_ids: [], ytd_gross_cents: Number(m.ytd_gross_cents) || 0, bank_bsb: m.bank_bsb ?? null, bank_account: staffAccountNumber(m), bank_account_name: m.bank_account_name ?? `${m.first_name} ${m.last_name}`.trim(), tax_free_threshold: m.tax_free_threshold !== false,
    }
    // Regular per-pay allowances and deductions belong to a pay for work; a leave-only line carries the leave alone.
    out.push(applyPayExtras(base, { ...x, items: [] }))
  }
  return out
}
