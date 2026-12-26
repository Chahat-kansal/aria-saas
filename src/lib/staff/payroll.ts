import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { minimumLeft, visits } from './engagements'
import { awardDayOf, awardMultipliers } from './award-rates'
import { superRateFor, withholdingCents } from './pay-tax'
import { localWallClock, priceShiftPay, type PayFlag, type PayLine } from './award-pay'
import type { LoadingItem } from './leave-loading'
import { leaveLines, loadingLines, mergePayLines, type RunPayLine } from './payroll-lines'
import { payExtras, type PayPerson } from './award-rules'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { mondayOf, venueDayWindow } from './schedule-week'
import { weekSoFar } from './week-hours'
import { awardContextFor, DEFAULT_AWARD_CONTEXT, loadPayPersons, type AwardContext } from './roster'
import { correctionIdsOf } from './payroll-claim'
import { addMarked, alreadyInARun, anyLeftOut, clashes, heldBy, keysOf, runsAround, SAVE_RACE_WORDS, saveRefusedWords, type LeftOut } from './payroll-once'

export interface PayrollLineItem {
  staff_member_id: string | null
  staff_name: string
  position: string
  employment_type: string
  pay_frequency: string
  hours_worked: number
  hourly_rate_cents: number
  gross_pay_cents: number
  tax_withheld_cents: number
  superannuation_rate: number
  super_cents: number
  net_pay_cents: number
  allowances_cents: number
  timesheet_ids: string[]
  ytd_gross_cents: number
  penalty_extra_cents?: number
  /** FIX-MONEY-1 P2 — shift dates whose public-holiday status the holiday table cannot answer (past
   *  its coverage). Their penalty was paid at the calendar-day rate; the owner must check them. */
  holiday_unknown_dates?: string[]
  /** FIX-MONEY-1 P8 — what the verified-award engine could not confirm for this person's shifts. */
  pay_flags?: PayFlag[]
  bank_bsb: string | null
  bank_account: string | null
  bank_account_name: string | null
  tax_free_threshold: boolean
  /**
   * TEAM-3 — what pay-extras.ts adds after the hours are priced. gross_pay_cents is then the whole gross (wages for hours
   * worked + allowances + paid leave); wages_cents keeps the hours-only figure. net_pay_cents is what goes to the bank:
   * after tax, authorised deductions and early pay already received. All optional: an older stored run has none of them.
   */
  wages_cents?: number
  /** TEAM-7 — `id`/`per`, `leave_id`/`dates` and the deduction's `id` say exactly what was paid, so it is paid once (payroll-once.ts). A run saved before has none. */
  allowance_items?: Array<{ label: string; cents: number; super: boolean; id?: string; per?: 'pay' | 'hour' }>
  leave_items?: Array<{ leave_type: string; hours: number; cents: number; leave_id?: string; dates?: string[] }>
  /** Paid leave and any loading on it. */
  leave_pay_cents?: number
  /** TEAM-8 — the award's extra payment on annual leave, its own item (leave-loading.ts). In gross, tax, super and leave_pay_cents. A run made before this has none. */
  leave_loading_items?: LoadingItem[]
  deduction_items?: Array<{ label: string; cents: number; paid_to: string | null; id?: string }>
  deductions_cents?: number
  /** TEAM-7 job 9 — corrections to closed weeks paid on this run (payroll-corrections.ts). In gross, tax and super; not in wages_cents or hours_worked. */
  correction_items?: Array<{ id: string; label: string; cents: number }>
  early_pay?: Array<{ id: string; cents: number; paid_on: string }>
  early_pay_cents?: number
  /** Sentences for the owner: what was not paid or not taken, and why. */
  pay_notes?: string[]
  /**
   * TEAM-7 (bar 24) — the wages for the hours, split by type of pay (ordinary, evening, Saturday, Sunday, public holiday,
   * overtime, …), each with hours, rate and why. They add up to the wages for the hours to the cent (wages_cents when
   * there are allowances or leave, else gross_pay_cents). A run made before this has none (payroll-lines.ts).
   */
  pay_lines?: RunPayLine[]
}

// PAY-TAX-1 — tax and super come from pay-tax.ts (the ATO's own schedule). What stood here had brackets years out of date.

