import { meteoUrl } from '@/lib/weather-address'
import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { venueDayStart } from './venue-day'
import { storedTaskType, taskKind } from './task-kind'
import type { SupabaseClient } from '@supabase/supabase-js'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { reorderSuggestions } from '@/lib/inventory/buying'
import { tempStatus, expiryGroundTruth } from '@/lib/inventory/fresh'
import { computeAvT } from '@/lib/inventory/avt'
import { latestDailyScoredAt } from '@/lib/inventory/daily-scores'
import { businessToday } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { periodRange } from '@/lib/inventory/reports'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'

// INV-6 — guidance (Tanpin-Kanri). Aria forms GROUNDED hypotheses from POS + weather + day, turns them into staff
// tasks (inventory_tasks — reused), staff complete them (attributed). GROUNDING-TEETH: every "why" traces to a
// real row; a thin signal is stated as thin, never fabricated. Velocity from product_performance_scores; weather
// = tomorrow's forecast × THIS business's own rain↔sales history (≥14 matched days, ≥3 rain/dry, else "insufficient").

const aestDate = (d = new Date()): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)

// ── weather ───────────────────────────────────────────────────────────────────────────────────────────────
export interface WeatherInsight {
  forecast_rain_pct: number | null
  sufficient: boolean
  matched_days: number
  rain_days: number
  dry_days: number
  rain_lift_pct: number | null   // signed: (avg sales on rain days − dry) / dry
  reason: string | null
}

async function bizCoords(sb: SupabaseClient, businessId: string): Promise<{ lat: number; lng: number }> {
  const { data } = await sb.from('businesses').select('lat, lng').eq('id', businessId).maybeSingle()
  const lat = Number(data?.lat); const lng = Number(data?.lng)
  return { lat: Number.isFinite(lat) ? lat : -37.8136, lng: Number.isFinite(lng) ? lng : 144.9631 } // Melbourne default
}
async function openMeteo(url: string): Promise<{ daily?: Record<string, unknown[]> } | null> {
  try { const r = await fetch(meteoUrl(url), { signal: AbortSignal.timeout(5000) }); if (!r.ok) return null; return await r.json() } catch { return null }
}

