import { meteoUrl } from '@/lib/weather-address'
import { offerBlocked } from '@/lib/promotions/promo-check-load'
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, todayAEST, toAESTStart } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { localWallClock } from '@/lib/staff/award-pay'
import type { AgentType, AgentDecisionInput, AgentRunResult } from './types'
import { BaseAgent } from './base-agent'
import { sendSMS } from '@/lib/clicksend'
import { auPublicHolidayDates } from '@/lib/au-public-holidays'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'

// Australian public holidays (VIC, whole-day). FIX-MONEY-1: was a hand-typed 2026-only list; now
// read from the ONE official-source table (src/lib/au-public-holidays.ts). Name kept for the call site.
const PUBLIC_HOLIDAYS_2026: string[] = auPublicHolidayDates('VIC')

function isPublicHoliday(date: Date): boolean {
  const d = date.toISOString().slice(0, 10)
  return PUBLIC_HOLIDAYS_2026.includes(d)
}

function weatherToMultiplier(code: number, maxTemp: number, productCategory: string): number {
  const isCold = code >= 61 // rain
  const isHot = maxTemp > 22
  const isColdTemp = maxTemp < 15
  const cat = (productCategory ?? '').toLowerCase()
  const isHotDrink = cat.includes('coffee') || cat.includes('tea') || cat.includes('hot')
  const isColdDrink = cat.includes('cold') || cat.includes('iced') || cat.includes('juice') || cat.includes('smoothie')

  if (isCold) {
    if (isHotDrink) return 1.15
    if (isColdDrink) return 0.8
    return 0.85
  }
  if (isHot) {
    if (isColdDrink) return 1.1
    if (isHotDrink) return 0.9
    return 1.0
  }
  if (isColdTemp) {
    if (isHotDrink) return 1.2
    if (isColdDrink) return 0.9
    return 1.0
  }
  return 1.0
}

/**
 * LABOUR-TRUTH-1 (24 Dec 2026). This agent read and wrote columns that do not exist (prep_time_minutes, shelf_life_hours, waste_threshold_pct,
 * recommended_prep_qty, discount_pct and nine more), so it has never made one prediction. With the real columns it can, and that would also have
 * switched on a nightly text to the owner and 20% / 50% discounts on the till, which nobody has asked for. Both stay off unless the agent's config
 * says `send_texts: true` / `auto_discounts: true`.
 */
const NOTE = 'Made by the waste agent'
function told(what: string, error: { message: string } | null, errors?: Error[]): boolean {
  if (!error) return false
  console.error('[waste-elimination] ' + what + ':', error.message)
  errors?.push(new Error(what + ': ' + error.message))
  return true
}

export class WasteEliminationAgent extends BaseAgent {
  type: AgentType = 'waste_elimination'