// ─── Fair Work Penalty Rates (Australian retail/hospitality) ──────────────
// FIX-MONEY-1 P2 — every multiplier is read from src/lib/staff/award-rates.ts by the business's
// award (businesses.industry) and state (businesses.business_state). This function used to
// hard-code Sunday 2.0 / Saturday 1.25 / public holiday 2.25 / evening 1.15 while the award table
// said Sunday 1.50 (retail) / 1.75 (hospitality), and to detect holidays with its own month/day
// rules (no Easter, no King's Birthday, no substitute days, Melbourne Cup in every state). Holidays
// now come from the official table in src/lib/au-public-holidays.ts.
function penaltyDetail(date: string, startHour: number, ctx: AwardContext): { multiplier: number; holiday_unknown: boolean } {
  const { day_type, holiday_unknown } = awardDayOf(date, ctx.state)
  const m = awardMultipliers(ctx.award)
  // Evening/early loading applies to ordinary weekdays only — unchanged from the original order.
  if (day_type === 'weekday' && (startHour >= 18 || startHour < 6)) return { multiplier: m.evening, holiday_unknown }
  return { multiplier: m[day_type], holiday_unknown }
}

/** ⚠ LEGACY (FIX-MONEY-1 P8): reads the unverified two-award table in award-rates.ts. Payroll does NOT
 *  pay with it any more — applyPenaltyRates uses the verified engine in award-pay.ts. Kept for its
 *  existing callers' tests; do not use it to pay anyone. */
export function getPenaltyMultiplier(date: string, startHour: number, ctx: AwardContext = DEFAULT_AWARD_CONTEXT): number {
  return penaltyDetail(date, startHour, ctx).multiplier
}