/** Tomorrow's forecast rain chance × the business's OWN 30-day rain↔revenue correlation. Grounded or honest-thin. */
export async function weatherInsight(sb: SupabaseClient, businessId: string): Promise<WeatherInsight> {
  const { lat, lng } = await bizCoords(sb, businessId)
  const base = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}&timezone=Australia%2FMelbourne`
  const [fc, hist] = await Promise.all([
    openMeteo(`${base}&daily=precipitation_probability_max&forecast_days=2`),
    openMeteo(`${base}&daily=precipitation_sum&past_days=30&forecast_days=0`),
  ])
  const probs = (fc?.daily?.precipitation_probability_max as number[] | undefined) ?? []
  const forecastRain = probs.length > 1 ? Math.round(Number(probs[1]) || 0) : (probs.length ? Math.round(Number(probs[0]) || 0) : null)

  const empty = { forecast_rain_pct: forecastRain, sufficient: false, matched_days: 0, rain_days: 0, dry_days: 0, rain_lift_pct: null }
  const dates = (hist?.daily?.time as string[] | undefined) ?? []
  const precip = (hist?.daily?.precipitation_sum as number[] | undefined) ?? []
  if (!dates.length) return { ...empty, reason: 'weather history unavailable' }
  const rainByDay = new Map<string, number>()
  dates.forEach((d, i) => rainByDay.set(d, Number(precip[i]) || 0))

  // daily revenue, last 30 days (AEST day buckets)
  const since = new Date(Date.now() - 31 * 86400_000).toISOString()
  const { data: sales } = await allRows(sb.from('pos_sales').select('total_amount, created_at').eq('business_id', businessId).eq('status', 'completed').gte('created_at', since).order('id'))
  const revByDay = new Map<string, number>()
  for (const s of sales ?? []) revByDay.set(aestDate(new Date(s.created_at as string)), (revByDay.get(aestDate(new Date(s.created_at as string))) ?? 0) + (Number(s.total_amount) || 0))

  const matched = [...rainByDay.keys()].filter(d => revByDay.has(d))
  if (matched.length < 14) return { ...empty, matched_days: matched.length, reason: `insufficient history (${matched.length}/14 matched days)` }
  const rainDays = matched.filter(d => (rainByDay.get(d) ?? 0) > 1)
  const dryDays = matched.filter(d => (rainByDay.get(d) ?? 0) <= 1)
  if (rainDays.length < 3 || dryDays.length < 3) return { ...empty, matched_days: matched.length, rain_days: rainDays.length, dry_days: dryDays.length, reason: 'not enough rain/dry split to correlate' }
  const avg = (ds: string[]) => ds.reduce((s, d) => s + (revByDay.get(d) ?? 0), 0) / ds.length
  const avgRain = avg(rainDays); const avgDry = avg(dryDays)
  const lift = avgDry > 0 ? Math.round(((avgRain - avgDry) / avgDry) * 1000) / 10 : null
  return { forecast_rain_pct: forecastRain, sufficient: true, matched_days: matched.length, rain_days: rainDays.length, dry_days: dryDays.length, rain_lift_pct: lift, reason: null }
}

// ── velocity ──────────────────────────────────────────────────────────────────────────────────────────────
export interface VelocitySignal { product_id: string; name: string; velocity_vs_avg: number; pct: number; abc_tier: string }
export async function velocitySignals(sb: SupabaseClient, businessId: string, min = 1.2, limit = 5): Promise<VelocitySignal[]> {
  const scoredAt = await latestDailyScoredAt(sb, businessId)
  if (!scoredAt) return []
  const { data: scores } = await sb.from('product_performance_scores')
    .select('product_id, velocity_vs_avg, abc_tier').eq('business_id', businessId).eq('scored_at', scoredAt)
    .gte('velocity_vs_avg', min).order('velocity_vs_avg', { ascending: false }).limit(limit)
  const ids = (scores ?? []).map(s => s.product_id as string)
  if (!ids.length) return []
  const { data: prods } = await allRowsFor(ids, some => sb.from('pos_products').select('id, name').in('id', some).order('id'))
  const names = new Map((prods ?? []).map(p => [p.id as string, p.name as string]))
  return (scores ?? []).map(s => ({ product_id: s.product_id as string, name: names.get(s.product_id as string) ?? 'Item', velocity_vs_avg: Number(s.velocity_vs_avg) || 0, pct: Math.round(((Number(s.velocity_vs_avg) || 1) - 1) * 100), abc_tier: (s.abc_tier as string) ?? 'C' }))
}

const DAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** Generate (idempotently, once/day) the velocity + weather + demand-DOW + slow-mover tasks — the signals the
 *  INV-STAFF-APP-2 base generator (par/cycle/expiry) doesn't cover. Never duplicates: per-product tasks dedupe
 *  on the product constraint; product-less tasks are guarded by explicit "exists today" checks. Returns what
 *  was added. GROUNDING-TEETH: every "why" traces to a real row — empty list > busywork. */
export async function generateGuidanceTasks(sb: SupabaseClient, businessId: string, outletIdIn?: string | null): Promise<{ velocity_added: number; weather_added: number; waste_task_added: number; expiry_task_added: number; demand_dow_added: number; slow_mover_added: number; weather: WeatherInsight | null }> {
  const outletId = await resolveOutletId(sb, businessId, outletIdIn ?? null)
  const due = aestDate()
  const { data: existingRows, error: existingErr } = await sb.from('inventory_tasks').select('task_type, title').eq('business_id', businessId).eq('due_date', due).in('task_type', ['velocity', 'weather', 'waste', 'expiring'])
  if (existingErr) throw new Error('today\'s tasks could not be read: ' + existingErr.message) // guessing "none yet" would add them all twice
  const existing = (existingRows ?? []).map(t => ({ task_type: taskKind(t as { task_type: string; title: string }) }))
  const haveVel = (existing ?? []).some(t => t.task_type === 'velocity')
  const haveWx = (existing ?? []).some(t => t.task_type === 'weather')
  const haveWaste = (existing ?? []).some(t => t.task_type === 'waste')
  const haveExpiry = (existing ?? []).some(t => t.task_type === 'expiry_risk')
  const haveDow = (existing ?? []).some(t => t.task_type === 'demand_dow')
  const haveSlow = (existing ?? []).some(t => t.task_type === 'slow_mover')

  let velAdded = 0
  if (!haveVel) {
    const vs = await velocitySignals(sb, businessId, 1.2, 3).catch((e: Error) => { console.error('[guidance]', e.message); return [] as VelocitySignal[] }) // the other tasks do not wait on it
    if (vs.length) {
      const inserts = vs.map(v => ({
        business_id: businessId, outlet_id: outletId, task_type: 'velocity', product_id: v.product_id,
        title: `Check prep stock — ${v.name}`,
        detail: `Velocity ${v.pct >= 0 ? '+' : ''}${v.pct}% vs baseline · Class-${v.abc_tier}`,
        hypothesis: `${v.name} is selling ${v.pct >= 0 ? '+' : ''}${v.pct}% vs its baseline (product_performance_scores) — a fast mover; make sure prep/stock keeps up.`,
        priority: 22, generated_by: 'aria', due_date: due,
      }))
      const { error } = await sb.from('inventory_tasks').upsert(inserts, { onConflict: 'business_id,outlet_id,product_id,task_type,due_date', ignoreDuplicates: true })
      if (!error) velAdded = inserts.length
    }
  }

  let wxAdded = 0
  let wi: WeatherInsight | null = null
  if (!haveWx) {
    wi = await weatherInsight(sb, businessId)
    const rain = wi.forecast_rain_pct
    // only a GROUNDED weather task: clear forecast + sufficient own-history correlation + a meaningful lift.
    if (rain != null && rain >= 50 && wi.sufficient && wi.rain_lift_pct != null && Math.abs(wi.rain_lift_pct) >= 8) {
      const lift = wi.rain_lift_pct
      const action = lift < 0 ? 'trim fresh prep / baked goods to cut waste' : 'stock up — esp. hot/weather-driven items'
      const { error } = await sb.from('inventory_tasks').insert({
        business_id: businessId, outlet_id: outletId, task_type: 'weather', product_id: null,
        title: 'Prep for tomorrow’s weather',
        detail: `Rain ${rain}% forecast · your rain-day sales run ${lift >= 0 ? '+' : ''}${lift}%`,
        hypothesis: `Rain ${rain}% tomorrow · on rain days (last ${wi.matched_days} days, ${wi.rain_days} rain/${wi.dry_days} dry) your sales averaged ${lift >= 0 ? '+' : ''}${lift}% vs dry — ${action}.`,
        priority: 24, generated_by: 'aria', due_date: due,
      })
      if (!error) wxAdded = 1
    }
  }
  // Waste Tanpin task: emit once/day when one product clearly dominates 7d waste by cost ($3+ and ≥2× avg others).
  // Grounded: $ and reason come from real pos_waste_log rows, never fabricated.
  let wasteTaskAdded = 0
  if (!haveWaste) {
    const waste7Start = new Date(Date.now() - 7 * 86400_000).toISOString()
    const { data: wasteW } = await allRows(sb.from('pos_waste_log')
      .select('product_name, cost_cents, reason').eq('business_id', businessId)
      .gte('recorded_at', waste7Start).order('id'))
    const wByProduct = new Map<string, { name: string; cents: number; reason: string }>()
    for (const w of wasteW ?? []) {
      const n = (w.product_name as string | null) ?? 'Item'
      const c = wByProduct.get(n) ?? { name: n, cents: 0, reason: (w.reason as string | null) ?? 'other' }
      c.cents += Number(w.cost_cents) || 0
      wByProduct.set(n, c)
    }
    const wTop = [...wByProduct.values()].filter(w => w.cents > 0).sort((a, b) => b.cents - a.cents)
    if (wTop.length >= 1) {
      const top = wTop[0]
      const restCents = wTop.slice(1).reduce((s, w) => s + w.cents, 0)
      const avgRest = wTop.length > 1 ? restCents / (wTop.length - 1) : 0
      if (top.cents >= 300 && (avgRest === 0 || top.cents >= 2 * avgRest)) {
        const reasonCode = top.reason.startsWith('other:') ? 'other' : top.reason
        const topDollars = (top.cents / 100).toFixed(2)
        const { error } = await sb.from('inventory_tasks').insert({
          business_id: businessId, outlet_id: outletId, task_type: 'waste', product_id: null,
          title: 'Reduce ' + top.name + ' waste',
          detail: '$' + topDollars + ' lost this week · reason: ' + reasonCode,
          hypothesis: top.name + ' is your biggest waste source over the last 7 days — $' + topDollars + ' lost (logged as ' + reasonCode + '). Review prep quantities, storage conditions, or portion sizes to cut this loss.',
          priority: 23, generated_by: 'aria', due_date: due, status: 'open',
        })
        if (error) console.error('[guidance] waste task not saved:', error.message)
        else wasteTaskAdded = 1
      }
    }
  }
  // Expiry-risk Tanpin task: fire once/day when ≥$5 of near-window/expired stock exists with known cost.
  // Grounded: $ and product name come from real pos_product_batches × cost_price, never fabricated.
  let expiryTaskAdded = 0
  if (!haveExpiry) {
    const expiry = await expiryGroundTruth(sb, businessId)
    if (expiry.expiry_at_risk_dollars != null && expiry.expiry_at_risk_dollars >= 5) {
      const riskStr = '$' + expiry.expiry_at_risk_dollars.toFixed(0)
      const prodLabel = expiry.highest_at_risk_product ? ' — ' + expiry.highest_at_risk_product + ' is highest' : ''
      const { error } = await sb.from('inventory_tasks').insert({
        business_id: businessId, outlet_id: outletId, task_type: storedTaskType('expiry_risk'), product_id: null,
        title: 'Review expiring stock · ' + riskStr + ' at risk',
        detail: riskStr + ' of stock expires within 7 days' + prodLabel,
        hypothesis: riskStr + ' of tracked stock expires within the next 7 days' + prodLabel + '. Review the Expiring tab, action any expired batches as waste, and flag items for markdown where appropriate.',
        priority: 25, generated_by: 'aria', due_date: due, status: 'open',
      })
      if (error) console.error('[guidance] expiry task not saved:', error.message)
      else expiryTaskAdded = 1
    }
  }
  // Demand-DOW task: products that sell ≥25% more on today's weekday vs other days (last 8 weeks).
  // Grounded: ≥3 occurrences of this weekday. PROPOSE ONLY — no stock writes.
  let dowAdded = 0
  if (!haveDow) {
    const todayAest = aestDate()
    const todayAestWd = new Date(todayAest + 'T12:00:00Z').getDay()
    const since56 = new Date(Date.now() - 56 * 86400_000).toISOString()
    const { data: saleItems } = await allRows(sb.from('pos_sale_items')
      .select('product_id, quantity, created_at')
      .eq('business_id', businessId)
      .gte('created_at', since56)
      .gt('quantity', 0).order('id'))

    if (saleItems && saleItems.length > 0) {
      const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' })
      const getWd = (iso: string): { wd: number; date: string } => {
        const aest = fmt.format(new Date(iso))
        return { wd: new Date(aest + 'T12:00:00Z').getDay(), date: aest }
      }
      type WdBucket = { same: number; other: number; sameDates: Set<string> }
      const byProduct = new Map<string, WdBucket>()
      const globalOtherDates = new Set<string>()
      for (const it of saleItems) {
        const pid = it.product_id as string | null; if (!pid) continue
        const { wd, date } = getWd(it.created_at as string)
        const qty = Number(it.quantity) || 0
        const b = byProduct.get(pid) ?? { same: 0, other: 0, sameDates: new Set<string>() }
        if (wd === todayAestWd) { b.same += qty; b.sameDates.add(date) }
        else { b.other += qty; globalOtherDates.add(date) }
        byProduct.set(pid, b)
      }
      const otherDayCount = globalOtherDates.size || 1
      const candidates: Array<{ product_id: string; lift_pct: number }> = []
      for (const [pid, { same, other, sameDates }] of byProduct) {
        if (sameDates.size < 3) continue   // GROUNDING-TEETH: ≥3 weekday occurrences
        if (same < 1) continue
        const samePerDay = same / sameDates.size
        const otherPerDay = other / otherDayCount
        if (otherPerDay < 0.2) continue    // no meaningful baseline on other days
        const lift = (samePerDay - otherPerDay) / otherPerDay
        if (lift >= 0.25 && samePerDay >= 0.3) candidates.push({ product_id: pid, lift_pct: Math.round(lift * 100) })
      }
      candidates.sort((a, b) => b.lift_pct - a.lift_pct)
      const top = candidates.slice(0, 3)
      if (top.length) {
        const pids = top.map(c => c.product_id)
        const { data: prods } = await allRowsFor(pids, some => sb.from('pos_products').select('id, name').in('id', some).order('id'))
        const names = new Map((prods ?? []).map(p => [p.id as string, p.name as string]))
        const dowLabel = DAYS_EN[todayAestWd]
        const inserts = top.map(c => ({
          business_id: businessId, outlet_id: outletId, task_type: storedTaskType('demand_dow'), product_id: c.product_id,
          title: 'Stock check — ' + (names.get(c.product_id) ?? 'Item') + ' (' + dowLabel + ' peak)',
          detail: '+' + c.lift_pct + '% on ' + dowLabel + 's vs other days',
          hypothesis: (names.get(c.product_id) ?? 'Item') + ' sells +' + c.lift_pct + '% more on ' + dowLabel + 's vs other days (last 8 weeks of sales data). Make sure you have enough prepped and stocked for today.',
          priority: 23, generated_by: 'aria', due_date: due, status: 'open',
        }))
        const { error } = await sb.from('inventory_tasks').upsert(inserts, { onConflict: 'business_id,outlet_id,product_id,task_type,due_date', ignoreDuplicates: true })
        if (error) console.error('[guidance] weekday-demand tasks not saved:', error.message)
        else dowAdded = inserts.length
      }
    }
  }

  // Slow-mover task: items with stock but zero sales in the last 14 days — idle cash/shelf space.
  // Grounded: on_hand from pos_outlet_inventory, recent sales from pos_sale_items. PROPOSE ONLY.
  let slowAdded = 0
  if (!haveSlow) {
    let invQ = sb.from('pos_outlet_inventory')
      .select('product_id, items_on_hand').eq('business_id', businessId).gt('items_on_hand', 5)
    if (outletId) invQ = invQ.eq('outlet_id', outletId)
    const { data: inv } = await allRows(invQ.order('id'))

    if (inv && inv.length > 0) {
      const invPids = inv.map(r => r.product_id as string)
      const since14 = new Date(Date.now() - 14 * 86400_000).toISOString()
      const { data: recentItems } = await allRowsFor(invPids.slice(0, 400), some => sb.from('pos_sale_items')
        .select('product_id')
        .eq('business_id', businessId)
        .gte('created_at', since14)
        .in('product_id', some)
        .gt('quantity', 0).order('id'))
      const soldPids = new Set((recentItems ?? []).map(it => it.product_id as string))
      const stalePids = invPids.filter(pid => !soldPids.has(pid))
      if (stalePids.length) {
        const invMap = new Map(inv.map(r => [r.product_id as string, Number(r.items_on_hand) || 0]))
        const { data: prods } = await allRowsFor(stalePids.slice(0, 200), some => sb.from('pos_products')
          .select('id, name').in('id', some).eq('business_id', businessId).not('track_stock', 'is', false).not('track_inventory', 'is', false).order('id'))
        // MS11 PHASE 1 — resolved cost, not the raw column. Unknown-cost items were ALREADY
        // excluded here (cost||0 → value 0 → fails the >=10 filter); the resolver keeps that
        // observable behaviour but the $ figure on the task is now a real cost, not price*0.4.
        const slowCostMap = await resolveCostBatch(sb, businessId, outletId)
        const cands = (prods ?? [])
          .map(p => {
            const onHand = invMap.get(p.id as string) ?? 0
            const cost = slowCostMap.get(p.id as string)?.cost ?? null
            return { product_id: p.id as string, name: (p.name as string) ?? 'Item', on_hand: onHand, value: cost != null ? Math.round(onHand * cost * 100) / 100 : 0 }
          })
          .filter(c => c.value >= 10)
          .sort((a, b) => b.value - a.value)
          .slice(0, 3)
        if (cands.length) {
          const inserts = cands.map(c => ({
            business_id: businessId, outlet_id: outletId, task_type: storedTaskType('slow_mover'), product_id: c.product_id,
            title: 'Review dead stock — ' + c.name,
            detail: c.on_hand + ' units · $' + c.value.toFixed(2) + ' tied up · 14d no sales',
            hypothesis: c.name + ' has ' + c.on_hand + ' units on hand (approx $' + c.value.toFixed(2) + ') but no recorded sales in the last 14 days. Consider a promotion, markdown, or return to supplier — idle stock ties up cash and shelf space.',
            priority: 21, generated_by: 'aria', due_date: due, status: 'open',
          }))
          const { error } = await sb.from('inventory_tasks').upsert(inserts, { onConflict: 'business_id,outlet_id,product_id,task_type,due_date', ignoreDuplicates: true })
          if (error) console.error('[guidance] slow-mover tasks not saved:', error.message)
          else slowAdded = inserts.length
        }
      }
    }
  }

  return { velocity_added: velAdded, weather_added: wxAdded, waste_task_added: wasteTaskAdded, expiry_task_added: expiryTaskAdded, demand_dow_added: dowAdded, slow_mover_added: slowAdded, weather: wi }
}

// INV-AVT — Tanpin task generation for large food-cost gaps. Triggered when over-portion > 15% OR > $10 for the
// period. Only fires for recipes with status='computed' (has real depletion data) and NOT thin_data (≥50%
// coverage). GROUNDED: the % and $ in the task come from the real AvT computation, never fabricated.
// Idempotent: upserts with (business_id, outlet_id, product_id, task_type='portioning', due_date).

const AVT_TASK_OVERPORTION_PCT = -15   // gap_pct < -15 → over-portion > 15%
const AVT_TASK_OVERSPEND_DOLLARS = -10 // gap_dollars < -10 → over-spent > $10

export async function generateAvTTasks(
  sb: SupabaseClient,
  businessId: string,
  outletIdIn?: string | null,
  period: 'daily' | 'weekly' = 'weekly',
): Promise<{ added: number; skipped_thin: number; skipped_no_data: number }> {
  const outletId = await resolveOutletId(sb, businessId, outletIdIn ?? null)
  const due = aestDate()

  // Early-exit if we already ran portioning tasks today
  const { data: existing } = await sb.from('inventory_tasks')
    .select('id').eq('business_id', businessId).eq('due_date', due).eq('task_type', storedTaskType('portioning')).like('title', '%: check portioning').limit(1).maybeSingle()
  if (existing?.id) return { added: 0, skipped_thin: 0, skipped_no_data: 0 }

  const range = periodRange(period, undefined, await resolveBusinessTimezone(businessId))
  const avt = await computeAvT(sb, businessId, outletId, range.start, range.end, range.label)

  let added = 0; let skippedThin = 0; let skippedNoData = 0
  for (const r of avt.product_results) {
    if (r.status !== 'computed') { skippedNoData++; continue }
    if (r.thin_data) { skippedThin++; continue }
    // Only flag over-portion (gap_dollars negative = spent more than recipe specifies)
    if (!r.gap_dollars || r.gap_dollars >= 0) continue
    if (r.gap_dollars > AVT_TASK_OVERSPEND_DOLLARS && (!r.gap_pct || r.gap_pct > AVT_TASK_OVERPORTION_PCT)) continue

    const absPct = r.gap_pct != null ? Math.abs(r.gap_pct) : null
    const absGap = Math.abs(r.gap_dollars)
    const worstIng = r.ingredients.filter(i => i.direction === 'over').sort((a, b) => (a.gap_dollars ?? 0) - (b.gap_dollars ?? 0))[0]
    const ingNote = worstIng ? ` (biggest: ${worstIng.ingredient_name})` : ''
    const pctNote = absPct != null ? `${absPct.toFixed(1)}%` : ''
    const title = `${r.product_name}: check portioning`
    const detail = absPct != null
      ? `${pctNote} more ingredient cost than recipe spec — $${absGap.toFixed(2)} over ${range.label}`
      : `$${absGap.toFixed(2)} over recipe spec for ${range.label}`
    const hypothesis = `${r.product_name} used ${absPct != null ? pctNote + ' more ingredient cost' : 'more ingredients'} than the recipe specifies`
      + ingNote + ` over ${range.label} ($${absGap.toFixed(2)} gap, ${r.units_sold} unit${r.units_sold !== 1 ? 's' : ''} sold).`
      + ' Check portioning technique and recipe adherence. Gap computed from live depletion data vs recipe spec — not an estimate.'

    const { error } = await sb.from('inventory_tasks').upsert({
      business_id: businessId, outlet_id: outletId, task_type: storedTaskType('portioning'),
      product_id: r.product_id, title, detail, hypothesis,
      priority: 26, generated_by: 'aria', due_date: due, status: 'open',
    }, { onConflict: 'business_id,outlet_id,product_id,task_type,due_date', ignoreDuplicates: true })
    if (error) console.error('[guidance] portioning task not saved:', error.message)
    else added++
  }
  return { added, skipped_thin: skippedThin, skipped_no_data: skippedNoData }
}

/** Mark a non-count task done — attributed, atomic (a re-complete is a no-op). count/cycle tasks complete via the
 *  INV-4 count flow; this handles velocity/weather/expiring/receive acknowledgements. */
export async function completeTask(sb: SupabaseClient, businessId: string, taskId: string, staffId: string): Promise<{ ok: boolean; idempotent: boolean; task_type: string | null }> {
  const { data } = noted(await sb.from('inventory_tasks')
    .update({ status: 'done', completed_by: staffId, completed_at: new Date().toISOString() })
    .eq('business_id', businessId).eq('id', taskId).eq('status', 'open').select('id, task_type').maybeSingle(), 'inventory_tasks update')
  return { ok: true, idempotent: !data?.id, task_type: (data?.task_type as string | null) ?? null }
}

// ── Pulse ─────────────────────────────────────────────────────────────────────────────────────────────────
export interface Pulse {
  outlet_id: string | null; today_revenue: number; today_txns: number; baseline_avg: number; vs_baseline_pct: number | null
  top_movers: Array<{ name: string; units: number }>; tasks_done: number; tasks_open: number
  attention: { below_reorder: number; expiring: number; open_reviews: number; temp_logged: boolean; temp_failed: number; on_hold: number }
  top_waste_7d: Array<{ name: string; cost_cents: number; reason: string }>
  waste_null_cost_count: number
}
export async function pulse(sb: SupabaseClient, businessId: string, outletIdIn?: string | null): Promise<Pulse> {
  const outletId = await resolveOutletId(sb, businessId, outletIdIn ?? null)
  const todayKey = aestDate()
  const startIso = await venueDayStart(businessId)
  // today's sales for THIS outlet
  let tq = sb.from('pos_sales').select('id, total_amount').eq('business_id', businessId).eq('status', 'completed').gte('created_at', startIso)
  if (outletId) tq = tq.eq('outlet_id', outletId)
  const { data: today } = await allRows(tq.order('id'))
  const todayRevenue = Math.round((today ?? []).reduce((s, r) => s + (Number(r.total_amount) || 0), 0) * 100) / 100
  const todayTxns = (today ?? []).length

  // baseline: avg daily revenue over prior 30 days (excl today), same outlet
  const since = new Date(Date.now() - 31 * 86400_000).toISOString()
  let bq = sb.from('pos_sales').select('total_amount, created_at').eq('business_id', businessId).eq('status', 'completed').gte('created_at', since).lt('created_at', startIso)
  if (outletId) bq = bq.eq('outlet_id', outletId)
  const { data: prior } = await allRows(bq.order('id'))
  const byDay = new Map<string, number>()
  const tz = await resolveBusinessTimezone(businessId)
  for (const s of prior ?? []) { const k = businessToday(tz, new Date(s.created_at as string)); byDay.set(k, (byDay.get(k) ?? 0) + (Number(s.total_amount) || 0)) }
  const baselineAvg = byDay.size ? Math.round(([...byDay.values()].reduce((s, v) => s + v, 0) / byDay.size) * 100) / 100 : 0
  const vsBaseline = baselineAvg > 0 ? Math.round(((todayRevenue - baselineAvg) / baselineAvg) * 1000) / 10 : null

  // top movers today (net units)
  const saleIds = (today ?? []).map(s => s.id as string)
  const movers = new Map<string, { name: string; units: number }>()
  if (saleIds.length) {
    const { data: items } = await allRowsFor(saleIds, some => sb.from('pos_sale_items').select('product_name, quantity, returned_quantity').in('sale_id', some).order('id'))
    for (const it of items ?? []) { const n = (it.product_name as string) ?? 'Item'; const u = (Number(it.quantity) || 0) - (Number(it.returned_quantity) || 0); const c = movers.get(n) ?? { name: n, units: 0 }; c.units += u; movers.set(n, c) }
  }
  const topMovers = [...movers.values()].filter(m => m.units > 0).sort((a, b) => b.units - a.units).slice(0, 3)

  // tasks + attention
  const [{ count: done }, { count: open }, { count: reviews }] = await Promise.all([
    sb.from('inventory_tasks').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('due_date', todayKey).eq('status', 'done'),
    sb.from('inventory_tasks').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('due_date', todayKey).eq('status', 'open'),
    sb.from('inventory_review_queue').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'open'),
  ])
  let belowReorder = 0
  try { belowReorder = (await reorderSuggestions(sb, businessId, outletId)).below_count } catch { /* non-fatal */ }
  let expiring = 0
  try {
    const cutoff = aestDate(new Date(Date.now() + 14 * 86400_000))
    const { count } = await sb.from('pos_product_batches').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('expiry_tracked', true).gt('quantity_remaining', 0).lte('expiry_date', cutoff)
    expiring = count ?? 0
  } catch { /* absent → 0 */ }
  let tempLogged = true, tempFailed = 0
  try { const ts = await tempStatus(sb, businessId, outletId); tempLogged = ts.logged_today; tempFailed = ts.failed_today } catch { /* non-fatal */ }
  let onHold = 0
  try { const { count } = await sb.from('warehouse_quarantine').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'quarantined'); onHold = count ?? 0 } catch { /* non-fatal */ }

  // Top 5 costed waste items (7d). pos_waste_log has no outlet_id — business-scoped.
  // Null-cost rows excluded from $ ranking and counted separately (spec: "add product costs to see waste in dollars").
  const waste7Start = new Date(Date.now() - 7 * 86400_000).toISOString()
  const { data: wasteRows } = await allRows(sb.from('pos_waste_log')
    .select('product_name, cost_cents, reason').eq('business_id', businessId)
    .gte('recorded_at', waste7Start).order('id'))
  const costedMap = new Map<string, { name: string; cost_cents: number; reason: string }>()
  const nullCostNames = new Set<string>()
  for (const w of wasteRows ?? []) {
    const n = (w.product_name as string | null) ?? 'Item'
    if (w.cost_cents != null) {
      const c = costedMap.get(n) ?? { name: n, cost_cents: 0, reason: (w.reason as string | null) ?? 'other' }
      c.cost_cents += Number(w.cost_cents)
      costedMap.set(n, c)
    } else {
      if (!costedMap.has(n)) nullCostNames.add(n)
    }
  }
  for (const n of costedMap.keys()) nullCostNames.delete(n)
  const topWaste7d = [...costedMap.values()].sort((a, b) => b.cost_cents - a.cost_cents).slice(0, 5)
  const wasteNullCostCount = nullCostNames.size

  return { outlet_id: outletId, today_revenue: todayRevenue, today_txns: todayTxns, baseline_avg: baselineAvg, vs_baseline_pct: vsBaseline, top_movers: topMovers, tasks_done: done ?? 0, tasks_open: open ?? 0, attention: { below_reorder: belowReorder, expiring, open_reviews: reviews ?? 0, temp_logged: tempLogged, temp_failed: tempFailed, on_hold: onHold }, top_waste_7d: topWaste7d, waste_null_cost_count: wasteNullCostCount }
}

// ── Handover ──────────────────────────────────────────────────────────────────────────────────────────────
export interface Handover {
  done: Array<{ title: string; type: string; by: string }>
  open: Array<{ title: string; type: string; why: string | null }>
  flagged: { open_reviews: number; expiring: number; below_reorder: number }
}
export async function handover(sb: SupabaseClient, businessId: string, outletIdIn?: string | null): Promise<Handover> {
  const outletId = await resolveOutletId(sb, businessId, outletIdIn ?? null)
  const todayKey = aestDate()
  const { data: tasks } = await sb.from('inventory_tasks')
    .select('title, task_type, status, hypothesis, completed_by').eq('business_id', businessId).eq('due_date', todayKey).order('priority', { ascending: false }).limit(200)
  const staffIds = Array.from(new Set((tasks ?? []).map(t => t.completed_by).filter(Boolean) as string[]))
  const { data: staff } = staffIds.length ? await sb.from('pos_staff').select('id, name').in('id', staffIds) : { data: [] }
  const sname = new Map((staff ?? []).map((s: { id: string; name: string }) => [s.id, s.name]))
  const done = (tasks ?? []).filter(t => t.status === 'done').map(t => ({ title: t.title as string, type: t.task_type as string, by: sname.get(t.completed_by as string) ?? 'Staff' }))
  const open = (tasks ?? []).filter(t => t.status === 'open').map(t => ({ title: t.title as string, type: t.task_type as string, why: (t.hypothesis as string | null) ?? null }))

  const p = await pulse(sb, businessId, outletId)
  return { done, open, flagged: { open_reviews: p.attention.open_reviews, expiring: p.attention.expiring, below_reorder: p.attention.below_reorder } }
}
