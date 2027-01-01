/**
 * FIX-ROUND-3A Phase 5 — facts the Ask council was missing (phone audit 2, N7).
 *
 * "How did I go this week?" (founder test business, 20 Dec) went to the full council and said:
 *   1. "No compliance data (entity type, industry, staff) is set yet" — the owner's dashboard shows a
 *      RETAIL business. In the database `businesses.industry` IS null; every surface treats null as
 *      retail (FIX-HONESTY-1, app/dashboard/page.tsx). The model was handed `industry: null` and no
 *      word that the app treats the business as retail, so it reported "not set" while the owner sees
 *      "Retail". RULE 19: give it the fact, not a prohibition.
 *   2. "Your POS is wired and ready" — it was handed `pos_enabled: true` and nothing else. The
 *      business has 0 products, so nothing can be rung up.
 *   3. "Tomorrow hits 36°C" while the dashboard said tomorrow is rainy — see groupForecastByVenueDay.
 * Pure, so the eval (npm run eval:ask, lane council, kind 'facts') can grade exactly what the
 * council is told.
 */
import { businessNow, addDaysYmd } from '@/lib/date-au'

export interface IdentityFacts {
  industry: string | null
  industry_effective: string
  industry_note?: string
}

/** The app's own default for a missing industry — the same one app/dashboard/page.tsx applies. */
export const DEFAULT_INDUSTRY = 'retail'

export function industryFacts(biz: { industry?: string | null; business_model?: string | null }): IdentityFacts {
  const raw = (biz.industry ?? '').trim() || null
  if (raw) return { industry: raw, industry_effective: raw }
  return {
    industry: null,
    industry_effective: DEFAULT_INDUSTRY,
    industry_note:
      `The owner has not picked an industry, so Aria treats this business as ${DEFAULT_INDUSTRY} — that is what their ` +
      `dashboard shows them. Say it that way ("Aria is treating you as ${DEFAULT_INDUSTRY}"), not as "industry not set".`,
  }
}

export interface PosReadinessInput {
  pos_enabled: boolean
  /** Active products in the catalogue; null = the count could not be read. */
  active_products: number | null
}

/** One sentence about whether the till can actually take a sale. */
export function posReadinessFact(p: PosReadinessInput): string {
  if (!p.pos_enabled) return 'Aria POS is not switched on for this business.'
  if (p.active_products == null) return 'Aria POS is switched on; the product count could not be read, so whether it can take a sale is unknown.'
  if (p.active_products === 0) return 'Aria POS is switched on, but there are 0 active products, so nothing can be rung up until products are added.'
  return `Aria POS is switched on with ${p.active_products} active product${p.active_products === 1 ? '' : 's'}.`
}

/* ── weather ─────────────────────────────────────────────────────────────────────────────── */

export interface OwmForecastItem {
  dt: number
  main: { temp: number; temp_max: number; temp_min: number }
  pop?: number
  weather: Array<{ id: number; description: string }>
}

export interface VenueDayForecast {
  /** "Today" / "Tomorrow" / weekday name — relative to the VENUE's calendar. */
  day: string
  /** The venue calendar date this entry covers. */
  date: string
  /** How many 3-hour forecast slots fell on that date (a partial day says so). */
  slots: number
  temp_high_c: number
  temp_low_c: number
  rain_chance: number
  weather_ids: number[]
  /** The middle slot's weather id and temperature — what the old per-slot condition pick used. */
  mid_weather_id: number
  mid_temp_c: number
  description: string
}

/**
 * Group OpenWeather 3-hour slots by the VENUE's calendar date.
 *
 * Before: `Math.floor((dt - now) / 86400000)` — "Tomorrow" meant "24 to 48 hours from now", not the
 * venue's tomorrow, and other days were named in the server's (UTC) zone. Asked at 8 am, "Tomorrow"
 * ran from tomorrow 8 am to the day after 8 am — so its high and rain chance described a different
 * window from the dashboard card, which reads the calendar day.
 */