export function applyPenaltyRates(
  lines: PayrollLineItem[],
  timesheets: Array<{
    clock_in: string; clock_out: string | null; staff_member_id: string | null; total_pay_cents: number
    /** FIX-MONEY-1 P8/P10 — the timesheet's own rate and paid hours; the pay is computed from these. */
    pay_rate_cents?: number | null; hours_worked?: number | null
    /** TEAM-3 — the unpaid break recorded, so a meal break that was needed and not given is paid the award's extra. */
    break_minutes?: number | null; break_type?: string | null
  }>,
  /** The business's award(s) + state, and its timezone (so a Sunday-morning shift in Melbourne is a
   *  Sunday, not the Saturday its UTC timestamp reads as). Omitted timezone = the timestamp's own clock. */
  opts: { ctx?: AwardContext; timezone?: string | null; /** TEAM-3 — each person's award details by staff id (roster.loadPayPersons). */ persons?: Record<string, PayPerson>
    /** TEAM-7 (bar 24) — every finished timesheet of these people from the Monday of the run's first week, whichever run pays it. Left out = only the shifts given. */
    weekSheets?: Array<{ staff_member_id: string | null; clock_in: string; clock_out: string | null; hours_worked?: number | null; break_minutes?: number | null; break_type?: string | null }> } = {},
): PayrollLineItem[] {
  const ctx = opts.ctx ?? DEFAULT_AWARD_CONTEXT
  // A shift is found again by person and start: one person cannot start twice at the same moment.
  const at = (t: { staff_member_id: string | null; clock_in: string }) => `${t.staff_member_id}|${Date.parse(t.clock_in)}`
  const employment = new Map(lines.map(l => [l.staff_member_id, l.employment_type]))
  const weeks = new Map([...weekSoFar(opts.weekSheets ?? timesheets, 'timezone' in opts ? (opts.timezone ?? 'Australia/Melbourne') : null, id => ({ employment_type: employment.get(id) ?? null, week_hours: opts.persons?.[id]?.week_hours }))].map(([t, w]) => [at(t), w]))
  return lines.map(line => {
    const staffShifts = timesheets.filter(t => t.staff_member_id === line.staff_member_id)
    const unknownDates = new Set<string>()
    const flags = new Set<PayFlag>()
    // FIX-MONEY-1 P8 + P10 — each worked hour is priced ONCE by the verified-award engine
    // (award-pay.ts): its day/time penalty, or its overtime rate, never both stacked, and never below
    // the award for this person's employment type. The old code multiplied total_pay_cents — which
    // for 66 historical timesheets already carried an hours-based OT bump — by the weekend loading,
    // so the two compounded; and it paid NO overtime at all on rows without the bump.
    let enginePay = 0
    const shiftLines: PayLine[][] = []
    const seen = visits(staffShifts)
    for (const shift of staffShifts) {
      if (!shift.clock_out) continue
      const rate = Number(shift.pay_rate_cents) || line.hourly_rate_cents || null
      // TEAM-3 — the same extras the timesheet review shows (timesheet-check.payFor), so the pay run pays what the owner approved:
      // this person's own award minimum, pay up to the award's shortest shift, and the missed-meal-break loading.
      const tz = 'timezone' in opts ? (opts.timezone ?? 'Australia/Melbourne') : null
      const worked = shift.hours_worked != null && Number(shift.hours_worked) > 0 ? Number(shift.hours_worked) : Math.max(0, (Date.parse(shift.clock_out) - Date.parse(shift.clock_in)) / 3_600_000 - (shift.break_type === 'paid' ? 0 : Number(shift.break_minutes) || 0) / 60)
      const x = payExtras(line.staff_member_id ? opts.persons?.[line.staff_member_id] ?? null : null, line.employment_type, ctx.awards, localWallClock(shift.clock_in, tz).slice(0, 10), { workedHours: worked, breakMinutes: Number(shift.break_minutes) || 0 })
      const pay = priceShiftPay({
        start: shift.clock_in, end: shift.clock_out,
        paidHours: shift.hours_worked != null ? Number(shift.hours_worked) : undefined,
        rateCents: rate, employmentType: line.employment_type, awards: ctx.awards, state: ctx.state,
        timezone: tz, floor: x.floor, minEngagementHours: minimumLeft(x.minEngagementHours, seen.get(shift)), missedMeal: x.missedMeal,
        // award-rules.ts personFloor writes this sentence only when it could prove a junior rate applies.
        juniorWords: x.notes.find(n => n.startsWith('Junior rate:')) ?? null,
        week: weeks.get(at(shift)) ?? null,
      })
      enginePay += pay.cents
      shiftLines.push(pay.lines)
      for (const f of pay.flags) flags.add(f)
      for (const d of pay.unknown_dates) unknownDates.add(d)
    }

    // Never less than what the timesheets already recorded (the engine is >= that by construction:
    // every percentage is >= the ordinary column) — kept as a guard, not a second loading.
    const newGross = Math.max(enginePay, line.gross_pay_cents)
    const penaltyExtra = Math.max(0, newGross - line.gross_pay_cents)
    const newSuper = Math.round(newGross * line.superannuation_rate / 100)
    const newTax = withholdingCents(newGross, line.pay_frequency, line.tax_free_threshold)
    const newNet = Math.max(0, newGross - newTax)

    const out: PayrollLineItem = { ...line, gross_pay_cents: newGross, super_cents: newSuper, tax_withheld_cents: newTax, net_pay_cents: newNet, penalty_extra_cents: penaltyExtra }
    if (unknownDates.size) out.holiday_unknown_dates = [...unknownDates].sort()
    if (flags.size) out.pay_flags = [...flags]
    // TEAM-7 — the same wages, split by type. Added beside the figures above; none of them is changed by it.
    const payLines = mergePayLines(shiftLines, newGross)
    if (payLines.length) out.pay_lines = payLines
    return out
  })
}

/** A staff member's account number, from either column (no schema change — FIX-MONEY-1 P4). */
export function staffAccountNumber(m: { bank_account_number?: string | null; bank_account?: string | null } | null | undefined): string | null {
  for (const v of [m?.bank_account_number, m?.bank_account]) {
    const t = String(v ?? '').trim()
    if (t) return t
  }
  return null
}

// ─── Build Payroll Run ─────────────────────────────────────────────────────
export async function buildPayrollRun(
  businessId: string,
  periodStart: string,
  periodEnd: string,
): Promise<PayrollLineItem[]> {
  return (await buildPayrollRunChecked(businessId, periodStart, periodEnd)).lines
}

/**
 * TEAM-7 — the same pay run, plus what was left out of it. Hours are paid once: an approved timesheet that is already in
 * another pay run (any run that is not cancelled or rejected) is not put in this one. `left_out` says how many and which
 * run holds them, so the screen can say why the run is smaller than the owner expected.
 */
