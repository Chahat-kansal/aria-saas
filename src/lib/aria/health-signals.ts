import { meteoUrl } from '@/lib/weather-address'
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { businessNow } from '@/lib/date-au'
import { resolveBusinessTimezone } from './business-timezone'
import { getBusinessLifecycle, type BusinessLifecycle, type LifecycleStage } from './business-lifecycle'
import { normaliseAuState } from '@/lib/au-public-holidays'
import { readHealth } from './health-read'
import type { Health } from './health-score'
import { venueClock, venueClockLine, formatVenueInstant, type VenueClock } from './venue-clock'

// HEALTH-SIGNALS-1 — diagnostic FACTS so Aria reasons about system state instead of inferring
// "POS broken" from low revenue. These are the verifiable signals; known_unknowns is the explicit
// list of what Aria CANNOT verify (so it asks rather than asserts). No prompt rules — just facts.

export interface PosHealth {
  status: 'OK' | 'DEGRADED' | 'INSUFFICIENT_SAMPLE'
  payment_coverage_pct: number | null
  last_sale_recorded_at: string | null
  last_sync_at: string | null
  /** BRAIN-QUALITY-3 — the two instants above, in the venue's clock with the correct zone label. */
  last_sale_recorded_local?: string | null
  last_sync_local?: string | null
  hours_since_last_sale: number | null
  completed_sales_7d: number
  // I1: corroborating verdict from the daily aria-health-monitor cron (aria_wiring_health_checks)
  wiring_health_status: string | null
  reasoning: string
}

export interface DayOfWeekContext {
  today_dow: string
  today_baseline_revenue: number | null
  today_baseline_rank: number | null // 1 = best day, 7 = worst
  actual_revenue_so_far: number
  deviation_from_baseline_pct: number | null
  reasoning: string
}

export interface DataFreshness {
  last_pos_sync_at: string | null
  last_action_executed_at: string | null
  stale_signals_count: number
  reasoning: string
}

/**
 * BRAIN-QUALITY-3 — the lifecycle fact, as the brain sees it. `stage` is computed from the till
 * (business-lifecycle.ts), never inferred by a model from a $0 figure.
 */
export interface LifecycleSignal {
  stage: LifecycleStage
  stage_fact: string
  completed_sales_total: number
  trading_days: number
  product_count: number
  staff_count: number
  weekly_target_set: boolean
  history_note: string | null
  /** The still-missing steps, in coaching order, each with the real page that does it. */
  next_steps: Array<{ step: string; why: string; page: string }>
}

export interface HealthSignals {
  // (Optional in the TYPE so hand-built fixtures elsewhere keep compiling; computeHealthSignals always sets them.)
/** BRAIN-QUALITY-3 — `unavailable` only when the lifecycle read failed (stated in `reason`). */
  business_lifecycle?: LifecycleSignal | { unavailable: true; reason: string }
  /** BRAIN-QUALITY-3 — the venue's local date/time, zone label and days-until, computed in code. */
  venue_clock?: VenueClock & { summary: string }
  /** M77 — the one health score (health-score.ts), with what it is made of. Absent when it could not be read. */
  health_score?: Health
  pos_health: PosHealth
  day_of_week_context: DayOfWeekContext
  weather_context: { available: false; reason: string } | { available: true; conditions_today: string; temp_c?: number | null; rain_pct?: number | null; as_of?: string | null; historical_rainy_day_revenue_avg: number | null; historical_clear_day_revenue_avg: number | null; rain_factor: number | null; reasoning: string }
  data_freshness: DataFreshness
  known_unknowns: string[]
  // I1: every numeric the signals expose — route.ts spreads these into _anchor_values for V2 Check 6
  _anchor_numbers: number[]
  computed_at: string
}

const DOW_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

// created_at is UTC timestamptz. BRAIN-QUALITY-3: bucketed in the VENUE's zone through date-au
// (was a fixed +10h, which put every 23:00–24:00 AEDT sale on the next day for half the year).
function aestParts(iso: string, tz: string): { dateKey: string; dow: number } {
  const dateKey = businessNow(tz, new Date(iso)).date
  return { dateKey, dow: new Date(dateKey + 'T00:00:00Z').getUTCDay() }
}

