import { meteoUrl } from '@/lib/weather-address'
import { isOvernight, spanAt, type HoursRow } from '@/lib/trading-hours'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, formatLocalHour, toAESTStart } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { labourToday } from '@/lib/staff/attention'
import { payFor } from '@/lib/staff/cover'
import { ratesOnFile, teamRate, type StaffRate } from '@/lib/staff/rates-on-file'
import { spread } from '@/lib/staff/report-data'
import { venueToday } from '@/lib/staff/schedule-week'
import { loadSales, salesPattern } from '@/lib/staff/scheduler-load'
import { loadPicture } from '@/lib/staff/shift-requests-store'
import { loadCheckedDays } from '@/lib/staff/timesheet-check-load'
import { whyNotFree } from '@/lib/staff/who-is-free'
import type { AgentType, AgentRunResult } from './types'
import { BaseAgent } from './base-agent'
import { sendSMS } from '@/lib/clicksend'

// Australian state school holiday dates 2026
const SCHOOL_HOLIDAYS_2026: Record<string, Array<{ start: Date; end: Date }>> = {
  VIC: [
    { start: new Date('2026-03-28'), end: new Date('2026-04-13') },
    { start: new Date('2026-06-27'), end: new Date('2026-07-13') },
    { start: new Date('2026-09-19'), end: new Date('2026-10-05') },
    { start: new Date('2026-12-18'), end: new Date('2027-01-27') },
  ],
  NSW: [
    { start: new Date('2026-04-09'), end: new Date('2026-04-24') },
    { start: new Date('2026-07-06'), end: new Date('2026-07-17') },
    { start: new Date('2026-09-28'), end: new Date('2026-10-09') },
    { start: new Date('2026-12-22'), end: new Date('2027-01-27') },
  ],
  QLD: [
    { start: new Date('2026-03-28'), end: new Date('2026-04-15') },
    { start: new Date('2026-06-20'), end: new Date('2026-07-05') },
    { start: new Date('2026-09-19'), end: new Date('2026-10-04') },
    { start: new Date('2026-12-12'), end: new Date('2027-01-25') },
  ],
  SA: [
    { start: new Date('2026-04-10'), end: new Date('2026-04-26') },
    { start: new Date('2026-07-04'), end: new Date('2026-07-19') },
    { start: new Date('2026-09-26'), end: new Date('2026-10-11') },
    { start: new Date('2026-12-19'), end: new Date('2027-01-27') },
  ],
  WA: [
    { start: new Date('2026-04-09'), end: new Date('2026-04-26') },
    { start: new Date('2026-07-04'), end: new Date('2026-07-17') },
    { start: new Date('2026-09-26'), end: new Date('2026-10-11') },
    { start: new Date('2026-12-17'), end: new Date('2027-01-31') },
  ],
  TAS: [
    { start: new Date('2026-04-09'), end: new Date('2026-04-26') },
    { start: new Date('2026-07-04'), end: new Date('2026-07-19') },
    { start: new Date('2026-09-26'), end: new Date('2026-10-11') },
    { start: new Date('2026-12-18'), end: new Date('2027-01-27') },
  ],
}

function weatherCodeToAdjustment(code: number): number {
  if (code === 0) return 5
  if (code >= 1 && code <= 3) return 3
  if (code >= 45 && code <= 48) return -5
  if (code >= 51 && code <= 57) return -10
  if (code >= 61 && code <= 67) return -15
  if (code >= 71 && code <= 77) return -30
  if (code >= 80 && code <= 82) return -12
  if (code >= 95 && code <= 99) return -25
  return 0
}

function isInHoliday(date: Date, holidays: Array<{ start: Date; end: Date }>): boolean {
  const t = date.getTime()
  return holidays.some(h => t >= h.start.getTime() && t <= h.end.getTime())
}

function roundToHalf(n: number): number {
  return Math.ceil(n * 2) / 2
}