export async function buildPayrollRunChecked(
  businessId: string,
  periodStart: string,
  periodEnd: string,
): Promise<{ lines: PayrollLineItem[]; left_out: LeftOut }> {
  // TEAM-1 — venue midnight to venue midnight. It was cut at UTC midnight, so a Monday 7 am shift was paid in the week before.
  const period = venueDayWindow(periodStart, periodEnd, await resolveBusinessTimezone(businessId))
  const { data: approvedSheets, error: tsErr } = await allRows(supabaseAdmin
    .from('pos_timesheets')
    .select('id, staff_member_id, staff_name, clock_in, clock_out, break_minutes, total_pay_cents, pay_rate_cents, break_type, hours_worked, is_overtime, overtime_cents, payroll_run_id')
    .eq('business_id', businessId)
    .eq('approved', true)
    .gte('clock_in', period.from)
    .lte('clock_in', period.to).order('id'))

  if (tsErr) throw new Error('pos_timesheets read failed: ' + tsErr.message) // was an empty pay run

  // TEAM-7 — every approved timesheet in the dates used to go in, whether or not an earlier run had already paid it.
  // Job 3 — read even when there are no timesheets: paid leave and per-pay items are held by earlier runs too.
  const held = heldBy(await runsAround(businessId, periodStart, periodEnd))
  await addMarked(businessId, held, (approvedSheets ?? []) as Array<{ id: unknown; payroll_run_id?: unknown }>)
  const heldKeys: string[] = (approvedSheets ?? []).map(t => String(t.id)).filter(id => held.has(id))
  const timesheets = (approvedSheets ?? []).filter(t => !held.has(String(t.id)))

  const memberIds = [...new Set((timesheets ?? []).map(t => t.staff_member_id).filter(Boolean))] as string[]

  const { data: members } = await supabaseAdmin
    .from('staff_members')
    .select('id, first_name, last_name, position, employment_type, pay_frequency, superannuation_rate, pay_rate_cents, tax_free_threshold, ytd_gross_cents, bank_bsb, bank_account, bank_account_number, bank_account_name')
    .in('id', memberIds.length ? memberIds : ['00000000-0000-0000-0000-000000000000'])

  const memberMap = new Map((members ?? []).map(m => [String(m.id), m]))

  const byStaff = new Map<string, {
    timesheet_ids: string[]
    total_pay_cents: number
    hours_worked: number
    pay_rate_cents: number
    staff_name: string
  }>()

  for (const t of timesheets ?? []) {
    const key = String(t.staff_member_id ?? `unknown:${t.staff_name}`)
    if (!byStaff.has(key)) {
      byStaff.set(key, { timesheet_ids: [], total_pay_cents: 0, hours_worked: 0, pay_rate_cents: Number(t.pay_rate_cents) || 0, staff_name: String(t.staff_name ?? '') })
    }
    const row = byStaff.get(key)!
    row.timesheet_ids.push(String(t.id))
    row.total_pay_cents += Number(t.total_pay_cents) || 0
    if (t.clock_out) {
      const h = Number(t.hours_worked) || 0
      row.hours_worked += h
    }
  }

  const lines: PayrollLineItem[] = []

  for (const [staffId, agg] of byStaff) {
    const member = memberMap.get(staffId)
    const superRate = superRateFor(member?.superannuation_rate)
    const payFreq = member?.pay_frequency ?? 'weekly'
    const taxFree = member?.tax_free_threshold !== false
    const grossCents = Math.round(Number(agg.total_pay_cents) || 0)
    const superCents = Math.round(grossCents * superRate / 100)
    const taxCents = withholdingCents(grossCents, payFreq, taxFree)
    const netCents = Math.max(0, grossCents - taxCents)
    const ytdGross = Number(member?.ytd_gross_cents) || 0

    lines.push({
      staff_member_id: member ? String(member.id) : null,
      staff_name: member ? `${member.first_name} ${member.last_name}` : agg.staff_name,
      position: member?.position ?? 'Staff',
      // FIX-MONEY-1 P8 — was `?? 'casual'`: an unmatched timesheet was silently priced as casual.
      // Unknown stays unknown; the award engine then pays the higher column and flags it.
      employment_type: member?.employment_type ?? 'unknown',
      pay_frequency: payFreq,
      hours_worked: Math.round(agg.hours_worked * 100) / 100,
      hourly_rate_cents: agg.pay_rate_cents,
      gross_pay_cents: grossCents,
      tax_withheld_cents: taxCents,
      superannuation_rate: superRate,
      super_cents: superCents,
      net_pay_cents: netCents,
      allowances_cents: 0,
      timesheet_ids: agg.timesheet_ids,
      ytd_gross_cents: ytdGross + grossCents,
      bank_bsb: member?.bank_bsb ?? null,
      // FIX-MONEY-1 P4 — the staff profile and members PATCH write bank_account_number; this read
      // only bank_account, so a number entered on the profile never reached the ABA file. Both are
      // read: bank_account_number first (the column the UI edits), bank_account as the fallback.
      bank_account: staffAccountNumber(member),
      bank_account_name: member?.bank_account_name ?? (member ? `${member.first_name} ${member.last_name}` : null),
      tax_free_threshold: taxFree,
    })
  }

  // INTEL-COMPUTE-1 — applyPenaltyRates()/getPenaltyMultiplier() (Fair Work Sunday/Saturday/
  // public-holiday/evening loadings) were fully built above but never actually called here — every
  // real payroll run was paying zero statutory penalty loading despite the engine existing.
  // Applying it now: each line's gross/super/tax/net is recomputed to include the real per-shift
  // penalty extra, using the exact same timesheet rows already fetched above.
  const timesheetsForPenalty = (timesheets ?? []).map(t => ({
    clock_in: String(t.clock_in),
    clock_out: t.clock_out ? String(t.clock_out) : null,
    staff_member_id: t.staff_member_id ? String(t.staff_member_id) : null,
    total_pay_cents: Number(t.total_pay_cents) || 0,
    pay_rate_cents: t.pay_rate_cents != null ? Number(t.pay_rate_cents) : null,
    hours_worked: t.hours_worked != null ? Number(t.hours_worked) : null,
    break_minutes: t.break_minutes != null ? Number(t.break_minutes) : null, break_type: t.break_type != null ? String(t.break_type) : null,
  }))

  // FIX-MONEY-1 P2 — the business's award, state and timezone, read once (RULE 7: a failed read
  // throws rather than paying the run under the wrong award).
  const { data: biz, error: bizErr } = await supabaseAdmin.from('businesses')
    .select('industry, business_state, timezone').eq('id', businessId).maybeSingle()
  if (bizErr) throw new Error('businesses read failed: ' + bizErr.message)
  const b = (biz ?? {}) as { industry?: string | null; business_state?: string | null; timezone?: string | null }

  // TEAM-7 (bar 24) — what each person worked from the Monday of the first week, in this run or not: a run that starts mid-week, or
  // that leaves out hours another run paid, must still know them to see where the week passes its ordinary hours.
  const zone = b.timezone ?? 'Australia/Melbourne', weekQ = memberIds.length ? await allRowsFor<{ id: string; staff_member_id: string | null; clock_in: string; clock_out: string | null; hours_worked: number | null; break_minutes: number | null; break_type: string | null }>(memberIds, some => supabaseAdmin
    .from('pos_timesheets').select('id, staff_member_id, clock_in, clock_out, hours_worked, break_minutes, break_type')
    .eq('business_id', businessId).in('staff_member_id', some).gte('clock_in', venueDayWindow(mondayOf(periodStart), periodEnd, zone).from).lte('clock_in', period.to).order('id')) : { data: [], error: null }
  if (weekQ.error) throw new Error('pos_timesheets read failed: ' + weekQ.error.message)

  const priced = applyPenaltyRates(lines, timesheetsForPenalty, {
    weekSheets: weekQ.data ?? [],
    ctx: awardContextFor(b.industry, b.business_state),
    timezone: b.timezone ?? null,
    persons: await loadPayPersons(businessId, memberIds),
  })
  // TEAM-3 — allowances, paid leave, authorised deductions and early pay already received (pay-extras.ts). A business with
  // none of them gets the same lines back.
  const { addPayExtras } = await import('./pay-extras-load')
  // TEAM-7 job 3 — the same once-only rule for paid leave and per-pay allowances and deductions: `heldKeys` collects what was left out.
  const withExtras = await addPayExtras(businessId, priced, periodStart, periodEnd, { held, leftOut: heldKeys })
  return { lines: withExtras, left_out: clashes(heldKeys, held) }
}