  async run(business_id: string, targetDate?: Date): Promise<AgentRunResult> {
    const start = Date.now()
    const errors: Error[] = []

    try {
      const settings = await this.getSettings(business_id)
      if (!settings.enabled) return { decisions: [], errors, duration_ms: Date.now() - start }
      // Days are the venue's. A sale's UTC date is the day before for everything sold before 10 or 11 am here, so breakfast trade was
      // counted under the wrong weekday.
      const tz = await resolveBusinessTimezone(business_id)
      const tomorrowStr = targetDate ? localWallClock(targetDate.toISOString(), tz).slice(0, 10) : addDaysYmd(localWallClock(new Date().toISOString(), tz).slice(0, 10), 1)
      const tomorrow = new Date(tomorrowStr + 'T12:00:00Z')
      const dow = tomorrow.getUTCDay()

      // STEP 1: Fetch products needing prep prediction
      const { data: products, error: prodErr } = await allRows(supabaseAdmin
        .from('pos_products')
        .select('id,name,category,prep_time_seconds,shelf_life_days')
        .eq('business_id', business_id)
        .eq('is_active', true)
        .or('prep_time_seconds.gt.0,shelf_life_days.not.is.null').order('id'))

      told('products could not be read', prodErr, errors)
      if (!products || products.length === 0) {
        return { decisions: [], errors, duration_ms: Date.now() - start }
      }

      // STEP 2: Fetch business location for weather
      // FIX-SWEEP-A P10 — `latitude,longitude,state` do not exist on businesses (live
      // information_schema: lat, lng, business_state). PostgREST rejected the whole select, `biz` was
      // always null, and the weather multiplier never ran for any business. Same columns, real names;
      // the read's error is now logged instead of silently skipping the weather.
      const { data: biz, error: bizErr } = await supabaseAdmin
        .from('businesses')
        .select('lat,lng,business_state')
        .eq('id', business_id)
        .maybeSingle()
      if (bizErr) console.error('[waste-elimination] business location read failed:', bizErr.message)

      // Fetch weather forecast
      let weatherCode = 0
      let maxTemp = 20
      let weatherKnown = false
      if (biz?.lat && biz?.lng) {
        try {
          const wRes = await fetch(meteoUrl(
            'https://api.open-meteo.com/v1/forecast?latitude=' + biz.lat + '&longitude=' + biz.lng +
            '&daily=weathercode,temperature_2m_max&timezone=Australia%2FSydney&forecast_days=2'
          ))
          if (wRes.ok) {
            weatherKnown = true
            const wd = await wRes.json() as { daily?: { weathercode?: number[]; temperature_2m_max?: number[] } }
            weatherCode = wd.daily?.weathercode?.[1] ?? 0
            maxTemp = wd.daily?.temperature_2m_max?.[1] ?? 20
          }
        } catch { /* weather non-fatal */ }
      }

      const pubHoliday = isPublicHoliday(tomorrow)

      // STEP 3: Build predictions per product. The table stores the units expected; how many to prep and when is worked out from that.
      const predictions: Array<{
        product_id: string
        predicted_units: number
        confidence: number
        prepQty: number
        prepTime: string
      }> = []

      const twelveWeeksAgo = new Date(tomorrow.getTime() - 84 * 86400000).toISOString().slice(0, 10)
      const eightWeeksAgo = new Date(tomorrow.getTime() - 56 * 86400000).toISOString().slice(0, 10)
      const fourWeeksAgo = new Date(tomorrow.getTime() - 28 * 86400000).toISOString().slice(0, 10)

      for (const product of products) {
        try {
          // Historical sales on same day of week for last 12 weeks
          const { data: historicalSales, error: histErr } = await allRows(supabaseAdmin
            .from('pos_sale_items')
            .select('quantity, pos_sales!inner(created_at, business_id, status)')
            .eq('product_id', product.id)
            .gte('pos_sales.created_at', twelveWeeksAgo)
            .eq('pos_sales.status', 'completed')
            .eq('pos_sales.business_id', business_id).order('id'))

          if (told('sales history could not be read', histErr, errors)) continue

          // Group by day and filter to same dow
          const byDay: Record<string, number> = {}
          for (const item of historicalSales ?? []) {
            const soldAt = (item as { pos_sales?: { created_at?: string } }).pos_sales?.created_at
            if (!soldAt) continue
            const saleDate = localWallClock(soldAt, tz).slice(0, 10)
            const saleDow = new Date(saleDate + 'T12:00:00Z').getUTCDay()
            if (saleDow !== dow) continue
            byDay[saleDate] = (byDay[saleDate] ?? 0) + Number(item.quantity ?? 0)
          }

          const allUnits = Object.values(byDay).sort((a, b) => a - b)
          if (allUnits.length === 0) continue

          // Median (robust to outliers)
          const mid = Math.floor(allUnits.length / 2)
          const baseUnits = allUnits.length % 2 === 0
            ? (allUnits[mid - 1] + allUnits[mid]) / 2
            : allUnits[mid]

          const p25 = allUnits[Math.floor(allUnits.length * 0.25)] ?? baseUnits * 0.7
          const p75 = allUnits[Math.floor(allUnits.length * 0.75)] ?? baseUnits * 1.3

          // Trend multiplier: last 4 matching days vs prior 4
          const last4Days = Object.entries(byDay).filter(([d]) => d >= fourWeeksAgo).map(([, v]) => v)
          const prior4Days = Object.entries(byDay).filter(([d]) => d >= eightWeeksAgo && d < fourWeeksAgo).map(([, v]) => v)
          const last4Avg = last4Days.length > 0 ? last4Days.reduce((s, v) => s + v, 0) / last4Days.length : baseUnits
          const prior4Avg = prior4Days.length > 0 ? prior4Days.reduce((s, v) => s + v, 0) / prior4Days.length : baseUnits
          const trendMultiplier = prior4Avg > 0 ? Math.min(1.3, Math.max(0.7, last4Avg / prior4Avg)) : 1

          // Weather multiplier
          const weatherMult = weatherToMultiplier(weatherCode, maxTemp, product.category ?? '')

          // Holiday multiplier
          const holidayMult = pubHoliday ? 1.25 : 1.0

          // Sell-through buffer: check if recent predictions show we under-prepped
          const { data: recentPreds, error: predErr } = await supabaseAdmin
            .from('prep_predictions')
            .select('predicted_units, actual_units_sold')
            .eq('business_id', business_id)
            .eq('product_id', product.id)
            .gte('prediction_date', eightWeeksAgo)
            .not('actual_units_sold', 'is', null)

          told('earlier predictions could not be read', predErr, errors)

          const soldOutDays = (recentPreds ?? []).filter(
            p => Number(p.actual_units_sold) >= Number(p.predicted_units) * 0.95
          ).length
          const sellThroughBuffer = soldOutDays >= 3 ? 1.15 : 1.0

          // Final prediction
          let predicted = baseUnits * trendMultiplier * weatherMult * holidayMult * sellThroughBuffer
          predicted = Math.max(p25 * 0.8, Math.min(p75 * 1.2, predicted))
          predicted = Math.round(predicted * 10) / 10

          // Confidence
          let confidence = 0.5
          if (allUnits.length >= 12) confidence = 0.8
          else if (allUnits.length >= 6) confidence = 0.65
          if (weatherCode >= 61 || pubHoliday) confidence = Math.min(confidence, 0.65)

          // Recommended prep qty and timing
          const shelfLife = product.shelf_life_days != null ? Number(product.shelf_life_days) * 24 : 24
          let prepQty: number
          let prepTime: string

          if (shelfLife < 4) {
            const batch1 = Math.ceil(predicted * 0.6)
            const batch2 = Math.ceil(predicted * 0.4)
            prepQty = batch1 + batch2
            prepTime = 'Prep ' + batch1 + ' by open. Top up ' + batch2 + ' by midday.'
          } else if (shelfLife < 24) {
            prepQty = Math.ceil(predicted)
            prepTime = 'Prep all ' + prepQty + ' by open time.'
          } else {
            prepQty = Math.ceil(predicted * 1.05)
            prepTime = 'Prep ' + prepQty + ' any time before open.'
          }

          predictions.push({ product_id: product.id, predicted_units: predicted, confidence, prepQty, prepTime })
        } catch (e) {
          errors.push(e instanceof Error ? e : new Error(String(e)))
        }
      }

      if (predictions.length === 0) {
        return { decisions: [], errors, duration_ms: Date.now() - start }
      }

      // STEP 3b: Generate narrative prep briefing via Haiku (routed through logged helper)
      const topItems = [...predictions]
        .sort((a, b) => b.prepQty - a.prepQty)
        .slice(0, 6)
        .map(p => {
          const prod = products.find(pr => pr.id === p.product_id)
          return (prod?.name ?? 'Item') + ': prep ' + p.prepQty + ' (' + p.prepTime + ')'
        })
        .join('\n')

      let narrative = 'Prep guide for ' + tomorrowStr + ': ' + topItems
      try {
        narrative = await this.claudeReason({
          system: 'You are a head chef writing a kitchen prep briefing. Be practical and direct — 3-4 sentences.',
          user: 'Write a kitchen briefing for tomorrow (' + tomorrowStr + ').' +
            (weatherKnown ? ' Weather code: ' + weatherCode + ', max temp: ' + maxTemp + 'C.' : ' The weather is not known: do not mention it.') +
            (pubHoliday ? ' Public holiday — expect higher traffic.' : '') +
            ' Prep plan:\n' + topItems +
            '\nHighlight top 3 items, mention weather if notable. Tone: practical, like a head chef briefing.',
          maxTokens: 200,
          agent_key: 'waste_elimination',
          role: 'narrative',
          business_id,
        }) || narrative
      } catch (e) { console.error('[non-fatal]', e) }

      // STEP 4: Save predictions. There is no unique key on (business, product, date), so an upsert is refused: find, then write.
      const { data: already, error: alreadyErr } = await supabaseAdmin
        .from('prep_predictions')
        .select('id,product_id')
        .eq('business_id', business_id)
        .eq('prediction_date', tomorrowStr)
      if (told('saved predictions could not be read', alreadyErr, errors)) return { decisions: [], errors, duration_ms: Date.now() - start }
      const idOf = new Map((already ?? []).map(a => [String(a.product_id), String(a.id)]))
      const fresh = predictions.filter(p => !idOf.has(p.product_id))
      if (fresh.length) {
        const { error } = await supabaseAdmin.from('prep_predictions').insert(fresh.map(p => ({ business_id, product_id: p.product_id, prediction_date: tomorrowStr, predicted_units: p.predicted_units })))
        told('predictions were not saved', error, errors)
      }
      for (const p of predictions.filter(p => idOf.has(p.product_id))) {
        const { error } = await supabaseAdmin.from('prep_predictions').update({ predicted_units: p.predicted_units }).eq('id', idOf.get(p.product_id)!).eq('business_id', business_id)
        told('a prediction was not updated', error, errors)
      }

      // STEP 5: Send SMS prep guide (9pm trigger), only when the owner has switched it on
      if (settings.config.send_texts === true) {
        const { data: bizContact, error: contactErr } = await supabaseAdmin
          .from('businesses')
          .select('phone')
          .eq('id', business_id)
          .maybeSingle()
        told('owner phone could not be read', contactErr, errors)
        const phone = (bizContact as { phone?: string } | null)?.phone
        if (phone) {
          // AUD-1: ClickSend SMS helper (Twilio npm pkg dropped); no-op if SMS unconfigured.
          try {
            const smsBody = 'Aria Prep Guide for ' + tomorrowStr + ':\n' + narrative.slice(0, 300)
            await sendSMS(phone, smsBody)
          } catch { /* SMS non-fatal */ }
        }
      }

      // STEP 6: Build agent decisions for high-waste-risk products
      const decisions: AgentDecisionInput[] = []

      // A dollar figure needs a cost on file. Without one the item is left out, not valued at $0 or at a share of its price.
      const costs = await resolveCostBatch(supabaseAdmin, business_id, null)
      const wasteRisks = predictions
        .map(p => {
          const prod = products.find(pr => pr.id === p.product_id)
          const wasteUnits = Math.max(0, p.prepQty - p.predicted_units)
          const wasteValue = wasteUnits * (costs.get(p.product_id)?.cost ?? 0)
          return { p, prod, wasteUnits, wasteValue }
        })
        .filter(r => r.wasteValue > 0.5) // only flag significant waste risk
        .sort((a, b) => b.wasteValue - a.wasteValue)
        .slice(0, 5)

      for (const risk of wasteRisks) {
        decisions.push({
          business_id,
          agent_type: 'waste_elimination' as AgentType,
          decision_data: {
            action_type: 'reduce_prep',
            product_id: risk.p.product_id,
            product_name: risk.prod?.name ?? 'Unknown',
            prediction_date: tomorrowStr,
            predicted_units: risk.p.predicted_units,
            prep_qty: risk.p.prepQty,
            waste_risk_units: Math.round(risk.wasteUnits * 10) / 10,
            waste_risk_value: Math.round(risk.wasteValue * 100) / 100,
            confidence: risk.p.confidence,
          },
          reasoning: narrative,
          confidence_score: risk.p.confidence,
          projected_impact_cents: Math.round(risk.wasteValue * 100),
          expires_at: tomorrowStr + 'T23:59:59.000Z',
        })
      }

      // STEP 7: T-1 escalating markdowns — 20% on top waste-risk items (≥$5 exposure). Off unless the owner switched discounts on.
      for (const risk of settings.config.auto_discounts === true ? wasteRisks.slice(0, 3) : []) {
        if (risk.wasteValue < 5 || !risk.prod) continue
        if (await offerBlocked(business_id, { product_ids: [risk.p.product_id], percent_off: 20, starts: tomorrowStr, ends: tomorrowStr })) continue // MB6 — sold out, or already on an offer
        try {
          const tomorrowOpen = new Date(tomorrowStr + 'T08:00:00')
          const tomorrowClose = new Date(tomorrowStr + 'T21:59:59')
          const { error } = await supabaseAdmin.from('pos_promotions').insert({
            business_id,
            name: '20% Off — ' + String(risk.prod.name) + ' (limited stock)',
            type: 'percentage',
            discount_type: 'percentage',
            discount_percent: 20,
            applies_to: 'product',
            product_ids: [risk.p.product_id],
            valid_from: tomorrowOpen.toISOString(),
            valid_until: tomorrowClose.toISOString(),
            is_active: true,
            notes: NOTE,
          })
          told('a discount was not saved', error, errors)
        } catch { /* promo creation non-fatal */ }
      }

      const saved = await this.saveDecisions(decisions)
      await this.logRun(business_id, { decisions: saved, errors, duration_ms: Date.now() - start })
      return { decisions: saved, errors, duration_ms: Date.now() - start }
    } catch (e) {
      errors.push(e instanceof Error ? e : new Error(String(e)))
      return { decisions: [], errors, duration_ms: Date.now() - start }
    }
  }