const KNOWN_UNKNOWNS: string[] = [
  'Whether the shop was physically open today',
  'Whether staff were present',
  'Whether there was a local event, closure, or disruption',
  'Whether a payment provider had an outage today',
  'Whether marketing/promo was running',
  'Whether private events / catering / wholesale moved revenue off-POS',
]

/**
 * BRAIN-QUALITY-3 — what genuinely cannot be verified depends on the stage. For a business that has
 * never recorded a sale, "whether the shop was open today" is not an unknown worth raising: there is
 * no trading in Aria to explain. The live brief turned that list item into four URGENT cards asking
 * a brand-new owner whether they had opened. The one real unknown in setup is whether the business
 * already trades somewhere Aria cannot see — which is exactly what the import/connect steps answer.
 */
export function knownUnknownsFor(stage: LifecycleStage | null): string[] {
  if (stage === 'setup') {
    return ['Whether this business already trades outside Aria (paper, another till or another POS) — any such sales are not in Aria yet; importing history or connecting that POS would bring them in']
  }
  return KNOWN_UNKNOWNS
}

/** BRAIN-QUALITY-3 — the lifecycle + clock facts as prompt lines (council pointer + morning cron). */
export function lifecycleClockFacts(h: { health_score?: { line: string }; business_lifecycle?: unknown; venue_clock?: { summary?: string } }): string {
  const lines: string[] = []
  if (h.venue_clock?.summary) lines.push('VENUE_CLOCK: ' + h.venue_clock.summary)
  if (h.health_score) lines.push('HEALTH_SCORE: ' + h.health_score.line + ' This is the only health score there is.')
  const lc = h.business_lifecycle as { stage?: string; stage_fact?: string; history_note?: string | null; next_steps?: Array<{ step: string; page: string }> } | undefined
  if (lc?.stage && lc.stage_fact) {
    lines.push('BUSINESS_STAGE: ' + lc.stage + ' — ' + lc.stage_fact)
    if (lc.history_note) lines.push('HISTORY: ' + lc.history_note)
    if (lc.stage === 'setup' && lc.next_steps?.length) {
      lines.push('SETUP_STEPS_REMAINING (in order): ' + lc.next_steps.map((s, i) => (i + 1) + '. ' + s.step + ' (' + s.page + ')').join('; '))
    }
  }
  return lines.join('\n')
}

/** Pure: the lifecycle as the brain sees it (owner words + real pages; no internal keys). */
export function toLifecycleSignal(lc: BusinessLifecycle): LifecycleSignal {
  return {
    stage: lc.stage,
    stage_fact: lc.stage_fact,
    completed_sales_total: lc.completed_sales_total,
    trading_days: lc.trading_days,
    product_count: lc.product_count,
    staff_count: lc.staff_count,
    weekly_target_set: lc.weekly_target_set,
    history_note: lc.history_note,
    next_steps: lc.next_steps.map(s => ({ step: s.label, why: s.why, page: s.href })),
  }
}