// ─── Save Payroll Run ──────────────────────────────────────────────────────
export async function savePayrollRun(
  businessId: string,
  userId: string,
  periodStart: string,
  periodEnd: string,
  lines: PayrollLineItem[],
): Promise<string | null> {
  const saved = await savePayrollRunChecked(businessId, userId, periodStart, periodEnd, lines)
  if ('refused' in saved) console.error('[payroll] pay run was not saved:', saved.refused)
  return 'run_id' in saved ? saved.run_id : null
}

export type SaveResult =
  | { run_id: string }
  /** Not a fault: hours on this run are already in another run. `refused` is the sentence for the person. */
  | { refused: string; clash: LeftOut }
  | { failed: true }

/**
 * TEAM-7 — the same save, which looks before it writes and again after. A run is worked out first and saved a moment
 * later; in between, another request may have saved a run holding the same timesheets. The look after the write is for two
 * saves at the very same moment: each sees the other, and each takes its own run back (marked cancelled, not removed).
 * `opts.notes` goes in payroll_runs.notes (what was left out of this run, in words).
 */
export async function savePayrollRunChecked(
  businessId: string,
  userId: string,
  periodStart: string,
  periodEnd: string,
  lines: PayrollLineItem[],
  opts: { notes?: string | null } = {},
): Promise<SaveResult> {
  // Timesheets, days of paid leave, and per-pay allowances and deductions: each is paid once (payroll-once.ts keysOf).
  const sheetIds = keysOf(lines, periodStart, periodEnd)
  const before = await alreadyInARun(businessId, periodStart, periodEnd, sheetIds)
  if (anyLeftOut(before)) return { refused: saveRefusedWords(before), clash: before }
  // Job 9 — a correction is not tied to the run's dates, so it is looked for on every live run.
  const fixIds = correctionIdsOf(lines), fixesHeld = async (except: string | null) => (fixIds.length ? (await (await import('./payroll-corrections')).correctionsHeld(businessId, fixIds, except)).size : 0)
  if (await fixesHeld(null)) return { refused: 'This pay run was not saved: a correction on it is already on another pay run. Each is only paid once. Make the pay run again.', clash: before }

  const totalGross = lines.reduce((s, l) => s + l.gross_pay_cents, 0)
  const totalSuper = lines.reduce((s, l) => s + l.super_cents, 0)
  const totalTax = lines.reduce((s, l) => s + l.tax_withheld_cents, 0)
  const totalNet = lines.reduce((s, l) => s + l.net_pay_cents, 0)

  const { data: run, error } = await supabaseAdmin.from('payroll_runs').insert({
    business_id: businessId,
    created_by: userId,
    period_start: periodStart,
    period_end: periodEnd,
    status: 'draft',
    total_gross_cents: totalGross,
    total_super_cents: totalSuper,
    total_tax_cents: totalTax,
    total_net_estimate_cents: totalNet,
    staff_count: lines.length,
    line_items: lines,
    ...(opts.notes ? { notes: opts.notes } : {}),
  }).select('id').single()

  if (error || !run) {
    console.error('[payroll] pay run was not saved:', error?.message)
    return { failed: true }
  }

  // Save individual line items — one insert, so either every staff line lands or none does.
  // BROKEN-WRITES-1 (B17): the column is net_estimate_cents and there is no ytd column, so each line was
  // refused, unread, and a run saved with no staff lines. YTD stays in payroll_runs.line_items.
  const { error: linesErr } = lines.length === 0 ? { error: null } : await supabaseAdmin.from('payroll_line_items').insert(lines.map(l => ({
      payroll_run_id: run.id,
      business_id: businessId,
      staff_member_id: l.staff_member_id,
      staff_name: l.staff_name,
      position: l.position,
      employment_type: l.employment_type,
      pay_frequency: l.pay_frequency,
      hours_worked: l.hours_worked,
      hourly_rate_cents: l.hourly_rate_cents,
      gross_pay_cents: l.gross_pay_cents,
      tax_withheld_cents: l.tax_withheld_cents,
      superannuation_rate: l.superannuation_rate,
      super_cents: l.super_cents,
      net_estimate_cents: l.net_pay_cents,
      timesheet_ids: l.timesheet_ids,
      // Job 8 — the split by type, and any correction, on the stored line itself: with paid leave they are the pay before allowances.
      pay_lines: [...(l.pay_lines ?? []), ...leaveLines(l.leave_items), ...loadingLines(l.leave_loading_items), ...(l.correction_items ?? []).map(c => ({ type: 'correction', label: 'Correction', hours: null, rate_cents: null, cents: c.cents, reason: c.label, correction_id: c.id }))],
  })))
  if (linesErr) {
    console.error('[payroll] staff lines were not saved:', linesErr.message)
    // Take back the draft made a moment ago in this call: approving a run without lines would add nothing
    // to timesheets while looking complete.
    const { error: undoErr } = await supabaseAdmin.from('payroll_runs').delete().eq('id', run.id).eq('business_id', businessId).eq('status', 'draft')
    if (undoErr) console.error('[payroll] draft run without lines could not be removed:', run.id, undoErr.message)
    return { failed: true }
  }

  // TEAM-7 — look again now that this run is written. Another run holding the same hours means two were saved at once.
  const after = await alreadyInARun(businessId, periodStart, periodEnd, sheetIds, { exceptRunId: String(run.id) })
  if (anyLeftOut(after) || await fixesHeld(String(run.id))) {
    const { error: backErr } = await supabaseAdmin.from('payroll_runs').update({ status: 'cancelled', notes: SAVE_RACE_WORDS, updated_at: new Date().toISOString() })
      .eq('id', run.id).eq('business_id', businessId).eq('status', 'draft')
    if (backErr) console.error('[payroll] a second pay run for the same hours could not be cancelled; approval will still refuse it:', run.id, backErr.message)
    return { refused: SAVE_RACE_WORDS, clash: after }
  }

  return { run_id: String(run.id) }
}

