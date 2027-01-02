export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
export const maxDuration = 45

import { tillFloorAnswer } from '@/lib/aria/till-floor-answer'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { allRows } from '@/lib/pos/read-all'
import { noted } from '@/lib/db/saved'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { todayAEST, toAESTStart, startOfWeekAEST, hourOfDayAEST, toAESTWallClock, addDaysYmd, toAESTEnd } from '@/lib/date-au'
import { ARIA_VOICE } from '@/lib/aria-voice-guide'
import Anthropic from '@anthropic-ai/sdk'
import { NextResponse } from 'next/server'
import { getWeatherForecast, getUpcomingHolidays } from '@/lib/external-apis'
import { trackUsage } from '@/lib/track-usage'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { getBusinessContext, hasEnoughData } from '@/lib/aria/get-business-context'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { resolveCostBatch } from '@/lib/inventory/resolve-cost'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { checkFlag, getPosUser, resolvePermissions } from '@/lib/pos/check-permission'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { kindBrief } from '@/lib/aria/business-kind'

// M21 — one chat message from the POS terminal. `message` is required because the handler reads it
// with no guard (message.toLowerCase()) and would crash without it.
const PosChatBody = z.object({
  message: z.string(),
  business_id: z.string().nullish(),
  // MB13 — who is signed in at the till. A cached till does not send it; then nothing changes.
  pos_user_id: z.string().uuid().nullish().catch(null),
}).passthrough()