export async function computeHealthSignals(businessId: string): Promise<HealthSignals> {
  const now = Date.now()
  // BRAIN-QUALITY-3 — the venue's zone (cached 10 min) and the lifecycle fact (cached 5 min).
  const tz = await resolveBusinessTimezone(businessId)
  const lifecyclePromise = getBusinessLifecycle(businessId, tz).then(
    lc => lc,
    (e: Error) => { console.error('[health-signals] lifecycle read failed:', e.message); return e },
  )
  const healthP = readHealth(supabaseAdmin, businessId, now).catch(() => undefined)
  const since7d = new Date(now - 7 * 86400000).toISOString()
  const since56d = new Date(now - 56 * 86400000).toISOString()
  const todayKey = businessNow(tz, new Date(now)).date
  const todayDow = new Date(todayKey + 'T00:00:00Z').getUTCDay()

  const [covRes, lastSaleRes, sales56Res, lastActionRes, wiringRes, signalRes, bizLocRes, weatherCacheRes] = await Promise.all([
    supabaseAdmin.rpc('wh_payments_coverage', { p_business_id: businessId, p_since: since7d }).then(r => r, () => ({ data: null })),
    supabaseAdmin.from('pos_sales').select('created_at').eq('business_id', businessId).eq('status', 'completed').order('created_at', { ascending: false }).limit(1).maybeSingle().then(r => r, () => ({ data: null })),
    allRows(supabaseAdmin.from('pos_sales').select('total_amount, created_at').eq('business_id', businessId).eq('status', 'completed').gte('created_at', since56d).order('id')).then(r => r, () => ({ data: null })),
    supabaseAdmin.from('aria_actions').select('updated_at').eq('business_id', businessId).eq('status', 'completed').order('updated_at', { ascending: false }).limit(1).maybeSingle().then(r => r, () => ({ data: null })),
    // I1: existing precomputed health checks (daily aria-health-monitor cron) — newest 20 across check_names
    supabaseAdmin.from('aria_wiring_health_checks').select('check_name, status, value, checked_at').eq('business_id', businessId).order('checked_at', { ascending: false }).limit(20).then(r => r, () => ({ data: null })),
    // I1: existing signal cache — for stale-signal counting + active signal awareness
    supabaseAdmin.from('aria_signal_cache').select('signal_type, expires_at').eq('business_id', businessId).then(r => r, () => ({ data: null })),
    // I1: business location for weather + cache-first weather signal (6h TTL)
    supabaseAdmin.from('businesses').select('lat, lng, business_state').eq('id', businessId).maybeSingle().then(r => r, () => ({ data: null })),
    supabaseAdmin.from('aria_signal_cache').select('payload, expires_at').eq('business_id', businessId).eq('signal_type', 'weather_today').gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle().then(r => r, () => ({ data: null })),
  ])

  const health_score = await healthP

  // I1: latest wiring check per check_name (rows are newest-first)
  const wiringRows = (wiringRes.data ?? []) as Array<{ check_name: string; status: string | null; value: number | null; checked_at: string | null }>
  const latestCheck = new Map<string, { status: string | null; value: number | null; checked_at: string | null }>()
  for (const r of wiringRows) if (!latestCheck.has(r.check_name)) latestCheck.set(r.check_name, { status: r.status, value: r.value, checked_at: r.checked_at })
  const wiringCoverageCheck = latestCheck.get('payments_coverage_pct')
  const lastHealthCheckAt = wiringRows[0]?.checked_at ?? null

  // I1: stale signals = cached signals already past expiry
  const signalRows = (signalRes.data ?? []) as Array<{ signal_type: string; expires_at: string }>
  const staleSignalsCount = signalRows.filter(s => new Date(s.expires_at).getTime() < now).length

  // ── pos_health ───────────────────────────────────────────────────────────
  const covRow = (covRes.data as Array<{ total_sales: number; paid_sales: number }> | null)?.[0]
  const completed7 = covRow ? Number(covRow.total_sales) : 0
  const paid7 = covRow ? Number(covRow.paid_sales) : 0
  const coveragePct = completed7 > 0 ? +((paid7 / completed7) * 100).toFixed(1) : null
  const lastSaleAt = (lastSaleRes.data as { created_at?: string } | null)?.created_at ?? null
  const hoursSinceLastSale = lastSaleAt ? +((now - new Date(lastSaleAt).getTime()) / 3600000).toFixed(1) : null

  let posStatus: PosHealth['status']
  let posReason: string
  if (completed7 < 5) {
    posStatus = 'INSUFFICIENT_SAMPLE'
    posReason = `Only ${completed7} completed sales in the last 7 days — too small a sample to draw any POS-health conclusion. Low revenue here does NOT imply a broken POS.`
  } else if (completed7 >= 10 && coveragePct != null && coveragePct < 95) {
    posStatus = 'DEGRADED'
    posReason = `Payment coverage is ${coveragePct}% on ${completed7} completed sales (≥10 sample) — below the 95% healthy threshold. Worth investigating payment recording.`
  } else if (coveragePct != null && coveragePct >= 95 && (hoursSinceLastSale == null || hoursSinceLastSale < 48)) {
    posStatus = 'OK'
    posReason = `${coveragePct}% payment coverage on ${completed7} completed sales; last sale ${hoursSinceLastSale != null ? hoursSinceLastSale + 'h ago' : 'unknown'} — POS is healthy.`
  } else {
    posStatus = 'OK'
    posReason = `${coveragePct != null ? coveragePct + '% payment coverage on ' + completed7 + ' completed sales' : completed7 + ' completed sales'}${hoursSinceLastSale != null && hoursSinceLastSale >= 48 ? `; quiet (last sale ${hoursSinceLastSale}h ago)` : ''} — no evidence of a POS fault. Quiet trade is not a system failure.`
  }

  const pos_health: PosHealth = {
    status: posStatus,
    payment_coverage_pct: coveragePct,
    last_sale_recorded_at: lastSaleAt,
    last_sync_at: wiringCoverageCheck?.checked_at ?? null, // the daily payments check only: a last sale is not a sync
    last_sale_recorded_local: formatVenueInstant(lastSaleAt, tz, new Date(now)),
    last_sync_local: formatVenueInstant(wiringCoverageCheck?.checked_at ?? null, tz, new Date(now)),
    hours_since_last_sale: hoursSinceLastSale,
    completed_sales_7d: completed7,
    wiring_health_status: wiringCoverageCheck?.status ?? null, // I1: daily cron's green/amber/red corroboration
    reasoning: posReason + (wiringCoverageCheck?.status ? ` (daily wiring check: ${wiringCoverageCheck.status})` : ''),
  }

  // ── day_of_week_context ──────────────────────────────────────────────────
  const rows56 = (sales56Res.data ?? []) as Array<{ total_amount: number | null; created_at: string }>
  const dayAgg = new Map<string, { tot: number; dow: number }>()
  for (const r of rows56) {
    const { dateKey, dow } = aestParts(r.created_at, tz)
    const cur = dayAgg.get(dateKey) ?? { tot: 0, dow }
    cur.tot += Number(r.total_amount ?? 0); dayAgg.set(dateKey, cur)
  }
  const dowSums = new Map<number, { tot: number; days: number }>()
  let actualToday = 0
  for (const [dateKey, agg] of dayAgg.entries()) {
    if (dateKey === todayKey) { actualToday = agg.tot; continue } // today excluded from its own baseline
    const cur = dowSums.get(agg.dow) ?? { tot: 0, days: 0 }
    cur.tot += agg.tot; cur.days += 1; dowSums.set(agg.dow, cur)
  }
  const dowAvgs: Array<{ dow: number; avg: number }> = []
  for (const [dow, s] of dowSums.entries()) dowAvgs.push({ dow, avg: s.days > 0 ? s.tot / s.days : 0 })
  dowAvgs.sort((a, b) => b.avg - a.avg) // best first
  const todayBaseline = dowSums.get(todayDow) && dowSums.get(todayDow)!.days > 0
    ? +(dowSums.get(todayDow)!.tot / dowSums.get(todayDow)!.days).toFixed(2) : null
  const todayRank = todayBaseline != null ? (dowAvgs.findIndex(d => d.dow === todayDow) + 1) || null : null
  const deviationPct = (todayBaseline != null && todayBaseline > 0)
    ? +(((actualToday - todayBaseline) / todayBaseline) * 100).toFixed(1) : null
  const day_of_week_context: DayOfWeekContext = {
    today_dow: DOW_NAMES[todayDow],
    today_baseline_revenue: todayBaseline,
    today_baseline_rank: todayRank,
    actual_revenue_so_far: +actualToday.toFixed(2),
    deviation_from_baseline_pct: deviationPct,
    reasoning: todayBaseline != null
      ? `${DOW_NAMES[todayDow]} averages $${todayBaseline.toFixed(2)} historically${todayRank ? ` (rank ${todayRank}/${dowAvgs.length} by revenue)` : ''}. Today's $${actualToday.toFixed(2)} is ${deviationPct != null ? deviationPct + '% vs that baseline' : 'within range'}.`
      : `Not enough ${DOW_NAMES[todayDow]} history in the last 56 days to set a baseline.`,
  }
  // I1: cache the 56-day DOW baselines (24h TTL) under a DEDICATED signal_type so we don't clobber
  // signal-engine's existing 'day_of_week_pattern' payload (which caches this-week anomalies, not baselines).
  if (dowAvgs.length > 0) {
    void supabaseAdmin.from('aria_signal_cache').upsert({
      business_id: businessId, signal_type: 'dow_baseline_health', cache_key: `${businessId}:dow_baseline_health`,
      payload: { by_dow: dowAvgs.map(d => ({ dow: DOW_NAMES[d.dow], avg: +d.avg.toFixed(2) })), computed_at: new Date().toISOString() },
      expires_at: new Date(now + 24 * 3600000).toISOString(),
    }, { onConflict: 'cache_key' }).then(undefined, () => {})
  }

  // ── weather_context (I1): cache-first (aria_signal_cache 'weather_today', 2h TTL) → open-meteo ──
  // Gated on businesses.lat/lng; no location → unavailable (never blocks). No new dependency:
  // open-meteo is a free HTTP fetch already used by the agent layer. I3-FIX: TTL 6h→2h + as_of stamp
  // so any surface can render "as of HH:MM" and stale weather is refreshed sooner.
  const weatherAsOf = new Date(now).toISOString()
  let weather_context: HealthSignals['weather_context'] = { available: false, reason: 'no_location' }
  const loc = bizLocRes.data as { lat?: number | null; lng?: number | null } | null
  const cachedWeather = (weatherCacheRes.data as { payload?: { conditions_today: string; temp_c: number | null; rain_pct: number | null; as_of?: string | null } } | null)?.payload
  if (cachedWeather) {
    weather_context = {
      available: true,
      conditions_today: cachedWeather.conditions_today,
      temp_c: cachedWeather.temp_c ?? null,
      rain_pct: cachedWeather.rain_pct ?? null,
      as_of: cachedWeather.as_of ?? null,
      historical_rainy_day_revenue_avg: null,
      historical_clear_day_revenue_avg: null,
      rain_factor: null,
      reasoning: `Today: ${cachedWeather.conditions_today}${cachedWeather.temp_c != null ? ` (${cachedWeather.temp_c}°C)` : ''} (cached${cachedWeather.as_of ? ` as of ${formatVenueInstant(cachedWeather.as_of, tz, new Date(now))}` : ''}).`,
    }
  } else if (loc && loc.lat != null && loc.lng != null) {
    try {
      const wUrl = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lng}&current=temperature_2m,precipitation,weather_code&timezone=Australia%2FSydney&forecast_days=1`
      const wRes = await fetch(meteoUrl(wUrl), { signal: AbortSignal.timeout(4000) })
      if (wRes.ok) {
        const wj = await wRes.json() as { current?: { temperature_2m?: number; precipitation?: number; weather_code?: number } }
        const code = wj.current?.weather_code
        const tempC = wj.current?.temperature_2m ?? null
        const precip = wj.current?.precipitation ?? 0
        const desc = code == null ? 'unknown' : code === 0 ? 'clear' : code <= 3 ? 'partly cloudy' : code <= 48 ? 'overcast/fog' : code <= 67 ? 'rain' : code <= 82 ? 'showers' : 'storms'
        const conditions = `${desc}${tempC != null ? ` ${Math.round(tempC)}°C` : ''}${precip > 0 ? `, ${precip}mm rain` : ''}`
        const rainPct = code != null && code >= 51 ? 80 : code != null && code >= 45 ? 30 : 0
        weather_context = {
          available: true, conditions_today: conditions, temp_c: tempC, rain_pct: rainPct, as_of: weatherAsOf,
          historical_rainy_day_revenue_avg: null, historical_clear_day_revenue_avg: null, rain_factor: null,
          reasoning: `Today: ${conditions} (as of ${formatVenueInstant(weatherAsOf, tz, new Date(now))}).`,
        }
        // I3-FIX: cache 2h (fire-and-forget) so subsequent chats reuse it but stale weather refreshes sooner
        void supabaseAdmin.from('aria_signal_cache').upsert({
          business_id: businessId, signal_type: 'weather_today', cache_key: `${businessId}:weather_today`,
          payload: { conditions_today: conditions, temp_c: tempC, rain_pct: rainPct, as_of: weatherAsOf },
          expires_at: new Date(now + 2 * 3600000).toISOString(),
        }, { onConflict: 'cache_key' }).then(undefined, () => {})
      }
    } catch { /* open-meteo unreachable — stays unavailable */ }
  }

  // ── data_freshness ───────────────────────────────────────────────────────
  const lastActionAt = (lastActionRes.data as { updated_at?: string } | null)?.updated_at ?? null
  const data_freshness: DataFreshness = {
    last_pos_sync_at: lastSaleAt,
    last_action_executed_at: lastActionAt,
    stale_signals_count: staleSignalsCount, // I1: real count from aria_signal_cache
    reasoning: (lastSaleAt
      ? `Sales are rung up on Aria's own till, so there is no sync to break. Newest completed sale ${hoursSinceLastSale != null ? hoursSinceLastSale + 'h ago' : 'unknown'}; last executed action ${lastActionAt ? new Date(lastActionAt).toISOString().slice(0, 10) : 'none'}.`
      : 'No completed sales recorded — cannot assess data freshness.')
      + ` ${staleSignalsCount} stale cached signals${lastHealthCheckAt ? `; last health check ${new Date(lastHealthCheckAt).toISOString().slice(0, 10)}` : ''}.`,
  }

  // I1: every numeric the signals expose → _anchor_values (so V2 Check 6 validates any derived figure)
  const weatherTemp = weather_context.available ? (weather_context.temp_c ?? null) : null
  const anchorNumbers = [
    coveragePct, completed7, hoursSinceLastSale,
    todayBaseline, todayRank, +actualToday.toFixed(2), deviationPct,
    staleSignalsCount, weatherTemp,
    ...[...latestCheck.values()].map(c => c.value),
  ].filter((n): n is number => typeof n === 'number' && isFinite(n))

  // ── BRAIN-QUALITY-3: lifecycle + venue clock ──────────────────────────
  const lc = await lifecyclePromise
  const business_lifecycle: HealthSignals['business_lifecycle'] = lc instanceof Error
    ? { unavailable: true, reason: 'The setup/lifecycle read failed this turn — do not assume the business is new or established.' }
    : toLifecycleSignal(lc)
  // BRAIN-2B P2 — the business's OWN state's holidays (was always Victoria's: no state was passed).
  const bizState = normaliseAuState((bizLocRes.data as { business_state?: string | null } | null)?.business_state ?? null)
  const clock = venueClock(tz, new Date(now), bizState ?? 'VIC')
  const venue_clock = { ...clock, summary: venueClockLine(clock) }
  if (!(lc instanceof Error)) {
    anchorNumbers.push(lc.completed_sales_total, lc.trading_days, lc.product_count, lc.staff_count)
    if (lc.days_since_created != null) anchorNumbers.push(lc.days_since_created)
  }
  for (const u of clock.upcoming_dates) anchorNumbers.push(u.days_until)

  if (health_score) anchorNumbers.push(...[health_score.score, ...health_score.parts.map(p => p.points_off)].filter((n): n is number => typeof n === 'number'))

  return {
    health_score,
    business_lifecycle,
    venue_clock,
    pos_health,
    day_of_week_context,
    weather_context,
    data_freshness,
    known_unknowns: knownUnknownsFor(lc instanceof Error ? null : lc.stage),
    _anchor_numbers: anchorNumbers,
    computed_at: new Date().toISOString(),
  }
}