// ─── Generate ABA File (Australian Banking Association) ───────────────────
/**
 * FIX-MONEY-1 P4 — why an ABA file cannot be generated for this business, or null when it can.
 * The header and every trace record name the business's own BSB and account (the account the
 * payments come from). They used to default to '000-000' / '000000000' — a fake account a bank
 * would reject at best. No business bank account is recorded anywhere in the schema today
 * (businesses has no bank columns), so this refuses until one is.
 */
export function abaBusinessAccountProblem(business: AbaBusiness | null | undefined): string | null {
  const bsb = String(business?.bank_bsb ?? '').replace(/[\s-]/g, '')
  const acct = String(business?.bank_account ?? '').replace(/\s/g, '')
  if (!bsb || !acct) {
    return "Can't create the bank file: your business's own bank account (BSB and account number) isn't recorded in Aria yet. The bank file must name the account the pay comes from — Aria will not put a placeholder account in it."
  }
  if (!/^\d{6}$/.test(bsb)) return "Can't create the bank file: the business BSB must be 6 digits."
  if (!/^\d{1,9}$/.test(acct)) return "Can't create the bank file: the business account number must be 1–9 digits."
  // TEAM-7 — two more things the first record of the file must carry. Neither can be worked out, so neither is guessed.
  if (!/^[A-Z]{3}$/.test(String(business?.bank_code ?? ''))) return "Can't create the bank file: your bank's 3-letter code (your bank can tell you) isn't recorded in Aria yet."
  if (!/^\d{6}$/.test(String(business?.bank_apca_user_id ?? ''))) return "Can't create the bank file: the 6-digit Direct Entry user ID your bank gives you isn't recorded in Aria yet."
  return null
}