/**
 * FIX-MONEY-1 P5 — labour_demand_forecast.required_staff_count is an INTEGER column, and the agent
 * wrote roundToHalf() values (1.5, 2.5 …). PostgREST rejects a fractional value for an integer
 * (22P02 invalid input syntax for type integer: "1.5") and the batch upsert's error was never
 * read, so every 100-row batch containing a half failed whole — the table has 0 rows in
 * production and the priced-roster card has never had a forecast to price against.
 * The column is a headcount: you cannot roster half a person, so a demand of 1.5 staff needs 2
 * people on the floor — round UP. The fractional staff-hours still drive optimal_labour_cost
 * (labour-hours × rate), which is a numeric column and keeps its precision.
 */
/**
 * FIX-MONEY-1 P11 — the early-finish offer SMS. The text is unchanged; only the times are formatted:
 * block hours are venue-local 24-hour integers (the forecast grid's hours), and this used to append
 * "pm" to them ("17pm"). The weekday is read from the date itself (UTC noon), not the server clock.
 */
export function earlyFinishMessage(firstName: string, date: string, startHour: number, endHour: number, businessName: string): string {
  const dayName = new Date(date + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' })
  return 'Hi ' + firstName + '! ' + dayName + ' ' + formatLocalHour(startHour) + ' is looking quiet at ' + businessName + '. Would you like to finish at ' + formatLocalHour(startHour) + ' instead of ' + formatLocalHour(endHour) + '? Your weekly pay won\'t be affected — we\'ll schedule you extra hours next week 💚'
}

export function requiredHeadcount(requiredStaff: number): number {
  const n = Math.max(0, Number(requiredStaff) || 0)
  return n === 0 ? 0 : Math.ceil(n - 1e-9)
}

interface GapBlock {
  date: string
  start_hour: number
  end_hour: number
  /** People-hours over or under across the block. */
  gap: number
  rostered_staff_ids: string[]
}
interface HourPlan { date: string; hour: number; base: number | null; adjusted: number | null; required: number | null; row: Record<string, unknown> }
const pad = (h: number) => String(h).padStart(2, '0')
const joinNames = (xs: string[]) => (xs.length < 2 ? xs.join('') : xs.slice(0, -1).join(', ') + ' and ' + xs[xs.length - 1])

/** Said when some people have a rate and some do not. */
export function missingRateWords(missing: string[]): string {
  return missing.length ? `${joinNames(missing)} ${missing.length === 1 ? 'has' : 'have'} no pay rate on file, so wage figures leave them out.` : ''
}

/**
 * How many people an hour of sales needs. It comes from what the owner set (sales per person-hour) or from real wages against the wage
 * target. With neither, only the owner's own minimum is known, so an hour with sales has no answer: null, never a guess from a stand-in wage.
 */
export function peopleNeeded(sales: number | null, minimum: number, salesPerPersonHour: number | null): number | null {
  if (sales === null || sales <= 0) return sales === null ? null : minimum
  if (!salesPerPersonHour || salesPerPersonHour <= 0) return null
  return Math.max(minimum, roundToHalf(sales / salesPerPersonHour))
}

/**
 * LABOUR-TRUTH-1 (24 Dec 2026). Until today this agent asked staff_members for six columns that do not exist (is_active, phone, skills,
 * availability_days, max_hours_per_week, performance_score) and staff_pay_rates for two (employee_id, is_active). Both reads failed, no error was
 * read, and it carried on with no staff at $25 an hour: all 384 live forecast rows cost exactly $25.00, and all 84 live actions say
 * "no available staff to fill" about a roster it had looked for in FUTURE clock-ins, which cannot exist.
 *
 * Now: rates come from resolveHourlyRateCents per person; a wage nobody recorded is unknown and is named; the roster is the published roster;
 * who is free is whyNotFree(), the same answer swaps and cover use; and every database error is read, logged and handed back.
 */
export class LabourOptimisationAgent extends BaseAgent {
  type: AgentType = 'labour_optimisation'

  async run(business_id: string, now = new Date()): Promise<AgentRunResult> {
    const t0 = Date.now()
    const errors: Error[] = []
    const note = (what: string, message: string) => { console.error(`[labour-optimisation] ${what}:`, message); errors.push(new Error(`${what}: ${message}`)) }
    const attempt = async <T>(what: string, f: () => Promise<T>): Promise<T | null> => { try { return await f() } catch (e) { note(what, e instanceof Error ? e.message : String(e)); return null } }

    try {
      const settings = await this.getSettings(business_id)
      if (!settings.enabled) return { decisions: [], errors: [], duration_ms: Date.now() - t0 }

      const cfg = settings.config as {
        target_revenue_per_staff_hour?: number
        minimum_staff?: number
        labour_pct_threshold?: number
        target_labour_pct?: number
        mode?: string
        /** Text staff from this agent. Needs mode 'auto' as well. Off unless someone sets it: no text from here has ever gone out. */
        send_texts?: boolean
      }
      const minimumStaff = Number(cfg.minimum_staff ?? 1)
      const labourPctThreshold = Number(cfg.labour_pct_threshold ?? 38)
      const targetLabourPct = Number(cfg.target_labour_pct ?? 30)
      const mayText = settings.mayAct && cfg.send_texts === true

      // STEP 1: the business and its people
      const { data: biz, error: bizErr } = await supabaseAdmin
        .from('businesses')
        .select('name,latitude:lat,longitude:lng,state:business_state,industry')
        .eq('id', business_id)
        .maybeSingle()
      if (bizErr) note('business read failed', bizErr.message)
      if (!biz) return { decisions: [], errors, duration_ms: Date.now() - t0 }

      const state = String(biz.state ?? 'VIC').toUpperCase()
      const businessName = String(biz.name)
      const industry = String(biz.industry ?? 'retail')
      const holidays = SCHOOL_HOLIDAYS_2026[state] ?? SCHOOL_HOLIDAYS_2026.VIC
      const tz = await resolveBusinessTimezone(business_id), today = venueToday(tz, now), last = addDaysYmd(today, 14)

      // A failed read is not "nobody has a rate": both leave wages unknown, but only one of them is something the owner can fix.
      const people: StaffRate[] | null = await attempt('pay rates could not be read', () => ratesOnFile(business_id, now, tz))
      const staff = people ?? [], pay = teamRate(staff), missing = pay.missing
      const phones = new Map(staff.map(s => [s.id, s.mobile]))
      const salesPerPersonHour = Number(cfg.target_revenue_per_staff_hour) > 0 ? Number(cfg.target_revenue_per_staff_hour)
        : pay.cents !== null && targetLabourPct > 0 ? pay.cents / 100 / (targetLabourPct / 100) : null

      // STEP 2: Weather forecast from Open-Meteo. No location, or no answer, is no adjustment: it used to count as clear skies (+5%).
      let hourlyWeatherCodes: Array<number | null> = [], weatherFrom = ''
      if (biz.latitude != null && biz.longitude != null) {
        try {
          const weatherRes = await fetch(meteoUrl('https://api.open-meteo.com/v1/forecast?latitude=' + biz.latitude + '&longitude=' + biz.longitude + '&hourly=weathercode&timezone=' + encodeURIComponent(tz) + '&forecast_days=16'))
          if (weatherRes.ok) {
            const w = await weatherRes.json() as { hourly?: { weathercode?: Array<number | null>; time?: string[] } }
            hourlyWeatherCodes = w.hourly?.weathercode ?? []
            weatherFrom = String(w.hourly?.time?.[0] ?? today).slice(0, 10)
          }
        } catch { /* non-fatal — weather enrichment best-effort */ }
      }

      // STEP 4: Local events. intelligence_events has no event_date or scale column; an event's own details are in `data`.
      const { data: events, error: evErr } = await supabaseAdmin
        .from('intelligence_events')
        .select('data')
        .eq('business_id', business_id)
        .eq('event_type', 'local_event')
        .limit(500)
      if (evErr) note('local events read failed', evErr.message)
      const eventByDate: Record<string, number> = {}
      for (const ev of (events ?? []) as Array<{ data: { event_date?: string; scale?: string } | null }>) {
        const key = String(ev.data?.event_date ?? '').slice(0, 10)
        if (key < today || key > last) continue
        eventByDate[key] = Math.max(eventByDate[key] ?? 0, ev.data?.scale === 'large' ? 50 : ev.data?.scale === 'medium' ? 30 : 15)
      }

      // STEP 5: 14-day hourly forecast from the last 12 weeks. What an hour usually takes is that hour's TOTAL per trading day
      // (salesPattern, the same reading the auto-built roster uses). It used to be the size of a typical single sale.
      const sales = await attempt('sales could not be read', () => loadSales(business_id, toAESTStart(addDaysYmd(today, -84), tz), null))
      const usual = sales ? salesPattern(sales, tz) : null
      // A shop that closes after midnight sells at 1 am and at 8 pm and not between: its own opening hours say when it is quiet.
      const hoursQ = await supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', business_id)
      if (hoursQ.error) note('opening hours could not be read', hoursQ.error.message)
      const hourRows = (Array.isArray(hoursQ.data) ? hoursQ.data : []) as HoursRow[], lateHours = hourRows.some(isOvernight) ? hourRows : null
      const plan: HourPlan[] = []
      for (let d = 1; d <= 14; d++) {
        const date = addDaysYmd(today, d), noon = new Date(date + 'T12:00:00Z'), sunday0 = noon.getUTCDay(), known = !!usual && (usual.tradedDays[sunday0] ?? 0) >= 3
        // The hours this weekday normally sells in. Outside them nobody is needed for sales: it used to bill one person around the clock.
        const selling = Object.keys(usual?.byDowHour[sunday0] ?? {}).map(Number), opens = Math.min(...selling), shuts = Math.max(...selling)
        const inHoliday = isInHoliday(noon, holidays), eventAdj = eventByDate[date] ?? 0
        const dayOffset = weatherFrom ? Math.round((Date.parse(date) - Date.parse(weatherFrom)) / 86_400_000) : -1
        for (let h = 0; h < 24; h++) {
          const code = dayOffset >= 0 ? hourlyWeatherCodes[dayOffset * 24 + h] : null
          const weatherAdj = code == null ? 0 : weatherCodeToAdjustment(code)
          const holidayAdj = inHoliday ? ['cafe', 'retail', 'restaurant', 'bakery'].includes(industry) ? 20 : -10 : 0
          const base = known ? usual!.byDowHour[sunday0]?.[h] ?? 0 : null
          const adjusted = base === null ? null : base * Math.max(0, 1 + (weatherAdj + holidayAdj + eventAdj) / 100)
          const quiet = known && (lateHours ? !spanAt(lateHours, sunday0, h * 60) && !spanAt(lateHours, sunday0, h * 60 + 59) : h < opens || h > shuts), required = quiet ? 0 : peopleNeeded(adjusted, minimumStaff, salesPerPersonHour)
          plan.push({
            date, hour: h, base, adjusted, required: quiet ? null : required,   // people in before opening are setting up, not spare
            row: {
              business_id, forecast_date: date, hour_of_day: h, day_of_week: (sunday0 + 6) % 7,
              predicted_revenue: base === null ? null : Math.round(base * 100) / 100,
              weather_adjustment_pct: weatherAdj, event_adjustment_pct: eventAdj, school_holiday_adjustment_pct: holidayAdj,
              adjusted_predicted_revenue: adjusted === null ? null : Math.round(adjusted * 100) / 100,
              required_staff_count: required === null ? null : requiredHeadcount(required),
              // No wage on file for anyone = no cost, not $25 an hour.
              optimal_labour_cost: required === null || pay.cents === null ? null : Math.round(required * pay.cents) / 100,
            },
          })
        }
      }
      for (let i = 0; i < plan.length; i += 100) {
        // FIX-MONEY-1 P5 — the error was discarded (RULE 7); a rejected batch is now reported.
        const { error: fcErr } = await supabaseAdmin
          .from('labour_demand_forecast')
          .upsert(plan.slice(i, i + 100).map(p => p.row), { onConflict: 'business_id,forecast_date,hour_of_day' })
        if (fcErr) note('labour_demand_forecast upsert failed', fcErr.message)
      }

      // STEP 6: the roster staff can see. A week with none published says nothing about who is on, so nothing is said about it.
      const pic = await attempt('roster could not be read', () => loadPicture(business_id, today, last, now))
      const published = pic?.days.shifts.filter(s => s.published && !s.declined_at) ?? []
      const weekOf = (ymd: string) => addDaysYmd(ymd, -((new Date(ymd + 'T12:00:00Z').getUTCDay() + 6) % 7))
      const onAt = (date: string, h: number) => published.filter(s => s.start_time < `${date}T${pad(h)}:59` && s.end_time > `${date}T${pad(h)}:00`).map(s => s.staff_member_id)

      // STEP 7: Gap analysis — group contiguous blocks
      const over: GapBlock[] = [], under: GapBlock[] = []
      for (let d = 1; pic && d <= 14; d++) {
        const date = addDaysYmd(today, d)
        if (!pic.days.publishedWeeks.has(weekOf(date))) continue
        const day = published.filter(s => s.start_time.slice(0, 10) === date)
        if (!day.length) continue   // nobody rostered: closed, or the owner's business
        let block: GapBlock | null = null, kind: 'over' | 'under' | null = null
        const close = () => { if (block && kind) (kind === 'over' ? over : under).push(block); block = null; kind = null }
        const opens = Math.min(...day.map(s => Number(s.start_time.slice(11, 13)))), shuts = Math.max(...day.map(s => (s.end_time.slice(0, 10) > date ? 23 : Math.max(0, Number(s.end_time.slice(11, 13)) - (s.end_time.slice(14, 16) === '00' ? 1 : 0)))))
        for (let h = opens; h <= shuts; h++) {
          const required = plan.find(p => p.date === date && p.hour === h)?.required ?? null
          if (required === null) { close(); continue }
          const ids = [...new Set(onAt(date, h))], gap = ids.length - required, next: 'over' | 'under' | null = gap > 0.4 ? 'over' : gap < -0.4 ? 'under' : null
          if (next !== kind) close()
          if (!next) continue
          if (!block) { block = { date, start_hour: h, end_hour: h + 1, gap: Math.abs(gap), rostered_staff_ids: ids }; kind = next } else {
            const b: GapBlock = block
            b.end_hour = h + 1; b.gap += Math.abs(gap); b.rostered_staff_ids = [...new Set([...b.rostered_staff_ids, ...ids])]
          }
        }
        close()
      }

      // The same block is found again every night until the day comes. Say it once.
      const { data: said, error: saidErr } = await supabaseAdmin
        .from('labour_optimisation_actions')
        .select('action_type,target_date,target_hour_start,created_at,reasoning')
        .eq('business_id', business_id)
        .gte('created_at', new Date(now.getTime() - 21 * 86_400_000).toISOString())
        .limit(1000)
      if (saidErr) note('earlier labour actions read failed', saidErr.message)
      const before = new Set((said ?? []).map(a => `${a.action_type}|${a.target_date ?? ''}|${a.target_hour_start ?? ''}`))
      /** Saves one action. False = it was already said, or could not be saved, so nothing may follow from it. */
      const act = async (row: Record<string, unknown>): Promise<boolean> => {
        const key = `${row.action_type}|${row.target_date ?? ''}|${row.target_hour_start ?? ''}`
        if (saidErr || before.has(key)) return false
        before.add(key)
        const { error } = await supabaseAdmin.from('labour_optimisation_actions').insert({ business_id, ...row })
        if (error) note('labour action was not saved', error.message)
        return !error
      }
      const text = async (staffId: string, message: string) => {
        const to = phones.get(staffId)
        if (!mayText || !to) return
        try { const r = await sendSMS(to, message); if (!r.ok) note('text was not sent', 'the message service refused it') } catch (e) { note('text was not sent', e instanceof Error ? e.message : String(e)) }
      }
      const nameOf = new Map(staff.map(s => [s.id, s])), minutes = (s: { start_time: string; end_time: string }) => (Date.parse(s.end_time.slice(0, 16) + 'Z') - Date.parse(s.start_time.slice(0, 16) + 'Z')) / 60_000
      const hoursThatWeek = (id: string, date: string) => published.filter(s => s.staff_member_id === id && weekOf(s.start_time.slice(0, 10)) === weekOf(date)).reduce((t, s) => t + minutes(s) / 60, 0)

      const decisions: Parameters<typeof this.saveDecisions>[0] = []

      // Anyone with no rate is named. When nobody has one, no dollar claim is made anywhere below.
      if (missing.length) await act({
        action_type: 'pay_rate_missing', staff_member_id: null, target_date: null, target_hour_start: null,
        reasoning: pay.cents === null ? `No wage figures: ${joinNames(missing)} ${missing.length === 1 ? 'has' : 'have'} no pay rate on file. Add a rate on each person’s page.` : missingRateWords(missing),
      })

      // STEP 8: Early finish offers
      for (const block of over) {
        const blockHours = block.end_hour - block.start_hour
        if (blockHours < 1.5) continue
        // Whoever has the most hours that week. There is no score of anyone to go by, and there should not be.
        const target = block.rostered_staff_ids.map(id => nameOf.get(id)).filter((s): s is StaffRate => !!s).sort((a, b) => hoursThatWeek(b.id, block.date) - hoursThatWeek(a.id, block.date) || a.name.localeCompare(b.name))[0]
        if (!target) continue
        const saving = target.cents === null ? null : Math.round(target.cents * blockHours) / 100
        if (saving !== null && saving < 30) continue
        const msg = earlyFinishMessage(target.first, block.date, block.start_hour, block.end_hour, businessName)
        const cost = saving === null ? `What it would save is not known: ${target.name} has no pay rate on file.` : `About $${saving.toFixed(2)} at ${target.first}’s base rate.`
        if (!await act({
          action_type: 'early_finish_offer', staff_member_id: target.id, target_date: block.date, target_hour_start: block.start_hour, target_hour_end: block.end_hour,
          message_sent: msg, reasoning: 'Overstaffed by ' + block.gap.toFixed(1) + ' staff-hours over ' + blockHours + 'h. ' + cost, staff_response: 'pending', labour_cost_saving: saving,
        })) continue
        await text(target.id, msg)
        decisions.push({
          agent_type: 'labour_optimisation', business_id,
          decision_data: { action_type: 'early_finish_offer', staff_name: target.first, date: block.date, start: block.start_hour, end: block.end_hour, saving, no_pay_rate: missing },
          reasoning: 'Overstaffed block detected — early finish offer to ' + target.first + '. ' + cost,
          confidence_score: 0.8,
          projected_impact_cents: saving === null ? 0 : Math.round(saving * 100),
          expires_at: new Date(toAESTStart(block.date, tz)).toISOString(),
        })
      }

      // STEP 9: Shift offers for understaffed blocks
      for (const block of under) {
        const blockHours = block.end_hour - block.start_hour
        if (blockHours < 1 || !people) continue   // with the team unread, "nobody is free" would be a guess
        const start = `${block.date}T${pad(block.start_hour)}:00:00`, end = block.end_hour >= 24 ? `${addDaysYmd(block.date, 1)}T00:00:00` : `${block.date}T${pad(block.end_hour)}:00:00`
        const free = staff.filter(s => !block.rostered_staff_ids.includes(s.id) && !whyNotFree(s.id, start, end, pic!)).sort((a, b) => hoursThatWeek(a.id, block.date) - hoursThatWeek(b.id, block.date) || a.name.localeCompare(b.name))
        const at = { target_date: block.date, target_hour_start: block.start_hour, target_hour_end: block.end_hour }
        if (!free.length) { await act({ action_type: 'understaffed_alert', staff_member_id: null, ...at, reasoning: 'Understaffed by ' + block.gap.toFixed(1) + ' staff-hours — nobody else on the team is free then' }); continue }
        const target = free[0]
        // Award-priced for that exact shift, so a Sunday reads as a Sunday. No rate on file = the pay is left out of the message.
        const priced = await attempt('shift could not be priced', () => payFor(business_id, target.id, [{ id: 'offer', start, end, break_minutes: 0, role: null }])), cents = priced?.get('offer') ?? null
        const dayName = new Date(block.date + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' })
        const msg = 'Hi ' + target.first + '! A shift is available at ' + businessName + ' on ' + dayName + ' ' + formatLocalHour(block.start_hour) + '–' + formatLocalHour(block.end_hour) + '.' + (cents === null ? '' : ' Pay: about $' + (cents / 100).toFixed(2) + ' before tax.') + ' Reply YES to confirm ✅'
        if (!await act({
          action_type: 'shift_offer', staff_member_id: target.id, ...at, message_sent: msg, staff_response: 'pending', labour_cost_saving: 0,
          reasoning: 'Understaffed by ' + block.gap.toFixed(1) + ' staff-hours — ' + target.first + ' is free and has the fewest hours that week.' + (cents === null ? ' The pay is not known: no pay rate on file.' : ''),
        })) continue
        await text(target.id, msg)
      }

      // STEP 10: Wages against today's sales: the same figure as Needs you (award rates, finished shifts and people still on).
      const checked = await attempt('timesheets could not be read', () => loadCheckedDays(business_id, addDaysYmd(today, -1), today, { now }))
      const day = checked ? await attempt('today’s wages could not be worked out', () => labourToday(business_id, today, tz, checked.sheets, now)) : null
      // pct is null when anyone on today has no pay rate, so there is no alert built on a part of the wages.
      if (day && day.pct !== null && day.pct > labourPctThreshold) {
        const alertMsg = 'Labour cost is ' + day.pct.toFixed(1) + '% of today\'s revenue. Target: ' + labourPctThreshold + '%. ' + day.on_now + ' staff clocked in. Options: (1) Send 1 staff home early, (2) Run a flash promotion to increase revenue.'
        const ai = await this.claudeStructured<{ reasoning: string; priority_action: string }>({
          system: 'You are a labour cost advisor for an Australian small business. Give a 1-sentence recommendation prioritising the most impactful action to take right now.',
          user: JSON.stringify({ labour_pct: day.pct.toFixed(1), threshold_pct: labourPctThreshold, revenue_today: Math.round(day.sales), active_staff: day.on_now, wages_today: Math.round(day.wages_cents / 100) }),
          maxTokens: 100, agent_key: 'labour_optimisation', role: 'forecast', business_id,
        })
        const { error: alertErr } = await supabaseAdmin.from('labour_optimisation_actions').insert({ business_id, action_type: 'labour_pct_alert', staff_member_id: null, target_date: today, reasoning: alertMsg, message_sent: alertMsg })
        if (alertErr) note('labour alert was not saved', alertErr.message)
        decisions.push({
          agent_type: 'labour_optimisation', business_id,
          decision_data: { action_type: 'labour_pct_alert', labour_pct: day.pct, threshold: labourPctThreshold, revenue_today: day.sales, active_staff: day.on_now, priority_action: ai?.priority_action },
          reasoning: ai?.reasoning ?? alertMsg,
          confidence_score: 0.95,
          projected_impact_cents: Math.round(((day.pct - labourPctThreshold) / 100) * day.sales * 100),
          expires_at: new Date(now.getTime() + 4 * 3600000).toISOString(),
        })
      }

      // STEP 11: What-if retrospective (only on Sunday, the venue's Sunday)
      if (new Date(today + 'T12:00:00Z').getUTCDay() === 0) {
        const { data: lastWeek, error: lwErr } = await supabaseAdmin
          .from('labour_demand_forecast')
          .select('required_staff_count,actual_staff_count')
          .eq('business_id', business_id)
          .gte('forecast_date', addDaysYmd(today, -7))
          .lt('forecast_date', today)
          .not('actual_revenue', 'is', null)
        if (lwErr) note('last week’s forecast read failed', lwErr.message)
        const rows = (lastWeek ?? []).filter(f => f.actual_staff_count != null && f.required_staff_count != null)
        if (rows.length > 0) {
          let overHours = 0, spare = 0, underHours = 0
          for (const f of rows) {
            const gap = Number(f.actual_staff_count) - Number(f.required_staff_count)
            if (gap > 0.4) { overHours++; spare += gap } else if (gap < -0.4) underHours++
          }
          // Wages for the spare hours only. It also added 15% of sales as "revenue at risk", a figure nothing measured.
          const { error: setErr } = await supabaseAdmin.from('agent_settings').upsert({
            business_id, agent_type: 'labour_optimisation',
            config: { ...settings.config, last_week_potential_saving: pay.cents === null ? null : Math.round(spare * pay.cents) / 100, last_week_overstaffed_hours: overHours, last_week_understaffed_hours: underHours },
          }, { onConflict: 'business_id,agent_type' })
          if (setErr) note('last week’s summary was not saved', setErr.message)
        }
      }

      // STEP 12: Fill in actuals for yesterday
      const yesterday = addDaysYmd(today, -1)
      const { data: open, error: openErr } = await supabaseAdmin
        .from('labour_demand_forecast')
        .select('id,hour_of_day,adjusted_predicted_revenue')
        .eq('business_id', business_id)
        .eq('forecast_date', yesterday)
        .is('actual_revenue', null)
      if (openErr) note('yesterday’s forecast read failed', openErr.message)
      const sold = (open ?? []).length ? await attempt('yesterday’s sales could not be read', () => loadSales(business_id, toAESTStart(yesterday, tz), null)) : null
      if (sold && checked) {
        const took = salesPattern(sold.filter(s => Date.parse(s.created_at) < Date.parse(toAESTStart(today, tz))), tz).byDowHour[new Date(yesterday + 'T12:00:00Z').getUTCDay()] ?? {}
        const done = checked.sheets.filter(s => s.date === yesterday && s.to && s.hours !== null)
        const pieces = done.flatMap(s => spread(s.date, s.from, s.to!, s.hours!, s.pay_cents).map(p => ({ ...p, who: s.staff_member_id ?? s.id })))
        for (const f of open ?? []) {
          const revenue = Math.round((took[Number(f.hour_of_day)] ?? 0) * 100) / 100, here = pieces.filter(p => p.key === `${yesterday}T${pad(Number(f.hour_of_day))}`), said = f.adjusted_predicted_revenue
          const { error: updateErr } = await supabaseAdmin.from('labour_demand_forecast').update({
            actual_revenue: revenue, actual_staff_count: new Set(here.map(p => p.who)).size,
            // What was earned that hour at award rates. One unknown wage makes the hour unknown.
            actual_labour_cost: here.some(p => p.cents === null) ? null : Math.round(here.reduce((t, p) => t + p.cents!, 0)) / 100,
            // It wrote 0 ("never right") for every hour that had sales.
            forecast_accuracy_pct: revenue > 0 && said != null ? Math.round(Math.max(0, 100 - Math.abs(Number(said) - revenue) / revenue * 100) * 10) / 10 : null,
          }).eq('id', f.id).eq('business_id', business_id)
          if (updateErr) note('actuals write-back failed', updateErr.message)
        }
      }

      const savedDecisions = await this.saveDecisions(decisions)
      await this.logRun(business_id, { decisions: savedDecisions, errors, duration_ms: Date.now() - t0 })
      return { decisions: savedDecisions, errors, duration_ms: Date.now() - t0 }
    } catch (e: unknown) {
      note('run stopped', e instanceof Error ? e.message : String(e))
      return { decisions: [], errors, duration_ms: Date.now() - t0 }
    }
  }
}
