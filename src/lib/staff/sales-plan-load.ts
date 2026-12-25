/** TEAM-7 (bars 1 and 2) — reads and writes behind the sales plan. Server only; the caller has checked the business, the site and the right. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { auPublicHolidaysFor, isAuPublicHoliday } from '@/lib/au-public-holidays'
import { localWallClock } from './award-pay'
import { completedSales } from './report-data'
import { hydrateShiftCosts, loadAwardContext, summariseRoster, type ShiftEntry } from './roster'
import { readWorkingWeek } from './roster-store'
import { hoursNeeded, historyFor, wageTarget, type PlanDay, type SalesPlan } from './sales-plan'
import { venueToday, weekDatesFrom } from './schedule-week'
import { MIN_SAMPLES, weekdayOf, type SalesPattern } from './scheduler'
import { peopleNeeded, RosterDraftError, salesPattern } from './scheduler-load'
import { loadSites } from './sites'
import { loadTeamRules } from './team-rules'

/** The usual takings for a date, from the pattern the auto-built week already uses. null under MIN_SAMPLES trading days. */
export function tillForecast(p: SalesPattern, date: string): number | null {
  const dow = weekdayOf(date)
  if ((p.tradedDays[dow] ?? 0) < MIN_SAMPLES) return null
  return +Object.values(p.byDowHour[dow] ?? {}).reduce((a, b) => a + b, 0).toFixed(2)
}

interface PlanRow { id: string; outlet_id: string | null; plan_date: string; forecast_amount: number | string | null; override_amount: number | string | null }
const amount = (v: number | string | null | undefined) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v))

async function planRows(bid: string, from: string, to: string, outletId: string | null): Promise<PlanRow[]> {
  const q = supabaseAdmin.from('sales_plans').select('id,outlet_id,plan_date,forecast_amount,override_amount').eq('business_id', bid).gte('plan_date', from).lte('plan_date', to)
  const { data, error } = await (outletId ? q.eq('outlet_id', outletId) : q.is('outlet_id', null))
  if (error) throw new Error('sales_plans read failed: ' + error.message)
  return (data ?? []) as PlanRow[]
}
/** The week's wages by day at award rates, from the function that prices a roster when it is saved (the same engine and rates as the cost card). null = someone that day has no pay rate on file. */
async function wagesByDay(bid: string, shifts: ShiftEntry[]): Promise<Map<string, number | null>> {
  const out = new Map<string, number | null>()
  for (const s of await hydrateShiftCosts(shifts.filter(x => !x.absent), bid, supabaseAdmin, shifts)) {
    const d = s.start_time.slice(0, 10), was = out.get(d)
    out.set(d, was === null || !(s.cost_cents > 0) ? null : (was ?? 0) + s.cost_cents)
  }
  return out
}
interface TillWeek { sold: Map<string, number>; till: (date: string) => number | null }
/** What the till has for a week: takings by day, and the usual takings the forecast is made of. */
async function tillWeek(bid: string, week: string, today: string, tz: string, state: Awaited<ReturnType<typeof loadAwardContext>>['state'], site: string | null): Promise<TillWeek> {
  const past = historyFor(week, today), end = addDaysYmd(week, 6), sold = new Map<string, number>(), ago = addDaysYmd(week, -364)
  // A week at a time, side by side: a busy shop has thousands of sales in five weeks and each page of them is a round trip.
  const last = end < today ? end : today, weeks: Array<[string, string]> = []
  for (let a = past.from; a <= last; a = addDaysYmd(a, 7)) weeks.push([a, addDaysYmd(a, 6) < last ? addDaysYmd(a, 6) : last])
  const [far, ...parts] = await Promise.all([[ago, addDaysYmd(ago, 6)] as [string, string], ...weeks].map(([a, b]) => completedSales(bid, a, b, tz, site))), near = parts.flat()
  const history: typeof near = []
  for (const s of [...near, ...far]) { const d = localWallClock(s.created_at, tz).slice(0, 10); sold.set(d, (sold.get(d) ?? 0) + Math.round((Number(s.total_amount) || 0) * 100)); if (d >= past.from && d <= past.to) history.push(s) }
  const pattern = salesPattern(history, tz, d => isAuPublicHoliday(d, state) === true)
  return { sold, till: d => tillForecast(pattern, d) }
}