/** What the bank file says about the shop. `bank_code` and `bank_apca_user_id` go in its first record. */
export interface AbaBusiness { name?: string; abn?: string; bank_bsb?: string | null; bank_account?: string | null; bank_code?: string | null; bank_apca_user_id?: string | null }

const bsbOf = (v: string) => { const d = v.replace(/[\s-]/g, ''); return /^\d{6}$/.test(d) ? `${d.slice(0, 3)}-${d.slice(3)}` : null }
const accountOf = (v: string) => { const d = v.replace(/[\s-]/g, ''); return /^\d{1,9}$/.test(d) && Number(d) > 0 ? d : null }
/** Letters the bank takes, cut or filled to the width of the field. */
const abaText = (v: string, width: number) => v.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\x7e]/g, ' ').toUpperCase().slice(0, width).padEnd(width, ' ')

/** Why the people in a run cannot be written to a bank file, naming them; null when they can. */
export function abaLinesProblem(lines: PayrollLineItem[]): string | null {
  const bad = lines.filter(l => l.net_pay_cents > 0 && l.bank_bsb && l.bank_account && (!bsbOf(l.bank_bsb) || !accountOf(l.bank_account))).map(l => l.staff_name)
  return bad.length ? `Can't create the bank file: the BSB must be 6 digits and the account number 1–9 digits for ${bad.join(', ')}.` : null
}