  async runNoonCheck(business_id: string): Promise<void> {
    // Everything this check does is a same-day 50% discount, so it does nothing until the owner switches discounts on.
    const settings = await this.getSettings(business_id)
    if (!settings.enabled || settings.config.auto_discounts !== true) return
    const todayStr = todayAEST() // TZ-1: AEST calendar date, was UTC date

    const { data: todayPreds, error: predErr } = await supabaseAdmin
      .from('prep_predictions')
      .select('id,product_id,predicted_units,promotion_id')
      .eq('business_id', business_id)
      .eq('prediction_date', todayStr)
    told('today’s predictions could not be read', predErr)

    for (const pred of todayPreds ?? []) {
      if (pred.promotion_id) continue

      // Get actual sales so far today
      const actualSoFar = await this.soldSince(business_id, pred.product_id, new Date(toAESTStart(todayAEST())).toISOString())
      if (actualSoFar === null) continue
      const projectedEod = actualSoFar * 2
      const overPrepped = Number(pred.predicted_units) - projectedEod

      // Check shelf life
      const { data: product, error: prodErr } = await supabaseAdmin
        .from('pos_products')
        .select('shelf_life_days,name')
        .eq('id', pred.product_id)
        .maybeSingle()
      if (told('a product could not be read', prodErr)) continue

      // Only something that does not keep past today. No shelf life on file is not a reason to discount it.
      if (overPrepped > 3 && product?.shelf_life_days != null && Number(product.shelf_life_days) < 1) {
        // Escalate to 50% same-day (T-1 ran at 20%; noon escalation to clear remaining stock)
        const closeTime = new Date()
        closeTime.setHours(22, 0, 0, 0)

        // Deactivate any existing T-1 20% promo for this product
        const { error: offErr } = await supabaseAdmin.from('pos_promotions')
          .update({ is_active: false })
          .eq('business_id', business_id)
          .eq('discount_percent', 20)
          .eq('notes', NOTE)
          .filter('product_ids', 'cs', JSON.stringify([pred.product_id]))
          .gte('valid_until', new Date().toISOString())
        if (told('the earlier discount could not be switched off', offErr)) continue   // never both at once

        const { data: promo, error: promoErr } = await supabaseAdmin
          .from('pos_promotions')
          .insert({
            business_id,
            name: '50% Off — ' + (product?.name ?? 'Item') + ' TODAY ONLY',
            type: 'percentage',
            discount_type: 'percentage',
            discount_percent: 50,
            applies_to: 'product',
            product_ids: [pred.product_id],
            valid_from: new Date().toISOString(),
            valid_until: closeTime.toISOString(),
            is_active: true,
            notes: NOTE,
          })
          .select('id')
          .maybeSingle()
        if (told('a discount was not saved', promoErr)) continue

        const { error: linkErr } = await supabaseAdmin
          .from('prep_predictions')
          .update({ promotion_id: promo?.id ?? null })
          .eq('id', pred.id)
        told('the discount was not linked to its prediction', linkErr)
      }
    }
  }

