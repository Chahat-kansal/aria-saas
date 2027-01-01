import { allRows, allRowsFor } from '@/lib/pos/read-all'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { todayAEST, toAESTStart, startOfWeekAEST, businessNow, zoneAbbreviation, startOfDayAEST } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getWeatherContext } from './get-weather-context'
import { industryFacts, posReadinessFact } from '@/lib/aria/ask/context-facts'
import { kindOfBusiness } from '@/lib/aria/business-kind'
import { CANONICAL_COLS } from './schema-registry'
import { getEffectivePlan } from '@/lib/plans/resolve-plan'
import { computeGoalContext } from '@/lib/aria/goal-context'
import { OWNER_VISIBLE_ACTIONS_OR } from '@/lib/aria/ops-alerts'

export async function getBusinessContext(businessId: string): Promise<string> {
  const supabase = createServerSupabaseClient()
  const db = supabaseAdmin
  const now = new Date()
  // TZ-3: AU-local date boundaries in THIS business's timezone (defaults to Melbourne).
  const tz = await resolveBusinessTimezone(businessId)

  const d7  = new Date(now.getTime() - 7  * 86400000).toISOString()
  const d30 = new Date(now.getTime() - 30 * 86400000).toISOString()
  const d90 = new Date(now.getTime() - 90 * 86400000).toISOString()

  const ly = new Date(now.getTime() - 365 * 86400000)
  const ly7start  = new Date(ly.getTime() - 7  * 86400000).toISOString()
  const ly7end    = ly.toISOString()
  const ly30start = new Date(ly.getTime() - 30 * 86400000).toISOString()
  const ly30end   = ly.toISOString()

  // SWLM-1: "Same week last month" = the CALENDAR week 4 weeks ago (Mon 00:00 AEST → Mon),
  // replacing the rolling d-35/d-28 window whose request-time anchoring caused per-request drift
  const swlmMonShifted = startOfWeekAEST(tz) // shifted Date — ISO date-part IS the local Monday
  const thisMonIso = toAESTStart(swlmMonShifted.toISOString().slice(0, 10), tz)
  const d35 = new Date(new Date(thisMonIso).getTime() - 28 * 86400000).toISOString() // SWLM window start (Mon, 4 weeks ago)
  const d28 = new Date(new Date(thisMonIso).getTime() - 21 * 86400000).toISOString() // SWLM window end (Mon, 3 weeks ago)
  const swlmMonStr = new Date(swlmMonShifted.getTime() - 28 * 86400000).toISOString().slice(0, 10)
  const swlmSunStr = new Date(swlmMonShifted.getTime() - 22 * 86400000).toISOString().slice(0, 10)

  const monthStart = toAESTStart(todayAEST(tz).slice(0, 7) + '-01', tz) // local month start

  // ASK-LATENCY-1 item 2 — the business row is read once, as before, but as a named promise so the
  // weather lookup (an external OpenWeather call that needs only the city) can start the moment it
  // lands instead of after all 22 reads below. A failed row read falls back to the same defaults the
  // old code used ('retail', 'Melbourne'); a weather error is still raised where it always was.
  const businessQ = Promise.resolve(db.from('businesses').select('*').eq('id', businessId).single())
  const weatherP = businessQ.then(r => r.data as Record<string, any> | null, () => null)
    .then(b => getWeatherContext(b?.industry ?? 'retail', b?.city ?? b?.suburb ?? 'Melbourne', 'AU', tz))
  weatherP.catch(() => {})
  // FIX-ROUND-3A P5 — whether the weather is the venue's own or the Melbourne default (no city/suburb
  // on the row), so the council never presents Melbourne's forecast as the venue's.
  const weatherIsDefaultP = businessQ.then(r => { const b = r.data as Record<string, any> | null; return !(b?.city ?? b?.suburb) }, () => true)
  // FIX-ROUND-3A P5 — active product count, so "is the POS ready?" is a fact, not a guess from
  // pos_enabled alone (audit N7: "Your POS is wired and ready" with 0 products). null = unreadable.
  const activeProductsP: Promise<number | null> = Promise.resolve(
    db.from('pos_products').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('is_active', true)
  ).then(r => {
    if (r.error) { console.error('[get-business-context] product count failed:', r.error.message); return null }
    return r.count ?? 0
  }, () => null)

  // ASK-LATENCY-1 item 2 — THE INDEPENDENT SECTIONS START HERE, NOT ONE AFTER ANOTHER.
  //
  // Each block below used to be an `await (async () => { … })()` written INSIDE the returned object
  // literal, so the ten of them (plus house rules and weather) ran strictly in series after the main
  // read — ~15 sequential round trips from the function region to the Sydney database, the bulk of
  // the ~12 s the council waited before its first advisor (19 Dec, measured). None of them reads
  // another's result, every one already catches its own failure and returns null, and their bodies
  // are moved here unchanged; the object literal now awaits promises that are already running, in
  // the same key order, so the JSON is byte-for-byte what it was.
  // WIRE-1 — loyalty stats so Aria can recommend loyalty actions (winback, redemption pushes)
  // MS14 PHASE 6 — house rules (see the note where they are awaited, below). Same body; it can no
  // longer throw out of here because the catch returns the empty list the old `let` defaulted to.
  const houseRulesP: Promise<string[]> = (async () => {
    try {
      const { listHouseRules } = await import('@/lib/aria/house-rules')
      return (await listHouseRules(businessId)).map(r => r.content)
    } catch (e) {
      console.error('[get-business-context] house rules non-fatal:', (e as Error).message)
      return []
    }
  })()
  const loyaltyP = (async () => {
    try {
      const { getLoyaltyStats } = await import('./loyalty-intelligence')
      const s = await getLoyaltyStats(db, businessId)
      if (!s.configured) return { configured: false, note: 'Loyalty not configured.' }
      const { data: lcfg, error: lcfgErr } = await db.from('pos_loyalty_config').select('point_value_cents, program_type').eq('business_id', businessId).maybeSingle()
      if (lcfgErr) console.error('[get-business-context] loyalty config read failed:', lcfgErr.message)
      const pvc = Number(lcfg?.point_value_cents ?? 1)
      return {
        configured: true,
        program_type: lcfg?.program_type ?? 'points',
        members: s.members,
        new_members_30d: s.newMembers30d,
        points_outstanding: s.pointsOutstanding,
        points_liability_dollars: Math.round(s.pointsOutstanding * pvc) / 100,
        redemptions_30d: s.redemptions30d,
        attachment_rate_pct: s.attachmentRate,
        attached_sales_30d: s.attachedSales30d,
        total_sales_30d: s.totalSales30d,
        checkin_count_7d: s.checkinCount7d,
        note: 'Liability = outstanding points × point_value_cents / 100. attachment_rate_pct = % of non-voided sales in last 30d with a loyalty member attached. If <20%, advise owner to promote scan-at-till. checkin_count_7d = counter-QR / camera check-ins in last 7 days. If members are inactive 30d+, suggest a winback. Never invent loyalty numbers — cite these.',
      }
    } catch { return null }
  })()
  // WIRE-2 — gift card liability (outstanding balances) so Aria surfaces the forgotten liability
  const giftCardsP = (async () => {
    try {
      const { data: cards, error: cardsErr } = await db.from('pos_gift_cards')
        .select('balance, is_active, voided_at, expires_at')
        .eq('business_id', businessId).eq('is_active', true)
      if (cardsErr) throw cardsErr
      const rows = (cards ?? []) as Array<{ balance: number | null; voided_at: string | null; expires_at: string | null }>
      const live = rows.filter(c => !c.voided_at)
      if (live.length === 0) return { active_cards: 0, liability_dollars: 0, note: 'No active gift cards.' }
      // Gift-card balances owed (a liability), not revenue.
      let liability = 0
      for (const c of live) liability += Number(c.balance ?? 0)
      return {
        active_cards: live.length,
        liability_dollars: Math.round(liability * 100) / 100,
        note: `$${(Math.round(liability * 100) / 100).toFixed(2)} in unredeemed gift cards — a real liability. If high, suggest a redemption push or expiry reminder. Never invent gift card numbers.`,
      }
    } catch { return null }
  })()
  // AM-1 — owner behaviour pattern (when the owner works, what they do most) derived from
  // activity_log. Cache-first (aria_signal_cache 'owner_pattern', 24h). Facts only — Aria adapts
  // timing/tone/suggestions to the owner; small-sample-guarded so few actions never assert a pattern.
  const ownerPatternP = (async () => {
    try {
      const { getOrRefreshOwnerPattern } = await import('@/lib/aria/owner-patterns')
      const p = await getOrRefreshOwnerPattern(businessId)
      if (!p) return null
      if (!p.available) return { available: false, note: p.reason ?? 'Not enough owner activity to infer a pattern yet.' }
      return {
        peak_daypart: p.peak_daypart,
        peak_hours: p.peak_hours.map(h => h.hour),
        busiest_day: p.busiest_day,
        top_actions: p.top_actions,
        sample_size: p.sample_size,
        note: p.reasoning + ' Cite these owner-behaviour facts to adapt timing/tone; never invent them.',
      }
    } catch { return null }
  })()
  // AM-2 — customer-base visit/purchase pattern (peak visit times, repeat rate, avg basket,
  // new-vs-returning, frequency) from pos_sales + pos_customers. Cache-first (aria_signal_cache
  // 'customer_pattern', 24h). Facts only — Aria tailors timing/offers to how customers actually buy.
  const customerPatternP = (async () => {
    try {
      const { getOrRefreshCustomerPattern } = await import('@/lib/aria/customer-patterns')
      const c = await getOrRefreshCustomerPattern(businessId)
      if (!c) return null
      if (!c.available) return { available: false, note: c.reason ?? 'Not enough POS history to infer a customer pattern yet.' }
      return {
        peak_visit_daypart: c.peak_visit_daypart,
        peak_visit_hours: c.peak_visit_hours,
        busiest_day: c.busiest_day,
        avg_basket: c.avg_basket,
        repeat_rate_pct: c.repeat_rate_pct,
        new_customers: c.new_customers,
        returning_customers: c.returning_customers,
        avg_visit_frequency: c.avg_visit_frequency,
        note: c.reasoning + ' Cite these customer-behaviour facts to tailor timing/offers; never invent them.',
      }
    } catch { return null }
  })()
  // WIRE-3 — labour cost % vs revenue (the rostering moat). Aria flags over/under-staffing.
  const labourP = (async () => {
    try {
      const since7 = new Date(Date.now() - 7 * 86400000).toISOString()
      const [tsRes, salesRes] = await Promise.all([
        allRows(db.from('pos_timesheets').select('hours_worked, total_pay_cents, pay_rate_cents').eq('business_id', businessId).gte('clock_in', since7).order('id')),
        allRows(db.from('pos_sales').select('total_amount').eq('business_id', businessId).gte('created_at', since7).eq('status', 'completed').order('id')),
      ])
      const ts = (tsRes.data ?? []) as Array<{ hours_worked: number | null; total_pay_cents: number | null; pay_rate_cents: number | null }>
      // Wages paid (labour cost), not revenue.
      let labourCents = 0
      for (const t of ts) labourCents += Number(t.total_pay_cents ?? (Number(t.pay_rate_cents ?? 0) * Number(t.hours_worked ?? 0)))
      const labourDollars = Math.round(labourCents) / 100
      // Rolling-7-day completed takings for the labour % (pre-existing semantics, moved by
      // ASK-LATENCY-1). TODO: move onto getRevenueForRange — it uses AEST calendar days, which would
      // change this ratio, so that switch is its own decision, not a side effect of a latency sprint.
      if (salesRes.error) throw salesRes.error
      if (tsRes.error) throw tsRes.error
      let revenue = 0
      for (const x of (salesRes.data ?? []) as Array<{ total_amount?: number }>) revenue += Number(x.total_amount ?? 0)
      if (labourDollars <= 0 && revenue <= 0) return null
      const pct = revenue > 0 ? Math.round((labourDollars / revenue) * 1000) / 10 : null
      return {
        period: 'last_7_days',
        labour_dollars: Math.round(labourDollars * 100) / 100,
        revenue_dollars: Math.round(revenue * 100) / 100,
        labour_pct: pct,
        benchmark_pct: '25-35 (hospitality)',
        note: pct == null
          ? 'No revenue this week to compute labour %.'
          : `Labour is ${pct}% of revenue (benchmark 25–35%). ${pct > 35 ? 'ABOVE benchmark — flag over-staffing relative to revenue.' : pct < 20 ? 'Below benchmark — may be under-staffed at peak.' : 'Within healthy range.'} Cite this exact figure; never invent labour numbers.`,
      }
    } catch { return null }
  })()
  // TP-5 — training compliance facts so Aria can flag overdue / expiring / under-certified (read-only).
  const trainingP = (async () => {
    try {
      const now = Date.now()
      const in30 = new Date(now + 30 * 86400000).toISOString()
      const [enrRes, certRes, staffRes, recipesRes, recipeLessonRes, courseRes, bizRes] = await Promise.all([
        allRows(db.from('training_enrolments').select('status, due_at, certified, staff_member_id, training_courses(title, is_mandatory)').eq('business_id', businessId).order('id')),
        db.from('training_certificates').select('staff_name, course_title, expires_at').eq('business_id', businessId).gte('expires_at', new Date(now).toISOString()).lte('expires_at', in30).limit(50),
        db.from('staff_members').select('id').eq('business_id', businessId).eq('status', 'active'),
        db.from('recipes').select('id').eq('business_id', businessId).is('deleted_at', null).limit(1000),
        db.from('training_lessons').select('recipe_id').eq('business_id', businessId).not('recipe_id', 'is', null),
        db.from('training_courses').select('title').eq('business_id', businessId),
        db.from('businesses').select('business_subtype, industry_subtype').eq('id', businessId).maybeSingle(),
      ])
      const enrols = (enrRes.data ?? []) as Array<{ status: string; due_at: string | null; certified: boolean; staff_member_id: string; training_courses: { title?: string; is_mandatory?: boolean } | { title?: string; is_mandatory?: boolean }[] | null }>
      const expiring = (certRes.data ?? []) as Array<{ staff_name: string | null; course_title: string | null; expires_at: string | null }>
      if (enrols.length === 0 && expiring.length === 0) return null
      const tcOf = (tc: { title?: string; is_mandatory?: boolean } | { title?: string; is_mandatory?: boolean }[] | null) => Array.isArray(tc) ? tc[0] : tc
      const titleOf = (tc: typeof enrols[number]['training_courses']) => tcOf(tc)?.title
      const overdue = enrols.filter(e => e.status !== 'complete' && e.due_at != null && new Date(e.due_at).getTime() < now)
      // Non-compliant: distinct staff with a MANDATORY enrolment they are not certified on (display-only fact).
      const nonCompliant = new Set(enrols.filter(e => tcOf(e.training_courses)?.is_mandatory && !e.certified).map(e => e.staff_member_id)).size
      const certifiedStaff = new Set(enrols.filter(e => e.certified).map(e => e.staff_member_id)).size
      const activeStaff = (staffRes.data ?? []).length
      const pct = activeStaff > 0 ? Math.round((certifiedStaff / activeStaff) * 100) : 0
      // Proactive draft hooks (TP-6): recipes with no training course, and licensed-but-no-RSA.
      const recipes = recipesRes.data ?? []
      const covered = new Set((recipeLessonRes.data ?? []).map(l => String((l as { recipe_id: string }).recipe_id)))
      const recipesWithoutCourse = recipes.filter(r => !covered.has(String((r as { id: string }).id))).length
      const courseTitles = (courseRes.data ?? []).map(c => String((c as { title: string }).title).toLowerCase())
      const subtype = String((bizRes.data as { business_subtype?: string; industry_subtype?: string } | null)?.business_subtype ?? (bizRes.data as { industry_subtype?: string } | null)?.industry_subtype ?? '')
      const licensed = /bar|pub|licensed|liquor|tavern|club|brewery|winery/i.test(subtype)
      const hasRsa = courseTitles.some(t => t.includes('rsa') || t.includes('responsible service'))
      const licensedNoRsa = licensed && !hasRsa
      return {
        overdue_count: overdue.length,
        overdue_examples: overdue.slice(0, 5).map(o => ({ course: titleOf(o.training_courses) ?? 'a course', due: o.due_at?.slice(0, 10) })),
        certs_expiring_30d: expiring.length,
        expiring_examples: expiring.slice(0, 5).map(c => ({ staff: c.staff_name, course: c.course_title, expires: c.expires_at?.slice(0, 10) })),
        team_certified_pct: pct,
        certified_staff: certifiedStaff,
        active_staff: activeStaff,
        recipes_total: recipes.length,
        recipes_without_course: recipesWithoutCourse,
        licensed_no_rsa: licensedNoRsa,
        non_compliant_count: nonCompliant,
        note: `${overdue.length} overdue training item(s); ${expiring.length} certificate(s) expiring within 30 days; ${pct}% of active staff certified (${certifiedStaff}/${activeStaff}); ${nonCompliant} staff not compliant on a mandatory course. ${recipesWithoutCourse} of ${recipes.length} recipes have no training course — Aria can draft one.${licensedNoRsa ? ' This is a licensed venue with NO RSA course set up — flag it.' : ''} Cite these exact counts; never invent training numbers.`,
      }
    } catch { return null }
  })()
  // WIRE-4 — finance facts (P&L last 30d, cash risk, recon variance, anomaly count). Grounded.
  const financeP = (async () => {
    try {
      const since30 = new Date(Date.now() - 30 * 86400000).toISOString()
      const [salesR, tsR, expR, extR, fcR, reconR, anomR] = await Promise.all([
        allRows(db.from('pos_sales').select('total_amount').eq('business_id', businessId).eq('status', 'completed').gte('created_at', since30).order('id')),
        allRows(db.from('pos_timesheets').select('hours_worked, total_pay_cents, pay_rate_cents').eq('business_id', businessId).gte('clock_in', since30).order('id')),
        allRows(db.from('business_expenses').select('amount, category').eq('business_id', businessId).gte('expense_date', since30.slice(0, 10)).order('id')),
        allRows(db.from('aria_external_costs').select('cost_cents').eq('business_id', businessId).gte('created_at', since30).order('id')),
        db.from('cash_flow_forecasts').select('forecast_week, risk_level, risk_reason, closing_cash_position').eq('business_id', businessId).order('forecast_week', { ascending: false }).limit(1),
        db.from('daily_reconciliations').select('recon_date, variance_amount, status').eq('business_id', businessId).order('recon_date', { ascending: false }).limit(1),
        db.from('expense_anomalies').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'open'),
      ])
      // Rolling-30-day completed takings (pre-existing semantics, moved by ASK-LATENCY-1; see the
      // labour section's note on switching to getRevenueForRange).
      if (salesR.error) throw salesR.error
      let revenue = 0
      for (const r of (salesR.data ?? []) as Array<{ total_amount?: number | null }>) revenue += Number(r.total_amount ?? 0)
      if (revenue <= 0 && (expR.data ?? []).length === 0) return null
      let labourCents30 = 0
      for (const t of tsR.data ?? []) labourCents30 += Number(t.total_pay_cents ?? (Number(t.pay_rate_cents ?? 0) * Number(t.hours_worked ?? 0)))
      const labour = labourCents30 / 100
      let cogs = 0, opex = 0
      for (const e of expR.data ?? []) { const amt = Number(e.amount ?? 0); if (/supplier|stock|cogs|inventory|ingredient|produce/i.test(String(e.category ?? ''))) cogs += amt; else opex += amt }
      let extCents = 0
      for (const r of extR.data ?? []) extCents += Number(r.cost_cents ?? 0)
      const ext = extCents / 100
      const netProfit = Math.round((revenue - cogs - labour - opex - ext) * 100) / 100
      const fc = (fcR.data ?? [])[0] as { risk_level?: string; risk_reason?: string; closing_cash_position?: number } | undefined
      const recon = (reconR.data ?? [])[0] as { recon_date?: string; variance_amount?: number; status?: string } | undefined
      const anomalies = anomR.count ?? 0
      return {
        period: 'last_30_days',
        revenue: Math.round(revenue * 100) / 100,
        net_profit: netProfit,
        net_margin_pct: revenue > 0 ? Math.round((netProfit / revenue) * 1000) / 10 : null,
        cash_risk_level: fc?.risk_level ?? null,
        cash_risk_reason: fc?.risk_reason ?? null,
        latest_recon: recon ? { date: recon.recon_date, variance_dollars: recon.variance_amount, status: recon.status } : null,
        open_expense_anomalies: anomalies,
        note: `Last 30 days: revenue $${Math.round(revenue)}, net profit $${Math.round(netProfit)}${revenue > 0 ? ` (${Math.round((netProfit / revenue) * 1000) / 10}% margin)` : ''}. Cash-flow risk: ${fc?.risk_level ?? 'not forecast yet'}. ${anomalies} open expense anomaly(ies). Cite these exact figures; never invent finance numbers.`,
      }
    } catch { return null }
  })()
  // WIRE-5 — returns/store-credit/layby facts. Store credit + returns are DOLLARS; laybys CENTS.
  const returnsCreditLaybyP = (async () => {
    try {
      const since30 = new Date(Date.now() - 30 * 86400000).toISOString()
      const [creditR, laybyR, salesR, returnsR] = await Promise.all([
        allRows(db.from('pos_store_credits').select('balance').eq('business_id', businessId).eq('is_active', true).order('id')),
        allRows(db.from('pos_laybys').select('total_cents, paid_cents, status').eq('business_id', businessId).neq('status', 'completed').order('id')),
        db.from('pos_sales').select('id', { count: 'exact', head: true }).eq('business_id', businessId).gte('created_at', since30).not('status', 'in', '("voided","refunded")'),
        db.from('pos_returns').select('id', { count: 'exact', head: true }).eq('business_id', businessId).gte('created_at', since30),
      ])
      const credits = creditR.data ?? []
      const laybys = laybyR.data ?? []
      let creditSum = 0
      for (const c of credits) creditSum += Number(c.balance ?? 0)
      const creditLiability = Math.round(creditSum * 100) / 100
      let laybyOwingCents = 0
      for (const l of laybys) laybyOwingCents += Number(l.total_cents ?? 0) - Number(l.paid_cents ?? 0)
      const laybyOutstandingDollars = Math.round(laybyOwingCents) / 100
      const salesN = salesR.count ?? 0
      const returnsN = returnsR.count ?? 0
      if (credits.length === 0 && laybys.length === 0 && returnsN === 0) return null
      const returnRate = salesN > 0 ? Math.round((returnsN / salesN) * 1000) / 10 : null
      return {
        store_credit_liability_dollars: creditLiability,
        active_store_credits: credits.length,
        active_laybys: laybys.length,
        layby_outstanding_dollars: laybyOutstandingDollars,
        returns_30d: returnsN,
        return_rate_pct: returnRate,
        note: `$${creditLiability.toFixed(2)} outstanding store-credit liability across ${credits.length} card(s); ${laybys.length} active layby(s) with $${laybyOutstandingDollars.toFixed(2)} still owing; ${returnsN} return(s) in 30 days${returnRate != null ? ` (${returnRate}% return rate)` : ''}. Cite these exact figures; never invent.`,
      }
    } catch { return null }
  })()
  // WIRE-6 — online ordering facts (today's orders, pending-accept, online revenue). Grounded.
  const onlineOrderingP = (async () => {
    try {
      const dayStart = startOfDayAEST(undefined, await resolveBusinessTimezone(businessId))
      const { data: orders, error: ordersErr } = await allRows(db.from('pos_online_orders')
        .select('status, total, created_at').eq('business_id', businessId).gte('created_at', dayStart.toISOString()).order('id'))
      if (ordersErr) throw ordersErr
      const { data: settings, error: settingsErr } = await db.from('pos_online_settings').select('store_slug, accept_orders, enabled').eq('business_id', businessId).maybeSingle()
      if (settingsErr) throw settingsErr
      const rows = orders ?? []
      if (rows.length === 0 && !settings) return null
      const pending = rows.filter(o => o.status === 'pending').length
      const liveStatuses = ['voided', 'cancelled', 'rejected']
      // Online-order takings today (pos_online_orders.total, excluding voided/cancelled/rejected).
      let revenue = 0
      for (const o of rows) if (!liveStatuses.includes(String(o.status))) revenue += Number(o.total ?? 0)
      return {
        orders_today: rows.length,
        pending_accept: pending,
        online_revenue_today: Math.round(revenue * 100) / 100,
        store_enabled: settings?.enabled ?? false,
        accepting_orders: settings?.accept_orders ?? false,
        store_slug: settings?.store_slug ?? null,
        note: `${rows.length} online order(s) today${pending > 0 ? `, ${pending} awaiting accept` : ''}; $${Math.round(revenue * 100) / 100} online revenue today. ${settings?.enabled ? (settings.accept_orders ? 'Store is live and accepting.' : 'Store enabled but NOT accepting orders.') : 'Online store not enabled.'} Cite these exact figures.`,
      }
    } catch { return null }
  })()
  const seoP = (async () => {
    try {
      const [seoCtx, kwRankings] = await Promise.all([
        db.from('aria_seo_context').select('health_score, critical_issues, top_keyword, top_keyword_rank, updated_at').eq('business_id', businessId).maybeSingle(),
        // SEO-4 fix: read the table the keyword-tracking flow actually writes (seo_keywords:
        // current_rank/previous_rank), not the empty parallel seo_keyword_rankings.
        db.from('seo_keywords').select('keyword, current_rank, previous_rank, last_checked_at').eq('business_id', businessId).order('current_rank', { ascending: true, nullsFirst: false }).limit(10),
      ])
      const seo = seoCtx.data
      const rankings = (kwRankings.data ?? []) as Array<{ keyword: string; current_rank: number | null; previous_rank: number | null; last_checked_at: string | null }>

      const top5 = rankings
        .filter(r => r.current_rank != null)
        .slice(0, 5)
        .map(r => ({ keyword: r.keyword, position: r.current_rank }))

      const movers: Array<{ keyword: string; from: number; to: number; change: number }> = []
      for (const r of rankings) {
        if (r.current_rank == null || r.previous_rank == null) continue
        const change = r.previous_rank - r.current_rank // positive = improved (moved up)
        if (Math.abs(change) > 3) movers.push({ keyword: r.keyword, from: r.previous_rank, to: r.current_rank, change })
      }

      return {
        health_score: seo?.health_score ?? null,
        critical_issues: seo?.critical_issues ?? null,
        top_keyword: seo?.top_keyword ?? (top5[0]?.keyword ?? null),
        top_keyword_rank: seo?.top_keyword_rank ?? (top5[0]?.position ?? null),
        last_audit: seo?.updated_at ?? null,
        top_keywords: top5,
        ranking_movers: movers.slice(0, 5),
      }
    } catch { return null }
  })()

  const [
    business,
    sales7, sales30, sales90,
    ly7, ly30,
    saleItems7,
    customers, reviews, outcomes, lowStock,
    hypothesisOutcomes,
    topLeakRaw,
    expenses7Raw,
    posCustomerCountRaw,
    posCustomerEmailCountRaw,
    posConsentCountRaw,
    promotionsRaw,
    salesSameWeekLastMonth,
    ariaActionsRaw,
    salesThisCalWeekRaw,
    goalCtxRaw,
  ] = await Promise.allSettled([
    // INTEL-COMPUTE-3 — every pos_sales query below used to be neq('voided'), admitting draft
    // (held/parked cart) and refunded rows into every revenue figure Ask Aria's context is built
    // from (7d/30d/90d, last-year comparisons, same-week-last-month, this-calendar-week, and the
    // labour-percentage block further down). status='completed' is the canonical filter
    // getRevenueSnapshot() uses.
    businessQ,
    allRows(db.from('pos_sales').select('total_amount, created_at')
      .eq('business_id', businessId).gte('created_at', d7).eq('status', 'completed').order('id')),
    allRows(db.from('pos_sales').select('total_amount')
      .eq('business_id', businessId).gte('created_at', d30).eq('status', 'completed').order('id')),
    allRows(db.from('pos_sales').select('total_amount')
      .eq('business_id', businessId).gte('created_at', d90).eq('status', 'completed').order('id')),
    allRows(db.from('pos_sales').select('total_amount')
      .eq('business_id', businessId)
      .gte('created_at', ly7start).lte('created_at', ly7end).eq('status', 'completed').order('id')),
    allRows(db.from('pos_sales').select('total_amount')
      .eq('business_id', businessId)
      .gte('created_at', ly30start).lte('created_at', ly30end).eq('status', 'completed').order('id')),
    // SKU aggregation from sale_items — line_total canonical (RULE 6, product_sales registry domain)
    // ASK-LATENCY-1 item 2 — the sale-id read is CHAINED into this entry instead of awaited while the
    // array literal was being built (which made every read in this allSettled wait for it first).
    // Same two queries, same ids, same `?? []`; it now runs alongside the other 21.
    Promise.resolve(allRows(db.from('pos_sales').select('id')
      .eq('business_id', businessId).gte('created_at', d7).eq('status', 'completed').order('id')))
      .then(ids => allRowsFor(ids.data?.map((s: any) => s.id) ?? [], some => db.from('pos_sale_items').select(`product_name, ${CANONICAL_COLS.PRODUCT_UNITS}, ${CANONICAL_COLS.PRODUCT_REVENUE}`)
        .in('sale_id', some).order('id'))),
    db.from('pos_customers').select('id, name, total_spent, last_visit, visit_count')
      .eq('business_id', businessId).order('total_spent', { ascending: false }).limit(5),
    db.from('reviews').select('rating, text, created_at')
      .eq('business_id', businessId).order('created_at', { ascending: false }).limit(5),
    db.from('aria_outcomes').select('recommendation_type, recommendation_detail, recommended_at')
      .eq('business_id', businessId).order('recommended_at', { ascending: false }).limit(5),
    db.from('pos_products').select('name, stock_quantity, reorder_point')
      .eq('business_id', businessId).eq('is_active', true)
      .not('track_stock', 'is', false).not('track_inventory', 'is', false)
      .filter('stock_quantity', 'lte', 10).limit(5),
    db.from('aria_hypotheses')
      .select('outcome_verdict')
      .eq('business_id', businessId)
      .not('outcome_verdict', 'is', null) // 'closed' is not a status here; a verdict means it was measured
      .gte('generated_at', monthStart),
    db.from('profit_leaks')
      .select('title, monthly_loss, recommendation, status')
      .eq('business_id', businessId)
      .neq('status', 'fixed')
      .order('monthly_loss', { ascending: false })
      .limit(1)
      .maybeSingle(),
    allRows(db.from('business_expenses')
      .select('amount')
      .eq('business_id', businessId)
      .gte('expense_date', d7).order('id')),
    // Real POS customer count — distinct from the CRM 'customers' table
    db.from('pos_customers').select('*', { count: 'exact', head: true }).eq('business_id', businessId),
    // POS customers with a non-null email
    db.from('pos_customers').select('*', { count: 'exact', head: true }).eq('business_id', businessId).not('email', 'is', null).neq('email', ''),
    // Marketing-consented customers only — the ONLY safe emailable/textable audience (registry: marketing_consent domain)
    db.from('pos_customers').select('*', { count: 'exact', head: true }).eq('business_id', businessId).eq(CANONICAL_COLS.MARKETING_CONSENT, true),
    // Promotion status — prevents hallucinated "working" claims about scheduled promos
    db.from('pos_promotions')
      .select('id, name, promotion_type, discount_amount, active, starts_at, ends_at, current_uses')
      .eq('business_id', businessId)
      .order('created_at', { ascending: false })
      .limit(20),
    // SWLM-1: "Same week last month" — calendar week 4 weeks ago (Mon AEST → Mon AEST)
    allRows(db.from('pos_sales').select('total_amount')
      .eq('business_id', businessId)
      .gte('created_at', d35).lt('created_at', d28).eq('status', 'completed').order('id')),
    // CANONICAL recommendations (aria_actions). See THREE-TABLE NOTE in return JSON below.
    db.from('aria_actions')
      .select('id, title, category, priority, recommendation, expected_impact, created_at', { count: 'exact' })
      .eq('business_id', businessId)
      .eq('status', 'pending')
      .or(OWNER_VISIBLE_ACTIONS_OR) // MOBILE-CHECK-2 F2 — no ops alerts to owners
      .order('created_at', { ascending: false })
      .limit(10),
    // WEEK-1: "this week" = calendar week (Monday 00:00 AEST → now) for week_tracking / on-track checks
    allRows(db.from('pos_sales').select('total_amount')
      .eq('business_id', businessId)
      .gte('created_at', toAESTStart(startOfWeekAEST(tz).toISOString().slice(0, 10), tz))
      .eq('status', 'completed').order('id')),
    // I2 GOAL-AWARE: full goal trajectory (status/projection/pace/reasoning) — runs in parallel.
    computeGoalContext(businessId),
  ])

  // SKU aggregation from sale_items — use line_total (registry product_sales canonical, RULE 6)
  const skuMap: Record<string, { revenue: number; units: number; name: string }> = {}
  if (saleItems7.status === 'fulfilled' && saleItems7.value.data) {
    for (const item of saleItems7.value.data as Array<Record<string, unknown>>) {
      const key = (item.product_name as string | null) ?? 'unknown'
      if (!skuMap[key]) skuMap[key] = { revenue: 0, units: 0, name: key }
      skuMap[key].revenue += Number(item[CANONICAL_COLS.PRODUCT_REVENUE] ?? 0)
      skuMap[key].units  += Number(item[CANONICAL_COLS.PRODUCT_UNITS]   ?? 1)
    }
  }
  const skus     = Object.values(skuMap).sort((a, b) => b.revenue - a.revenue)
  const top20    = skus.slice(0, 10)
  const bottom20 = skus.length > 5 ? skus.slice(-10).reverse() : []

  const sum = (r: any) => r.status === 'fulfilled'
    ? (r.value.data ?? []).reduce((s: number, x: any) => s + (x.total_amount ?? 0), 0)
    : null

  const rev7   = sum(sales7)
  const rev30  = sum(sales30)
  const rev90  = sum(sales90)
  const lyRev7  = sum(ly7)
  const lyRev30 = sum(ly30)
  const revSWLM = sum(salesSameWeekLastMonth)   // "same week last month" revenue
  const revWeek = sum(salesThisCalWeekRaw)      // WEEK-1: calendar week (Mon 00:00 AEST → now)

  const yoy7  = rev7 != null && lyRev7  != null && lyRev7  > 0
    ? (((rev7  - lyRev7)  / lyRev7)  * 100).toFixed(1) + '%' : null
  const yoy30 = rev30 != null && lyRev30 != null && lyRev30 > 0
    ? (((rev30 - lyRev30) / lyRev30) * 100).toFixed(1) + '%' : null

  const biz   = business.status  === 'fulfilled' ? business.value.data   : null
  const custs = customers.status === 'fulfilled' ? customers.value.data  ?? [] : []
  const revs  = reviews.status   === 'fulfilled' ? reviews.value.data    ?? [] : []
  const outs  = outcomes.status  === 'fulfilled' ? outcomes.value.data   ?? [] : []
  const alts  = lowStock.status  === 'fulfilled' ? lowStock.value.data   ?? [] : []
  const goalCtx = goalCtxRaw.status === 'fulfilled' ? goalCtxRaw.value : null

  const topLeakData = topLeakRaw.status === 'fulfilled' ? (topLeakRaw.value.data as { title: string; monthly_loss: number; recommendation: string; status: string } | null) : null

  const expenses7Total = expenses7Raw.status === 'fulfilled'
    ? ((expenses7Raw.value.data ?? []) as Array<{ amount: number }>).reduce((s, e) => s + (e.amount ?? 0), 0)
    : 0
  const net7 = (rev7 ?? 0) - expenses7Total
  const dailyNet = net7 / 7

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const posCustomerCount: number | null = (posCustomerCountRaw as any).status === 'fulfilled'
    ? ((posCustomerCountRaw as any).value?.count ?? 0)
    : null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const posCustomerEmailCount: number | null = (posCustomerEmailCountRaw as any).status === 'fulfilled'
    ? ((posCustomerEmailCountRaw as any).value?.count ?? 0)
    : null
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const posConsentCount: number | null = (posConsentCountRaw as any).status === 'fulfilled'
    ? ((posConsentCountRaw as any).value?.count ?? 0)
    : null

  const todayStr = todayAEST(tz) // local calendar date in this business's timezone
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const allPromos = (promotionsRaw as any).status === 'fulfilled'
    ? ((promotionsRaw as any).value?.data ?? []) as Array<{
        id: string; name: string; promotion_type: string; discount_amount: number | null
        active: boolean; starts_at: string | null; ends_at: string | null; current_uses: number
      }>
    : []
  const activePromos = allPromos.filter(p => p.active && (!p.starts_at || p.starts_at <= todayStr))
  const scheduledPromos = allPromos.filter(p => !p.active || (!!p.starts_at && p.starts_at > todayStr))

  const outcomeData = hypothesisOutcomes.status === 'fulfilled' ? (hypothesisOutcomes.value.data ?? []) : []
  const outcomes_arr = (outcomeData) as Array<{ outcome_verdict: string | null }>
  const hyp_worked = outcomes_arr.filter(o => o.outcome_verdict === 'worked').length
  const hyp_failed = outcomes_arr.filter(o => o.outcome_verdict === 'failed').length
  const hyp_total = outcomes_arr.filter(o => o.outcome_verdict !== null).length
  const hyp_successRate = hyp_total > 0 ? Math.round((hyp_worked / hyp_total) * 100) : null

  const lapsed = custs.filter((c: any) =>
    c.last_visit && new Date(c.last_visit) < new Date(now.getTime() - 42 * 86400000)
  )

  const avgRating = revs.length
    ? (revs.reduce((s: number, r: any) => s + (r.rating ?? 0), 0) / revs.length).toFixed(1)
    : null

  const hasSalesData = (rev7 ?? 0) > 0 || skus.length > 0

  // city = biz?.city ?? biz?.suburb ?? 'Melbourne', industry = biz?.industry ?? 'retail' — computed
  // from the same row inside `weatherP` above (ASK-LATENCY-1 item 2).
  const weather  = await weatherP
  const weatherIsDefault = await weatherIsDefaultP
  const activeProducts = await activeProductsP
  const identity = biz ? industryFacts(biz) : null

  // MS14 PHASE 6 — HOUSE RULES for the council/briefing lane, which carried NO memory of ANY
  // kind before this (the ASK-ARIA-AUDIT-1 finding: memories reached only the fat ask lane). This
  // is the surface where discount and pricing advice is actually formed, so it is the surface
  // where "never discount coffee" most needs to be present.
  // ASK-LATENCY-1 item 2 — started with the other sections above; awaited here, where it always was.
  const houseRulesForCouncil: string[] = await houseRulesP

  // TZ-RAIL-1 (RULE 9) — the council path gets the same date facts as the tool-loop path, because
  // "what day is it" must not depend on WHICH path answered. `businessNow` reuses the `tz` this
  // file already resolved at line 15; no new query.
  const bn = businessNow(tz, now)

  return JSON.stringify({
    _meta: {
      // TZ-RAIL-1 — WAS `now.toISOString().split('T')[0]`, a UTC date sitting inside the council's
      // own ground truth, four lines from a correctly-computed `todayStr`. For most of the
      // Melbourne trading morning that stamped the council's snapshot with YESTERDAY: at 8am
      // Melbourne it is still the previous day in UTC. This is the exact bug the rail exists for,
      // and it was in the one place where being wrong contaminates every strategic answer.
      snapshot_date: bn.date,
      has_sales_data: hasSalesData,
      business_id: businessId,
    },
    // The four date facts, stated rather than left for the model to assume.
    today: bn.date,
    day_name: bn.dayName,
    local_time: bn.time,
    timezone: bn.timezone,
    house_rules: houseRulesForCouncil.length > 0 ? houseRulesForCouncil : undefined,
    house_rules_note: houseRulesForCouncil.length > 0
      ? 'HOUSE RULES are the owner\u2019s stated operating rules, in their words. Honour them in every recommendation. Never propose an action that breaks one without saying plainly that it breaks it and why you are raising it anyway.'
      : undefined,
    business: biz ? {
      name:             biz.name,
      industry:         biz.industry,
      // FIX-ROUND-3A P5 (audit N7 "industry not set") — what the app actually treats the business as.
      industry_effective: identity?.industry_effective,
      industry_note:    identity?.industry_note,
      // KIND-1 — how this kind of business trades, its words, and what is in use at the till.
      kind_of_business: kindOfBusiness(biz),
      city:             biz.city ?? biz.suburb ?? 'AU',
      owner_name:       biz.owner_name ?? biz.contact_name ?? 'the owner',
      plan:             biz.plan,
      // SS — effective entitlement plan (trial→Pro, expired→starter, override wins).
      effective_plan:   getEffectivePlan(biz),
      plan_note:        'effective_plan is what the business can ACCESS now. Never recommend a Pro/Growth-only action to a starter business without noting it requires an upgrade.',
      pos_enabled:      biz.pos_enabled ?? false,
      // FIX-ROUND-3A P5 (audit N7 "POS wired and ready") — readiness as a fact.
      active_products:  activeProducts,
      pos_readiness:    posReadinessFact({ pos_enabled: !!biz.pos_enabled, active_products: activeProducts }),
      entity_type:      biz.entity_type ?? null,
      business_model:   biz.business_model ?? null,
      year_established: biz.year_established ?? null,
      biggest_challenge: biz.biggest_challenge ?? null,
      menu_url: biz.slug ? ((process.env.NEXT_PUBLIC_APP_URL ?? 'https://www.ariaos.site') + '/menu/' + biz.slug) : null,
      // FIX-ROUND-5 P5 (audit U1, RULE 19 — the fact, not a prohibition) — the model told an owner to
      // "add your products at ariaos.site/menu/…" because nothing said what this URL is.
      menu_url_note: 'menu_url is the PUBLIC page customers see (the online shop / menu). It is read-only and is NOT where the owner adds or edits anything. Owners add and edit products in Aria at Products (/pos/products); online-ordering settings are at /dashboard/pos/online.',
    } : null,
    revenue: {
      last_7_days:    rev7,
      last_30_days:   rev30,
      last_90_days:   rev90,
      yoy_7d_change:  yoy7,
      yoy_30d_change: yoy30,
      yoy_note: yoy7
        ? `vs same period last year: 7d ${yoy7}, 30d ${yoy30 ?? 'n/a'}`
        : 'no prior year data available',
    },
    week_tracking: (() => {
      // WEEK-1: "this week" / on-track checks use the CALENDAR week (Mon 00:00 AEST → now), not rolling 7d
      const target = biz?.weekly_revenue_target ? Number(biz.weekly_revenue_target) : null
      const pctOfTarget = (target && target > 0 && revWeek != null)
        ? Math.round((revWeek / target) * 100) : null
      const vsSWLMPct = (revSWLM != null && revSWLM > 0 && revWeek != null)
        ? (((revWeek - revSWLM) / revSWLM) * 100).toFixed(1) + '%' : null
      const onTrack = (target && revWeek != null)
        ? (revWeek >= target ? 'on_track' : 'behind') : null
      const swlmWindow = `Mon ${swlmMonStr} to Sun ${swlmSunStr} (calendar week, 4 weeks ago)`
      const parts: string[] = []
      if (revWeek != null) {
        if (target) {
          const gap = target - revWeek
          parts.push(`This week (Mon 00:00 ${zoneAbbreviation(tz)} → now) revenue $${revWeek.toFixed(2)} vs weekly target $${target.toFixed(2)} — ${pctOfTarget}% of target${gap > 0 ? ', $' + gap.toFixed(2) + ' short' : ', on track'}.`)
        } else {
          parts.push(`This week (Mon 00:00 ${zoneAbbreviation(tz)} → now) revenue $${revWeek.toFixed(2)}. Weekly target: NOT SET — if owner asks "on track?", say target not set and offer to set one. Never use any average as a proxy for a target.`)
        }
      }
      if (revSWLM != null) {
        parts.push(`Same week last month (${swlmWindow}): $${revSWLM.toFixed(2)}${vsSWLMPct ? ' (' + (Number(vsSWLMPct) >= 0 ? '+' : '') + vsSWLMPct + ' vs current week)' : ''}.`)
      } else {
        parts.push(`Same week last month (${swlmWindow}): no sales data found for that window.`)
      }
      // I2 GOAL-AWARE: grounded trajectory one-liner — figures come ONLY from computeGoalContext.
      if (goalCtx) parts.push(`GOAL TRAJECTORY: ${goalCtx.reasoning}`)
      return {
        current_week_revenue: revWeek,
        current_7d_revenue: rev7,
        same_week_last_month_revenue: revSWLM,
        same_week_window: swlmWindow,
        weekly_revenue_target: target,
        // I2 GOAL-AWARE — explicit, never-divide-by-zero goal fields:
        weekly_target_set: !!(target && target > 0),
        weekly_target_gap: (target && target > 0 && revWeek != null)
          ? Math.round((revWeek - target) * 100) / 100   // negative = behind, positive = ahead
          : null,
        weekly_target_pct: pctOfTarget,
        pct_of_target: pctOfTarget,
        vs_same_week_pct: vsSWLMPct,
        on_track: onTrack,
        // I2 GOAL-AWARE — full trajectory from computeGoalContext (no prompt-side arithmetic):
        goal_status: goalCtx?.status ?? null,
        goal_projected_eow_revenue: goalCtx?.projected_eow_revenue ?? null,
        goal_pace_required_per_day: goalCtx?.pace_required ?? null,
        goal_days_remaining_in_week: goalCtx?.days_remaining_in_week ?? null,
        goal_on_track_pct: goalCtx?.on_track_pct ?? null,
        goal_gap_to_target: goalCtx?.gap_to_target ?? null,
        goal_trajectory: goalCtx?.reasoning ?? null,
        note: parts.join(' '),
      }
    })(),
    top_products_7d:  top20.map(s => ({ name: s.name, revenue: s.revenue, units: s.units })),
    slow_products_7d: bottom20.map(s => ({ name: s.name, revenue: s.revenue, units: s.units })),
    customers: {
      pos_customer_count: posCustomerCount,
      with_email_count: posCustomerEmailCount,
      marketing_consented_count: posConsentCount,
      marketing_consent_caveat: posConsentCount !== null && posCustomerCount !== null
        ? `MANDATORY: only ${posConsentCount} of ${posCustomerCount} customers have consented to marketing. Emailable/textable audience = ${posConsentCount}, NOT ${posCustomerCount}. Always state this when suggesting campaigns.`
        : 'marketing consent count unavailable — do not state a campaign audience size without querying live',
      total:           custs.length,
      top_5_by_spend:  custs.slice(0, 5).map((c: any) => ({
        name: c.name, total_spent: c.total_spent, visit_count: c.visit_count
      })),
      lapsed_count:  lapsed.length,
      lapsed_sample: lapsed.slice(0, 3).map((c: any) => ({
        name: c.name, last_visit: c.last_visit, total_spent: c.total_spent
      })),
    },
    reviews: {
      average_rating: avgRating,
      recent: revs.slice(0, 3).map((r: any) => ({
        rating: r.rating, text: r.text?.slice(0, 200), date: r.created_at
      })),
    },
    low_stock_alerts: alts,
    // WIRE-1 — loyalty stats so Aria can recommend loyalty actions (winback, redemption pushes)
    loyalty: await loyaltyP,
    // WIRE-2 — gift card liability (outstanding balances) so Aria surfaces the forgotten liability
    gift_cards: await giftCardsP,
    // AM-1 — owner behaviour pattern (when the owner works, what they do most) derived from
    // activity_log. Cache-first (aria_signal_cache 'owner_pattern', 24h). Facts only — Aria adapts
    // timing/tone/suggestions to the owner; small-sample-guarded so few actions never assert a pattern.
    owner_pattern: await ownerPatternP,
    // AM-2 — customer-base visit/purchase pattern (peak visit times, repeat rate, avg basket,
    // new-vs-returning, frequency) from pos_sales + pos_customers. Cache-first (aria_signal_cache
    // 'customer_pattern', 24h). Facts only — Aria tailors timing/offers to how customers actually buy.
    customer_pattern: await customerPatternP,
    // WIRE-3 — labour cost % vs revenue (the rostering moat). Aria flags over/under-staffing.
    labour: await labourP,
    // TP-5 — training compliance facts so Aria can flag overdue / expiring / under-certified (read-only).
    training: await trainingP,
    // WIRE-4 — finance facts (P&L last 30d, cash risk, recon variance, anomaly count). Grounded.
    finance: await financeP,
    // WIRE-5 — returns/store-credit/layby facts. Store credit + returns are DOLLARS; laybys CENTS.
    returns_credit_layby: await returnsCreditLaybyP,
    // WIRE-6 — online ordering facts (today's orders, pending-accept, online revenue). Grounded.
    online_ordering: await onlineOrderingP,
    recent_aria_outcomes: outs,
    aria_intelligence: {
      suggestions_this_month: { worked: hyp_worked, failed: hyp_failed, inconclusive: hyp_total - hyp_worked - hyp_failed },
      success_rate_pct: hyp_successRate,
      summary: hyp_successRate !== null
        ? 'Aria suggestions this month: ' + hyp_worked + ' worked, ' + hyp_failed + " didn't (" + hyp_successRate + '% success rate)'
        : 'No closed hypotheses this month yet',
    },
    cash_position: {
      estimated_net_7d: Math.round(net7 * 100) / 100,
      daily_net: Math.round(dailyNet * 100) / 100,
      runway_signal: dailyNet < 0 ? 'Spending exceeds revenue — monitor cash closely' : 'Revenue exceeding expenses — healthy position',
      summary: 'Estimated 7-day net position: $' + net7.toFixed(0) + '. Daily net: $' + dailyNet.toFixed(2) + '/day.',
    },
    promotions: {
      as_of: todayStr,
      active_count: activePromos.length,
      scheduled_count: scheduledPromos.length,
      active: activePromos.slice(0, 5).map(p => ({
        name: p.name, type: p.promotion_type, discount: p.discount_amount,
        starts_at: p.starts_at, ends_at: p.ends_at, uses: p.current_uses,
        status: 'ACTIVE — live and running now',
      })),
      scheduled: scheduledPromos.slice(0, 5).map(p => ({
        name: p.name, type: p.promotion_type, discount: p.discount_amount,
        starts_at: p.starts_at, ends_at: p.ends_at,
        status: p.starts_at && p.starts_at > todayStr
          ? `SCHEDULED — not live yet (starts ${p.starts_at})`
          : 'INACTIVE — created but not yet activated',
      })),
    },
    top_profit_leak: topLeakData ? {
      title: topLeakData.title,
      monthly_loss: topLeakData.monthly_loss,
      recommendation: topLeakData.recommendation,
      summary: 'Top profit leak: ' + topLeakData.title + ' — costing $' + Number(topLeakData.monthly_loss ?? 0).toFixed(0) + '/month. ' + (topLeakData.recommendation ?? ''),
    } : null,
    weather: weather
      ? (weatherIsDefault
        ? { ...weather, _note: 'This business has no city or suburb saved, so this is the MELBOURNE forecast used as a default — not necessarily the venue\u2019s weather. Say so if you mention it. forecast_48h days are the venue\u2019s calendar days; quote rain_chance alongside temperature.' }
        : { ...weather, _note: 'forecast_48h days are the venue\u2019s calendar days; quote rain_chance alongside temperature.' })
      : { _note: 'Weather data unavailable — proceeding without weather context.' },
    // THREE-TABLE NOTE — prevents split-brain when reading recommendation counts:
    //   aria_actions          = CANONICAL queue (~235 pending for Sip); UI: Autopilot/Brain panel
    //   aria_autopilot_actions = secondary table (~1 pending for Sip); UI: aria-os/status, inbox, wins
    //   aria_action_log        = immutable audit trail (never counts as "recommendations")
    // The block below uses aria_actions (canonical). Use this count when correcting user premises.
    aria_recommendations: (() => {
      if (ariaActionsRaw.status !== 'fulfilled') return null
      const r = ariaActionsRaw.value
      const rows = (r.data ?? []) as Array<{
        title: string | null; category: string | null; priority: string | null
        recommendation: string | null; expected_impact: string | null; created_at: string
      }>
      return {
        _source: 'aria_actions (canonical — NOT aria_autopilot_actions)',
        pending_count: r.count ?? 0,
        top_pending: rows.slice(0, 5).map(a => ({
          title:           a.title,
          category:        a.category,
          priority:        a.priority,
          recommendation:  a.recommendation?.slice(0, 200),
          expected_impact: a.expected_impact,
          created_at:      a.created_at,
        })),
        grounding_note: `Pending recommendation count is ${r.count ?? 0}. If the user states a different number, correct them before answering.`,
        // AUTOPILOT-FIX-1 PART 4: pending actions are autopilot heuristic ALERTS, not verified facts.
        treat_as: 'ALERTS TO VERIFY, NOT FACTS',
        framing_note: 'These pending actions are signals from the autopilot heuristic engine. They may be real issues, statistical artifacts (small sample size / edge cases), or stale alerts that no longer apply. DO NOT repeat their numeric claims (e.g. "19% reconciliation", "data loss", "POS failure") as facts in your response. Verify every figure against available_ground_truth / VERIFIED FIGURES — if a pending action\'s number contradicts ground truth, the ground truth wins and the action should be treated as a false alert.',
      }
    })(),
    seo: await seoP,
  }, null, 2)
}

// Pre-flight guard — call before Claude on analysis routes
export function hasEnoughData(context: string): boolean {
  try {
    return JSON.parse(context)._meta?.has_sales_data === true
  } catch {
    return false
  }
}