export async function loadSalesPlan(bid: string, week: string, site: string | null, now = new Date()): Promise<Omit<SalesPlan, 'money' | 'may_change' | 'owner'>> {
  const ctx = await loadAwardContext(bid), tz = ctx.timezone as string, today = venueToday(tz, now), dates = weekDatesFrom(week)
  const [roster, sites, rules, staffQ] = await Promise.all([
    readWorkingWeek(supabaseAdmin, bid, week, tz, site), loadSites(bid), loadTeamRules(bid),
    supabaseAdmin.from('staff_members').select('pay_rate_cents').eq('business_id', bid).eq('status', 'active'),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  const outlet = roster.outletId, several = sites.length > 1, byDay = summariseRoster(roster.shifts, { timezone: tz }).by_day
  const [rows, till, priced] = await Promise.all([planRows(bid, dates[0], dates[6], outlet), tillWeek(bid, week, today, tz, ctx.state, several ? outlet : null), wagesByDay(bid, roster.shifts)])
  const row = new Map(rows.map(r => [r.plan_date.slice(0, 10), r])), typed = new Map(rows.flatMap(r => { const a = amount(r.override_amount); return a === null ? [] : [[r.plan_date.slice(0, 10), a] as const] }))
  // The scheduler works out the people. It is told what the manager typed, and that a public holiday with people rostered is a day the shop opens.
  const open = dates.filter(d => isAuPublicHoliday(d, ctx.state) === true && (byDay[d]?.shift_count ?? 0) > 0)
  const need = await peopleNeeded(bid, week, { outletId: outlet, now, openHolidays: open, forecast: [...typed].map(([date, predicted_revenue]) => ({ date, predicted_revenue })) }).catch(e => { if (e instanceof RosterDraftError) return null; throw e })
  const rates = ((staffQ.data ?? []) as Array<{ pay_rate_cents: number | null }>).map(s => Number(s.pay_rate_cents) || 0).filter(r => r > 0), avg = rates.length ? Math.round(rates.reduce((a, b) => a + b, 0) / rates.length) : null
  const holidays = new Map(auPublicHolidaysFor(ctx.state).map(h => [h.date, h.name])), dol = (d: string) => { const c = till.sold.get(d); return c ? c / 100 : null }
  const days: PlanDay[] = dates.map(date => {
    const past = date < today, kept = row.get(date), t = (past ? amount(kept?.forecast_amount) : null) ?? till.till(date), mine = typed.get(date) ?? null, forecast = mine ?? t
    const n = need?.days.find(x => x.date === date), needed = n ? hoursNeeded(n) : null, target = wageTarget(forecast, rules.labour_target_pct, needed, avg)
    return {
      date, holiday: holidays.get(date) ?? null, past, till: t, typed: mine, forecast, source: mine !== null ? 'typed' : t !== null ? 'till' : null,
      week_before: date > addDaysYmd(today, 6) ? null : dol(addDaysYmd(date, -7)), year_before: dol(addDaysYmd(date, -364)),
      // A day with no sale at all is only "$0" when the till was in use around it; a shop with no till history has nothing to say.
      actual: past ? (till.sold.has(date) ? till.sold.get(date)! / 100 : t === null ? null : 0) : null,
      hours_needed: needed, needed_note: needed !== null ? null : !need ? 'The week is over' : n?.status === 'closed' ? 'Closed' : n?.status === 'holiday' ? 'Public holiday, nobody rostered' : n?.status === 'unknown_hours' ? 'No opening hours set' : 'Not worked out',
      hours_rostered: +(byDay[date]?.hours ?? 0).toFixed(2), cost_cents: byDay[date]?.shift_count ? priced.get(date) ?? null : 0, target_cents: target.cents, target_from: target.from,
    }
  })
  return { week, outlet_id: outlet, sites: several ? sites.map(s => ({ id: s.id, name: s.name })) : [], days, target_pct: rules.labour_target_pct, avg_hour_cents: avg }
}

export interface TypedDay { date: string; /** Dollars; null takes the typed figure away. */ amount: number | null }
/**
 * Keeps the manager's own figures. The table's unique rule is on an expression, which an upsert cannot name, so the row is looked up and then
 * changed or added; if someone adds it in between (23505) it is looked up again. Returns the days that could not be saved.
 */
export async function saveTyped(bid: string, week: string, outletId: string | null, days: TypedDay[], userId: string, now = new Date()): Promise<string[]> {
  const ctx = await loadAwardContext(bid), tz = ctx.timezone as string, at = now.toISOString(), several = (await loadSites(bid)).length > 1
  const till = await tillWeek(bid, week, venueToday(tz, now), tz, ctx.state, several ? outletId : null), failed: string[] = []
  for (const d of days) {
    const said = d.amount === null ? { override_amount: null, overridden_by: null, overridden_at: null } : { override_amount: d.amount, overridden_by: userId, overridden_at: at }
    let done = false
    for (let i = 0; i < 2 && !done; i++) {
      const have = (await planRows(bid, d.date, d.date, outletId))[0]
      if (have) {
        const { data, error } = await supabaseAdmin.from('sales_plans').update({ ...said, forecast_amount: amount(have.forecast_amount) ?? till.till(d.date), updated_at: at }).eq('id', have.id).eq('business_id', bid).select('id')
        if (error) console.error('[sales-plan] not saved:', error.message)
        done = !error && (data ?? []).length === 1; break
      }
      if (d.amount === null) { done = true; break }
      const { error } = await supabaseAdmin.from('sales_plans').insert({ business_id: bid, outlet_id: outletId, plan_date: d.date, forecast_amount: till.till(d.date), ...said, updated_at: at })
      if (!error) done = true
      else if (error.code !== '23505') { console.error('[sales-plan] not saved:', error.message); break }
    }
    if (!done) failed.push(d.date)
  }
  return failed
}