  /** Units of one product sold since a time. null = could not be read, which is not the same as none. */
  private async soldSince(business_id: string, product_id: string, from: string): Promise<number | null> {
    const { data, error } = await allRows(supabaseAdmin
      .from('pos_sale_items')
      .select('quantity, pos_sales!inner(created_at, business_id, status)')
      .eq('product_id', product_id)
      .gte('pos_sales.created_at', from)
      .eq('pos_sales.status', 'completed')
      .eq('pos_sales.business_id', business_id).order('id'))
    return told('sales could not be read', error) ? null : (data ?? []).reduce((s, i) => s + Number(i.quantity ?? 0), 0)
  }

  async runEndOfDay(business_id: string): Promise<void> {
    if (!(await this.getSettings(business_id)).enabled) return
    const todayStr = todayAEST() // TZ-1: AEST calendar date, was UTC date

    const { data: todayPreds, error: predErr } = await supabaseAdmin
      .from('prep_predictions')
      .select('id,product_id,predicted_units')
      .eq('business_id', business_id)
      .eq('prediction_date', todayStr)
      .is('actual_units_sold', null)
    told('today’s predictions could not be read', predErr)

    for (const pred of todayPreds ?? []) {
      const actualSold = await this.soldSince(business_id, pred.product_id, new Date(toAESTStart(todayAEST())).toISOString())
      if (actualSold === null) continue

      // What was sold, and how close the prediction was. Waste is NOT worked out here: this used to assume the kitchen prepped exactly what was
      // suggested and log the difference as thrown away, with a dollar value. Nobody told us that. Waste is what someone records.
      const { error } = await supabaseAdmin
        .from('prep_predictions')
        .update({
          actual_units_sold: actualSold,
          prediction_error_pct: actualSold > 0 ? Math.round(Math.abs(Number(pred.predicted_units) - actualSold) / actualSold * 1000) / 10 : null,
        })
        .eq('id', pred.id)
      told('the day’s result was not saved', error)
    }
  }
}