export function generateABA(
  lines: PayrollLineItem[],
  business: AbaBusiness & { name: string },
  /** The day the bank is to process it, YYYY-MM-DD. */
  processOn: string,
  description: string = 'PAYROLL',
): string {
  // TEAM-7 — laid out field by field from NAB's Direct Entry guide (nab.com.au, read 25 Dec 2026): every record is 120
  // characters. Before this the first and payment records came to 122, with no transaction code and the date before the description.
  const problem = abaBusinessAccountProblem(business) ?? abaLinesProblem(lines)
  if (problem) throw new Error(problem)
  const bsb = bsbOf(String(business.bank_bsb))!
  const account = String(business.bank_account).replace(/\s/g, '').padStart(9, '0')
  const [y, m, d] = processOn.slice(0, 10).split('-')

  // Descriptive record (header): 0, 17 blank, reel 01, bank code, 7 blank, name, user id, description, DDMMYY, 40 blank
  const header = `0${' '.repeat(17)}01${business.bank_code}${' '.repeat(7)}${abaText(business.name, 26)}${business.bank_apca_user_id}${abaText(description, 12)}${d}${m}${y.slice(2)}${' '.repeat(40)}`

  // Detail records
  const details: string[] = []
  let totalCredit = 0
  let totalDebit = 0
  let recordCount = 0

  for (const line of lines) {
    if (!line.bank_bsb || !line.bank_account || line.net_pay_cents <= 0) continue
    const amount = String(line.net_pay_cents).padStart(10, '0')
    // 1, BSB, account, no indicator, 53 = pay, cents, name, reference, trace BSB and account, remitter, no withholding tax
    details.push(`1${bsbOf(line.bank_bsb)!}${accountOf(line.bank_account)!.padStart(9, ' ')} 53${amount}${abaText(line.bank_account_name || line.staff_name, 32)}${abaText('PAYROLL', 18)}${bsb}${account}${abaText(business.name, 16)}00000000`)
    totalCredit += line.net_pay_cents
    recordCount++
  }

  // File total record
  const netAmount = String(Math.abs(totalCredit - totalDebit)).padStart(10, '0')
  const creditTotal = String(totalCredit).padStart(10, '0')
  const debitTotal = String(totalDebit).padStart(10, '0')
  const footer = `7999-999            ${netAmount}${creditTotal}${debitTotal}${' '.repeat(24)}${String(recordCount).padStart(6, '0')}${' '.repeat(40)}`

  return [header, ...details, footer].join('\r\n') + '\r\n'
}

// ─── Format helpers ────────────────────────────────────────────────────────
export function dollar(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`
}

// ─── Xero CSV export ────────────────────────────────────────────────────────
export function generateXeroCsv(
  lines: PayrollLineItem[],
  periodStart: string,
  periodEnd: string,
  businessName: string,
): string {
  const rows: string[][] = [
    ['Employee Name', 'Earnings Rate', 'Hours', 'Earnings Amount', 'Super Amount', 'Tax Amount', 'Net Pay', 'Period Start', 'Period End'],
  ]
  for (const l of lines) {
    rows.push([
      l.staff_name,
      l.employment_type === 'salary' ? 'Salary' : 'Ordinary Hours',
      l.hours_worked.toFixed(2),
      (l.gross_pay_cents / 100).toFixed(2),
      (l.super_cents / 100).toFixed(2),
      (l.tax_withheld_cents / 100).toFixed(2),
      (l.net_pay_cents / 100).toFixed(2),
      periodStart,
      periodEnd,
    ])
  }
  return rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')
}