export function groupForecastByVenueDay(list: OwmForecastItem[], tz: string | null | undefined, now: Date = new Date()): VenueDayForecast[] {
  const today = businessNow(tz, now).date
  const tomorrow = addDaysYmd(today, 1)
  const byDate = new Map<string, OwmForecastItem[]>()
  for (const item of list ?? []) {
    const d = businessNow(tz, new Date(item.dt * 1000)).date
    const arr = byDate.get(d) ?? []
    arr.push(item)
    byDate.set(d, arr)
  }
  const out: VenueDayForecast[] = []
  for (const [date, items] of [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const day = date === today ? 'Today' : date === tomorrow ? 'Tomorrow'
      : businessNow(tz, new Date(items[0].dt * 1000)).dayName
    const mid = items[Math.floor(items.length / 2)]
    out.push({
      day,
      date,
      slots: items.length,
      temp_high_c: Math.round(Math.max(...items.map(i => i.main.temp_max))),
      temp_low_c: Math.round(Math.min(...items.map(i => i.main.temp_min))),
      rain_chance: Math.round(Math.max(...items.map(i => (i.pop ?? 0) * 100))),
      weather_ids: items.map(i => i.weather[0]?.id ?? 800),
      mid_weather_id: mid.weather[0]?.id ?? 800,
      mid_temp_c: mid.main.temp,
      description: mid.weather[0]?.description ?? '',
    })
  }
  return out
}

/* ── BRAIN-2B P2 — THE VENUE'S CALENDAR, AS FACTS FOR THE MAIN LANE ─────────────────────────────
 *
 * The bench (npm run eval:ask, lane prompt) found the main lane telling the model the date and time
 * in SYDNEY for every venue — `new Date().toLocaleString('en-AU', { timeZone: 'Australia/Sydney' })`
 * — while the context it had already built carried the venue's own date and zone. A Fremantle shop at
 * 10:30 pm Sunday was told it was 1:30 am Monday; at 11 am it was told 2 pm. And nothing in either
 * main-lane prompt said which public holidays are coming in THIS state, when the next BAS is due, or
 * when the shop opens and closes — so a model asked any of those had to guess. RULE 19: hand it the
 * computed fact. Every figure below is computed here, by the code the rest of Aria already uses:
 * venueClock()/venueClockLine() (venue zone + the business's STATE's holidays), quarterForYmd() (the
 * ATO quarter the BAS screens use), and the saved business_hours rows (trading-hours.ts formatting).
 */
import { venueClock, venueClockLine } from '@/lib/aria/venue-clock'
import { quarterForYmd } from '@/lib/agents/bas-agent'
import { ymdDiffDays } from '@/lib/date-au'
import { daySpan, isOvernight, lastNight, DAY_NAMES, formatAuTime, normaliseTime, type HoursRow } from '@/lib/trading-hours'
import { normaliseAuState } from '@/lib/au-public-holidays'

export interface VenueFactsInput {
  timezone: string | null | undefined
  /** businesses.business_state — null when not set (the clock then uses VIC's holidays and SAYS so). */
  state: string | null | undefined
  /** business_hours rows; null = could not be read (unknown), [] = none saved. */
  hours: HoursRow[] | null
  at?: Date
}

const fmtDay = (ymd: string) => {
  const [y, m, d] = ymd.split('-').map(Number)
  return new Intl.DateTimeFormat('en-AU', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(Date.UTC(y, m - 1, d)))
}

/** Today's saved hours and whether the venue is open at this minute. Unknown stays unknown. */
export function tradingHoursFact(hours: HoursRow[] | null, dayName: string, localTime24: string): string {
  if (hours === null) return 'Trading hours: could not be read this turn — do not state opening hours.'
  if (hours.length === 0) return 'Trading hours: not set (none saved in Settings) — never state or guess opening hours.'
  const byDow = new Map(hours.map(h => [h.day_of_week, h]))
  const say = (h: HoursRow | undefined) => {
    if (!h) return 'not set'
    const o = normaliseTime(h.open_time), c = normaliseTime(h.close_time)
    if (h.is_closed) return 'closed'
    return o && c ? `${formatAuTime(o)}–${formatAuTime(c)}` : 'not set'
  }
  const week = [1, 2, 3, 4, 5, 6, 0].map(d => `${DAY_NAMES[d].slice(0, 3)} ${say(byDow.get(d))}`).join('; ')
  const dow = DAY_NAMES.indexOf(dayName as (typeof DAY_NAMES)[number])
  const today = byDow.get(dow)
  let now = ''
  const minute = Number(localTime24.slice(0, 2)) * 60 + Number(localTime24.slice(3, 5)), late = lastNight(hours, dow, minute)
  if (late) now = ` Right now the venue is OPEN on last night's hours (closes ${formatAuTime(normaliseTime(late.row.close_time)!)}).`
  else if (today && !today.is_closed) {
    const o = normaliseTime(today.open_time), c = normaliseTime(today.close_time)
    if (o && c) {
      now = minute >= daySpan(today)!.open && minute < daySpan(today)!.close
        ? ` Right now the venue is OPEN (closes ${formatAuTime(c)} ${isOvernight(today) ? 'tomorrow morning' : 'today'}).`
        : localTime24 < o ? ` Right now the venue is CLOSED (opens ${formatAuTime(o)} today).`
        : ` Right now the venue is CLOSED (closed at ${formatAuTime(c)} today).`
    }
  } else if (today?.is_closed) now = ' The venue is CLOSED all day today.'
  return `Trading hours (saved in Settings): ${week}. Today (${dayName}): ${say(today)}.${now}`
}

/** The lines the main lane hands the model about the venue's calendar. Pure. */
export function venueFactsBlock(i: VenueFactsInput): string {
  const at = i.at ?? new Date()
  const st = normaliseAuState(i.state ?? null)
  const clock = venueClock(i.timezone, at, st ?? 'VIC')
  const hhmm = new Intl.DateTimeFormat('en-AU', { timeZone: clock.timezone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(at)
  const q = quarterForYmd(clock.local_date)
  const due = q.due_date.toISOString().slice(0, 10)
  const lines = [
    venueClockLine(clock),
    st ? `The public holidays in that list are ${st}'s (this business's state).`
      : 'This business has no state saved, so the public holidays in that list are Victoria\'s — say so if asked about a holiday.',
    `BAS: today is in ${q.quarter} (${fmtDay(q.period_start.toISOString().slice(0, 10))} – ${fmtDay(q.period_end.toISOString().slice(0, 10))}). The ATO's quarterly BAS due date for it is ${fmtDay(due)} (${due}), ${ymdDiffDays(clock.local_date, due)} days from today. A tax agent can have different lodgment dates.`,
    tradingHoursFact(i.hours, clock.day_name, hhmm),
  ]
  return lines.join('\n')
}

/** BRAIN-2B P4 — "$9,260.50": how an Australian owner reads an amount (the prompt printed "$9260.50"). */
export function aud(n: number): string {
  return '$' + (Number(n) || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/**
 * BRAIN-2B P4 — which products carry a REAL cost. A margin or profit on the rest is unknown: say so,
 * never estimate one (GROUNDING-TEETH; RULE 19 — the model was never told which costs exist).
 */
export function costCoverageLine(c: { costed: number; total: number; missing: string[] } | null): string {
  if (c === null) return 'Product costs: could not be read this turn — treat every margin as unknown.'
  if (c.total === 0) return 'Product costs: no active products yet — there is no margin to state.'
  if (c.costed === c.total) return `Product costs recorded: ${c.costed} of ${c.total} active products (all costed).`
  const more = c.total - c.costed - c.missing.length
  return `Product costs recorded: ${c.costed} of ${c.total} active products. NO cost recorded for: ${c.missing.join(', ')}${more > 0 ? ` and ${more} more` : ''} — a margin or profit for these is UNKNOWN (say so; never estimate one), and a whole-shop margin cannot be computed while any cost is missing.`
}

/**
 * BRAIN-2B P4 — the constitution's MARKETING CONSENT RULE tells the main lane to quote
 * "marketing_consent_caveat from the business context" and target "marketing_consented_count" — and
 * the main lane's context carried neither ("exists, looks correct, does nothing"). The counts already
 * ride every turn's anchor set (customers_on_record / customers_consented); this states them in the
 * constitution's own example wording. A failed count is unknown, never 0.
 */
export function consentLine(anchorSet: { readonly queries: ReadonlyArray<{ name: string; ran: boolean; anchors: ReadonlyArray<{ value: number }> }> } | null | undefined): string {
  const q = (n: string) => anchorSet?.queries.find(x => x.name === n)
  const total = q('customers_on_record'), consented = q('customers_consented')
  if (!total?.ran || !consented?.ran || !total.anchors.length || !consented.anchors.length) {
    return 'Marketing consent: unknown this turn — do not name an audience size for any campaign.'
  }
  const m = total.anchors[0].value, n = consented.anchors[0].value
  return `Marketing consent: marketing_consented_count=${n}, pos_customer_count=${m}. marketing_consent_caveat: "Only ${n} of your ${m} customers have consented to marketing — your reachable audience is ${n}."`
}

/**
 * BRAIN-2B P4 — a dated national fact, for lanes whose prompt does not carry the main lane's
 * AUSTRALIAN BUSINESS CONTEXT block (the slim lookup lane). Source: ATO small-business newsroom,
 * "the final SG rate increase is coming on 1 July" (read 20 Dec 2026). Update when the law changes.
 */
export const SUPER_GUARANTEE_LINE = 'Super Guarantee: 12% of ordinary time earnings (from 1 July 2025; 11.5% in 2024–25).'