async function _POST(req: Request) {
  if (!process.env.ANTHROPIC_API_KEY) {
    console.error('[pos-chat] ANTHROPIC_API_KEY is not set')
    return NextResponse.json({ error: 'AI not configured' }, { status: 503 })
  }
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, PosChatBody)
  if ('error' in parsed) return parsed.error
  const { message, business_id } = parsed.data

  const { data: biz } = await supabase
    .from('businesses')
    .select('id,name,industry,industry_subtype,enterprise_policies,city')
    .eq('id', business_id as string)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!biz) return NextResponse.json({
    message: 'Set up your business first and I\'ll start monitoring your sales automatically.',
    cards: [],
    data_tables: null,
    chart: null,
    actions: [{ label: 'Complete Setup', action: 'view_setup', data: {}, color: 'violet', icon: '⚙️' }],
    context_type: 'setup',
  })

  // MB13 — the till runs on the owner's sign-in, so a cashier's question used to be answered as if the owner had
  // asked it: takings, month on month, everything. What is read now follows the person's own till permission.
  if (parsed.data.pos_user_id) {
    const person = await getPosUser(supabaseAdmin, parsed.data.pos_user_id, biz.id)
    if (!person || !checkFlag(resolvePermissions(person), 'can_view_reports')) {
      // Somebody serving still needs "do we have oat milk?" answered: price and stock, by code. Takings stay closed.
      const floor = person ? await tillFloorAnswer(biz.id, message) : null
      return NextResponse.json({
        message: floor ?? 'Takings and reports are not switched on for your till sign-in, so I have not looked them up. I can tell you the price and stock of an item, or what is running low. For the rest, ask the owner or a manager. They can turn this on under Staff, POS users.',
        cards: [], data_tables: null, chart: null, actions: [], context_type: floor ? 'floor' : 'no_permission', action_results: [],
      })
    }
  }

  trackUsage({ business_id: biz.id, event_type: 'pos_chat' })

  // ── Competitor price detection ──────────────────────────────────────────────
  const competitorKeywords = [
    'competitor', 'competition', 'competing', 'other shop', 'other store',
    'price compare', 'am i competitive', 'cheaper', 'more expensive',
    'market price', 'rival', 'nearby', 'down the road', 'same price',
    'dan murphy', 'bws', 'woolworths', 'coles', 'aldi',
  ]
  const isCompetitorQuery = competitorKeywords.some(k => message.toLowerCase().includes(k))

  let mentionedProduct: string | null = null
  if (isCompetitorQuery) {
    const { data: prodNames } = await supabase.from('pos_products')
      .select('name').eq('business_id', biz.id).eq('is_active', true).limit(100)
    const lower = message.toLowerCase()
    mentionedProduct = prodNames?.find(p =>
      lower.includes(p.name.toLowerCase().split(' ')[0].toLowerCase())
    )?.name ?? null
  }

  if (isCompetitorQuery && mentionedProduct) {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://aria-saas-fot6.vercel.app'
    const priceRes = await fetch(`${appUrl}/api/aria/competitor-prices`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie: req.headers.get('cookie') || '' },
      body: JSON.stringify({ business_id: biz.id, product_name: mentionedProduct }),
    }).catch(() => null)

    if (priceRes?.ok) {
      const pd = await priceRes.json()
      const ownPrice = (pd.own_price_cents || 0) / 100
      const avgPrice = (pd.avg_competitor_price_cents || 0) / 100
      const diff = ownPrice - avgPrice
      const diffPct = avgPrice > 0 ? (diff / avgPrice * 100) : 0
      const posLabel = pd.positioning === 'below_market' ? 'below market — you are the cheapest option'
        : pd.positioning === 'above_market' ? 'above market — you are more expensive than competitors'
        : 'at market — you are competitively priced'

      const competitorRows = (pd.competitors || []).map((c: any) => [
        c.competitor_name,
        `A$${(c.price_cents / 100).toFixed(2)}`,
        c.confidence === 'high' ? '✓ Confirmed' : '~ Estimated',
        c.price_cents < pd.own_price_cents ? '🟢 Cheaper' : '🔴 Pricier',
      ])

      return NextResponse.json({
        message: `${mentionedProduct}: you're at A$${ownPrice.toFixed(2)}, ${posLabel}. Market average is A$${avgPrice.toFixed(2)} — you're ${Math.abs(diffPct).toFixed(1)}% ${diff > 0 ? 'above' : 'below'} average.`,
        cards: [
          { type: 'metric', label: 'Your Price', value: ownPrice.toFixed(2), prefix: 'A$', change_pct: Math.abs(diffPct), change_dir: diff > 0 ? 'down' : 'up', color: diff > 0 ? 'amber' : 'green' },
          { type: 'metric', label: 'Market Average', value: avgPrice.toFixed(2), prefix: 'A$', color: 'cyan' },
          { type: 'metric', label: 'Your Margin', value: (pd.own_margin_pct || 0).toFixed(1), suffix: '%', color: (pd.own_margin_pct || 0) > 20 ? 'green' : 'amber' },
        ],
        data_tables: competitorRows.length > 0 ? [{
          title: `Competitor Prices — ${mentionedProduct}`,
          columns: ['Competitor', 'Price', 'Confidence', 'vs You'],
          rows: competitorRows,
          highlight_row: (pd.competitors || []).findIndex(
            (c: any) => c.price_cents === Math.min(...(pd.competitors || []).map((x: any) => x.price_cents))
          ),
        }] : [],
        actions: [
          diff > 0
            ? { label: 'Lower price to match market', action: 'adjust_price', data: { product: mentionedProduct, suggested_cents: Math.round(avgPrice * 100) }, color: 'amber', icon: '📉' }
            : { label: 'View all products', action: 'view_products', data: {}, color: 'violet', icon: '📦' },
          { label: 'Run full competitor scan', action: 'competitor_scan', data: { business_id: biz.id }, color: 'cyan', icon: '🔍' },
        ],
        chart: null,
        context_type: 'competitor_price_comparison',
      })
    }
  }

  const shopTz = await resolveBusinessTimezone(biz.id)
  const day = todayAEST(shopTz)
  const todayStart = new Date(toAESTStart(day, shopTz)) // TZ-1: the shop's midnight
  const yesterdayStart = new Date(toAESTStart(addDaysYmd(day, -1), shopTz))
  // WEEK-1: "THIS WEEK" = calendar week, Monday 00:00 AEST → now (was rolling 7 days)
  const weekStart = new Date(toAESTStart(startOfWeekAEST(shopTz).toISOString().slice(0, 10), shopTz))
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
  const firstOfMonth = day.slice(0, 7) + '-01', lastOfPrevious = addDaysYmd(firstOfMonth, -1)
  const monthStart = new Date(toAESTStart(firstOfMonth, shopTz))
  const lastMonthStart = new Date(toAESTStart(lastOfPrevious.slice(0, 7) + '-01', shopTz))
  const lastMonthEnd = new Date(toAESTEnd(lastOfPrevious, shopTz))

  // INTEL-COMPUTE-1 — every pos_sales query below used to filter `!= 'voided'`, which silently
  // counts 'draft' (held/parked cart) rows as revenue and includes negative-total 'refunded' rows —
  // the exact RULE 6 anti-pattern getRevenueSnapshot() was built to fix elsewhere. This is Aria's
  // live owner-facing chat — the single highest-traffic surface for this bug class — so it's fixed
  // here directly rather than filed to the remainder list. `status = 'completed'` is the only filter
  // that returns real, finished sales.
  const [
    { data: todaySales },
    { data: yesterdaySales },
    { data: weekSales },
    { data: monthSales },
    { data: lastMonthSales },
    { data: topProducts },
    { data: lowStock },
    { data: allProducts },
    { data: promotions },
    { data: salesLast30 },
    { data: customerActivity },
    weather,
  ] = await Promise.all([
    allRows(supabase.from('pos_sales')
      .select('id,total_amount,payment_method,created_at,served_by')
      .eq('business_id', biz.id)
      .eq('status', 'completed')
      .gte('created_at', todayStart.toISOString()).order('id')),
    allRows(supabase.from('pos_sales')
      .select('id,total_amount')
      .eq('business_id', biz.id)
      .eq('status', 'completed')
      .gte('created_at', yesterdayStart.toISOString())
      .lt('created_at', todayStart.toISOString()).order('id')),
    allRows(supabase.from('pos_sales')
      .select('total_amount')
      .eq('business_id', biz.id)
      .eq('status', 'completed')
      .gte('created_at', weekStart.toISOString()).order('id')),
    allRows(supabase.from('pos_sales')
      .select('total_amount')
      .eq('business_id', biz.id)
      .eq('status', 'completed')
      .gte('created_at', monthStart.toISOString()).order('id')),
    allRows(supabase.from('pos_sales')
      .select('total_amount')
      .eq('business_id', biz.id)
      .eq('status', 'completed')
      .gte('created_at', lastMonthStart.toISOString())
      .lte('created_at', lastMonthEnd.toISOString()).order('id')),
    allRows(supabase.from('pos_sale_items')
      .select('product_name,quantity,line_total')
      .eq('business_id', biz.id)
      .gte('created_at', weekStart.toISOString()).order('id')),
    allRows(supabase.from('pos_products')
      .select('id,name,stock_quantity,price,category_id')
      .eq('business_id', biz.id)
      .eq('is_active', true)
      .not('track_stock', 'is', false).not('track_inventory', 'is', false)
      .lt('stock_quantity', 10).order('id')),
    allRows(supabase.from('pos_products')
      .select('id,name,stock_quantity,price,category_id')
      .eq('business_id', biz.id)
      .eq('is_active', true).order('id')),
    supabase.from('pos_promotions')
      .select('name,active')
      .eq('business_id', biz.id)
      .eq('active', true),
    allRows(supabase.from('pos_sales')
      .select('total_amount,created_at')
      .eq('business_id', biz.id)
      .eq('status', 'completed')
      .gte('created_at', thirtyDaysAgo.toISOString()).order('id')),
    allRows(supabase.from('pos_sales')
      .select('customer_id,created_at')
      .eq('business_id', biz.id)
      .eq('status', 'completed')
      .gte('created_at', thirtyDaysAgo.toISOString())
      .not('customer_id', 'is', null).order('id')),
    getWeatherForecast(biz.city || 'Melbourne').catch(() => []),
  ])

  // All values are already in dollars — no conversion needed
  const sumRevenue = (sales: any[] | null) =>
    (sales || []).reduce((s, x) => s + (x.total_amount ?? 0), 0)
  const fmt = (n: number) => (n ?? 0).toFixed(2)

  const todayRevenue      = sumRevenue(todaySales)
  const todayCount        = (todaySales || []).length
  const todayAvg          = todayCount > 0 ? todayRevenue / todayCount : 0
  const yesterdayRevenue  = sumRevenue(yesterdaySales)
  const weekRevenue       = sumRevenue(weekSales)
  const monthRevenue      = sumRevenue(monthSales)
  const lastMonthRevenue  = sumRevenue(lastMonthSales)

  const revenueChangePct = yesterdayRevenue > 0
    ? ((todayRevenue - yesterdayRevenue) / yesterdayRevenue * 100) : 0
  const monthChangePct = lastMonthRevenue > 0
    ? ((monthRevenue - lastMonthRevenue) / lastMonthRevenue * 100) : 0

  const productMap: Record<string, { qty: number; revenue: number }> = {}
  for (const item of (topProducts || [])) {
    if (!item.product_name) continue
    if (!productMap[item.product_name]) productMap[item.product_name] = { qty: 0, revenue: 0 }
    productMap[item.product_name].qty += item.quantity || 0
    productMap[item.product_name].revenue += item.line_total ?? 0
  }
  const topProductsList = Object.entries(productMap)
    .sort((a, b) => b[1].revenue - a[1].revenue)
    .slice(0, 8)
    .map(([name, d], i) => ({ rank: i + 1, name, qty: d.qty, revenue: d.revenue }))

  const paymentBreakdown: Record<string, number> = {}
  for (const sale of (todaySales || [])) {
    const method = sale.payment_method || 'cash'
    paymentBreakdown[method] = (paymentBreakdown[method] || 0) + (sale.total_amount ?? 0)
  }

  const hourlyToday: Record<number, number> = {}
  for (const sale of (todaySales || [])) {
    const hour = hourOfDayAEST(sale.created_at, shopTz)
    hourlyToday[hour] = (hourlyToday[hour] || 0) + (sale.total_amount ?? 0)
  }

  // 30-day aggregations
  const thirtyDayRevenue = (salesLast30 ?? []).reduce((s, x) => s + (x.total_amount ?? 0), 0)
  const thirtyDayCount   = (salesLast30 ?? []).length
  const thirtyDayAvg     = thirtyDayCount > 0 ? thirtyDayRevenue / thirtyDayCount : 0

  const uniqueCustomers = new Set((customerActivity ?? []).map((s: any) => s.customer_id)).size

  const dayMap: Record<number, number> = {}
  for (const sale of (salesLast30 ?? [])) {
    const dow = toAESTWallClock(sale.created_at, shopTz).getUTCDay()
    dayMap[dow] = (dayMap[dow] ?? 0) + (sale.total_amount ?? 0)
  }
  const dayNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat']
  const salesByDay = Object.entries(dayMap)
    .sort((a, b) => b[1] - a[1])
    .map(([d, rev]) => `${dayNames[Number(d)]}: A$${fmt(rev)}`)

  const hotWeekend = (weather as any[]).slice(0, 7).some((d: any) => d.is_hot)
  const holidays = getUpcomingHolidays(7, 'VIC')

  const ctx = `
LIVE BUSINESS DATA for ${biz.name} (${biz.industry}) — pulled right now from the database:

${kindBrief(biz)}

LAST 30 DAYS:
  Total revenue: A$${fmt(thirtyDayRevenue)}
  Total transactions: ${thirtyDayCount}
  Average transaction: A$${fmt(thirtyDayAvg)}
  Unique customers: ${uniqueCustomers}

  Revenue by day of week (highest first):
  ${salesByDay.join(', ') || 'No data'}

TODAY (${new Date().toLocaleDateString('en-AU')}):
  Revenue: A$${fmt(todayRevenue)} (${revenueChangePct >= 0 ? '+' : ''}${revenueChangePct.toFixed(1)}% vs yesterday)
  Transactions: ${todayCount} (avg A$${fmt(todayAvg)})
  Yesterday: A$${fmt(yesterdayRevenue)}, ${(yesterdaySales || []).length} transactions
  Payment breakdown: ${Object.entries(paymentBreakdown).map(([m, v]) => `${m}: A$${fmt(v)}`).join(', ') || 'No sales yet'}

THIS WEEK: A$${fmt(weekRevenue)}
THIS MONTH: A$${fmt(monthRevenue)} (${monthChangePct >= 0 ? '+' : ''}${monthChangePct.toFixed(1)}% vs last month)
LAST MONTH: A$${fmt(lastMonthRevenue)}

TOP PRODUCTS THIS WEEK:
${topProductsList.map(p => `  ${p.rank}. ${p.name}: ${p.qty} sold, A$${fmt(p.revenue)} revenue`).join('\n') || '  No sales data yet'}

LOW STOCK ALERTS (under 10 units):
${(lowStock || []).map(p => `  ⚠️ ${p.name}: ${p.stock_quantity} remaining`).join('\n') || '  None — all good'}

TOTAL PRODUCTS: ${(allProducts || []).length}
ACTIVE PROMOTIONS: ${(promotions || []).map((p: any) => p.name).join(', ') || 'None'}

WEATHER: ${hotWeekend ? '☀️ Hot weekend forecast — expect increased cold drink demand' : '🌤 Mild conditions'}
UPCOMING: ${holidays.length > 0 ? holidays.slice(0, 2).map((h: any) => `${h.name} in ${h.days_away} days`).join(', ') : 'None this week'}

HOURLY TODAY: ${Object.entries(hourlyToday).sort((a, b) => Number(a[0]) - Number(b[0])).map(([h, v]) => `${h}:00=A$${fmt(v)}`).join(', ') || 'No sales yet'}
`

  const systemPrompt = `You are Aria, the autonomous AI brain of ${biz.name}.
You have ALREADY pulled live data from the database — it is included below.
You NEVER ask the owner to "show you data" or "give you numbers." You already have it.
You use it to give specific, actionable answers immediately.

${ctx}

BEHAVIOUR RULES:
1. Answer immediately using the data above. NEVER ask for data you already have.
2. Be specific. Use exact dollar amounts, product names, percentages from the data.
   Never say "check your X" or "look at your Y" if you can already see it.
3. If the data shows nothing useful for the question, use what you do have or say
   "I can see you haven't had any sales recorded yet — once you start selling,
   I'll give you real insights here."
4. Australian English (no z's). Confident. Direct. Like a sharp business partner,
   not a chatbot. Max 3-4 sentences in the message field.
5. If asked something outside your data (weather excluded — you have that),
   say "I'm focused on your business data — ask me about sales, stock, customers, or pricing."

RESPONSE FORMAT — return ONLY valid JSON, no other text:
{
  "message": "Your answer here using real data — specific numbers, direct insight",
  "cards": [
    {
      "type": "metric",
      "label": "Label",
      "value": "1,234.50",
      "prefix": "A$",
      "suffix": "",
      "change_pct": 12.5,
      "change_dir": "up",
      "color": "green"
    }
  ],
  "data_tables": [
    {
      "title": "Top Products This Week",
      "columns": ["Product", "Sold", "Revenue"],
      "rows": [["Coopers Pale", "48", "A$264.00"]],
      "highlight_row": 0
    }
  ],
  "chart": {
    "type": "bar",
    "labels": ["9am", "10am", "11am"],
    "values": [120, 340, 280],
    "label": "Revenue by Hour",
    "color": "#00E5FF"
  },
  "actions": [
    {
      "label": "Button label",
      "action": "view_report",
      "data": {},
      "color": "violet",
      "icon": "📈"
    }
  ],
  "context_type": "sales_overview"
}

CARD RULES:
- Always include 2-4 metric cards when you have relevant numbers
- change_dir: "up" (green), "down" (red), "flat" (grey)
- Colors: "green","red","amber","violet","cyan","blue"
- All money with A$ prefix

TABLE RULES:
- Include when answering product performance, low stock, or comparison questions
- Max 8 rows. highlight_row: 0 for top row

CHART RULES:
- Bar chart for hourly/daily data. null if no chart adds value

ACTION RULES:
- Always include 2-3 relevant action buttons
- Available: create_promotion, reorder_product, view_report, adjust_price,
  open_orders, view_products, close_register, create_order, adjust_stock,
  run_autopilot, view_terminal, view_customers, view_agents, view_setup

EXAMPLE — "how can I increase sales?":
{
  "message": "Your top earner is [top product] at A$[X] this week. Your best day is [day]
    (A$[Y] avg) and your worst is [day] (A$[Z] avg). Three moves: 1) Push [slow product]
    with a promotion — it's barely moving. 2) Roster more staff on [best day]. 3) Your
    average transaction is A$[avg] — upsell to lift it above A$[target].",
  "cards": [real numbers from data],
  "actions": [relevant navigation buttons]
}

TONE: Direct, specific, Australian English, A$ always.`

  // Zero-data early return — new business with no sales yet
  if (thirtyDayCount === 0 && todayCount === 0) {
    return NextResponse.json({
      message: "I'm watching your business but haven't seen any sales yet. Once your first sale goes through the terminal, I'll start giving you real insights — top products, best times, customer patterns, all of it. Make your first sale and come back.",
      cards: [],
      data_tables: null,
      chart: null,
      actions: [{ label: 'Open Terminal', action: 'view_terminal', data: {}, color: 'violet', icon: '🏪' }],
      context_type: 'sales_overview',
      action_results: [],
    })
  }

  const client = new Anthropic()
  const response = await trackAICall({ route: 'aria/pos-chat', model: 'claude-sonnet-4-6', businessId: business_id ?? undefined, purpose: 'pos-chat' }, () => client.messages.create({
    model: 'claude-sonnet-4-6',
    max_tokens: 1000,
        tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      temperature: 0.75,
    system: systemPrompt,
    messages: [{ role: 'user', content: message }],
  }))

  const raw = response.content[0].type === 'text' ? response.content[0].text : '{}'

  const _fallback = { message: raw, cards: [], data_tables: null, chart: null, actions: [], context_type: 'general' }
  let structured: any
  try {
    const { parseLLMJsonOr } = await import('@/lib/ai-json');
    structured = parseLLMJsonOr<typeof _fallback>(raw, _fallback, 'aria/pos-chat')
  } catch {
    structured = _fallback
  }

  // INTEL-COMPUTE-1 — the owner-facing `message` prose is the one field here most likely to be read
  // and acted on directly, and the model is free-texting it despite ctx already containing every real
  // figure. Redact (not strip — keeps the sentence, just removes the bad token) any $/%/count that
  // doesn't match a real number from ctx, rather than let a hallucinated figure reach the owner.
  if (structured.message) {
    const { guardOutput, numbersIn } = await import('@/lib/aria/ground-guard')
    structured.message = (await guardOutput(structured.message, numbersIn(ctx), {
      mode: 'redact', ignorePercent: false, businessId: biz.id, surface: 'pos-chat/message',
    })).text
  }

  // INTEL-COMPUTE-3 — cards[].value/chart.values were the one part of this response with ZERO
  // guard of any kind (the model hand-transcribes ctx numbers into them, with real risk of
  // transposition/rounding/invention). Flag-mode only — never mutates the JSON, since a strip/redact
  // pass here risks corrupting the cards/chart structure the UI renders (a real regression risk
  // flagged and deliberately deferred last sprint). This makes an ungrounded card/chart figure
  // auditable (logged to aria_ai_calls) rather than silently unchecked, without that corruption risk.
  try {
    const { guardOutput, numbersIn } = await import('@/lib/aria/ground-guard')
    const structuredNumericText = JSON.stringify({ cards: structured.cards, chart: structured.chart })
    await guardOutput(structuredNumericText, numbersIn(ctx), {
      mode: 'flag', businessId: biz.id, surface: 'pos-chat/cards-chart',
    })
  } catch { /* audit-only — never blocks the response */ }

  // Auto-create draft order for low stock if action requests it
  const actionResults: any[] = []
  for (const action of (structured.actions || [])) {
    if (action.auto_execute && action.action === 'create_order') {
      // MS11 PHASE 1 — resolved cost, not the raw column. The old lines wrote
      // `(p.cost_price ?? 0) * 100` cents into a draft the owner approves: a fabricated
      // price*0.4 figure at best, a fabricated $0.00 at worst. unit_cost_cents keeps the existing
      // 0-means-unknown JSON convention (consumers already render 0 as "cost unknown"); the
      // stored TOTAL covers priced lines only and says so — never a false exact total.
      const chatCostMap = await resolveCostBatch(supabase, biz.id, null)
      const items = (lowStock || []).slice(0, 10).map(p => {
        const rc = chatCostMap.get(p.id as string)
        const unitCents = rc?.cost != null && rc.cost > 0 ? Math.round(rc.cost * 100) : 0
        return {
          product_id: p.id,
          product_name: p.name,
          current_stock: p.stock_quantity,
          suggested_qty: 24,
          manual_qty: null,
          unit_cost_cents: unitCents,
          total_cost_cents: 24 * unitCents,
          reason: 'Low stock — auto-ordered by Aria',
        }
      })
      if (items.length > 0) {
        const unpricedCount = items.filter(i => i.unit_cost_cents === 0).length
        const pricedTotal = items.reduce((s, i) => s + i.total_cost_cents, 0)
        const unpricedNote = unpricedCount > 0
          ? ` ${unpricedCount} of ${items.length} lines have no recorded cost — the total covers priced lines only.`
          : ''
        noted(await supabase.from('purchase_order_drafts').insert({
          business_id: biz.id,
          draft_type: 'ai_generated',
          status: 'pending_approval',
          items,
          total_cost_cents: unpricedCount === items.length ? null : pricedTotal,
          aria_reasoning: 'Created by Aria chat — low stock detected.' + unpricedNote,
          week_starting: new Date().toISOString().split('T')[0],
        }), 'purchase_order_drafts insert')
        actionResults.push({ type: 'order_created', message: `Draft order created for ${items.length} products` })
      }
    }
  }

  return NextResponse.json({ ...structured, action_results: actionResults })
}

export const POST = withErrorCapture('aria/pos-chat', _POST)
