export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 300;

import { allRows } from '@/lib/pos/read-all'
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { supabaseAdmin } from '@/lib/supabase-admin';
import Anthropic from '@anthropic-ai/sdk';
import { NextResponse } from 'next/server';
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { trackAICall } from '@/lib/aria/ai-telemetry'
import { sharedBusinessContext } from '@/lib/aria/shared-business-context'
import { inSlowLane } from '@/lib/db/slow-lane'
import { getSystemPrompt } from '@/lib/aria/get-system-prompt'
import { writeAriaOutcome } from '@/lib/aria/write-outcome'
import { runAriaCouncil, insertCouncilRun } from '@/lib/aria/answer-council'
import type { CouncilOutput } from '@/lib/aria/answer-council'
import { runOrchestrator } from '@/lib/aria/agents/orchestrator'
import { logAICallSafe } from '@/lib/aria/log-ai-call'
import { recentBriefPage } from '@/lib/aria/brief-reuse'
import { pickCanonicalBriefing } from '@/lib/aria/briefing-guard'
import { stripMarkdownToPlainText } from '@/lib/aria/markdown-lite'
import { getBusinessLifecycle, type SetupStep } from '@/lib/aria/business-lifecycle'
import { shapeBriefingRecs, setupCoachRecs, setupCoachBriefing } from '@/lib/aria/briefing-recs'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ businessId: z.string().optional(), force: z.string().optional(), force_refresh: z.string().optional(), fresh: z.string().optional() }).passthrough()

// BRAIN-QUALITY-3 — which card colour/icon family each setup step belongs to in the modal.
const SETUP_CATEGORY: Record<SetupStep['key'], BriefingRec['category']> = {
  add_products: 'stock', import_history: 'revenue', connect_pos: 'revenue', first_sale: 'revenue',
  add_staff: 'compliance', set_weekly_target: 'revenue', set_hours: 'customers',
}

// ── Briefing recommendation builder ───────────────────────────────────────────
// Maps the council's structured brain outputs into the modal's Recommendation type.
type BriefingRec = {
  id: string; priority: 'high' | 'medium' | 'low'
  category: 'revenue' | 'customers' | 'stock' | 'marketing' | 'compliance' | 'reviews'
  title: string; description: string
  action_label: string; action_type: 'winback' | 'review_reply' | 'promotion' | 'reorder' | 'campaign' | 'navigate' | 'dismiss'
  metric: string; metric_label: string; trend: null
  action_payload: { href?: string }
}

function detectCategory(text: string): BriefingRec['category'] {
  const t = text.toLowerCase()
  if (/stock|inventory|reorder|supply|product|out of/i.test(t)) return 'stock'
  if (/customer|retention|winback|lapse|loyal|churn/i.test(t)) return 'customers'
  if (/review|rating|google|feedback/i.test(t)) return 'reviews'
  if (/marketing|campaign|promotion|social|adverti/i.test(t)) return 'marketing'
  if (/compliance|legal|tax|permit|licence/i.test(t)) return 'compliance'
  return 'revenue'
}

function actionForCategory(cat: BriefingRec['category']): Pick<BriefingRec, 'action_label' | 'action_type' | 'action_payload'> {
  switch (cat) {
    case 'stock':       return { action_label: 'Reorder now',      action_type: 'reorder',     action_payload: { href: '/pos/products?filter=low_stock' } }
    case 'customers':   return { action_label: 'Win them back',    action_type: 'winback',     action_payload: { href: '/dashboard/winback' } }
    case 'reviews':     return { action_label: 'Reply to review',  action_type: 'review_reply',action_payload: { href: '/dashboard/reviews' } }
    case 'marketing':   return { action_label: 'Start campaign',   action_type: 'campaign',    action_payload: { href: '/dashboard/winback' } }
    case 'compliance':  return { action_label: 'View details',     action_type: 'navigate',    action_payload: { href: '/dashboard' } }
    default:            return { action_label: 'View dashboard',   action_type: 'navigate',    action_payload: { href: '/dashboard' } }
  }
}

// BRIEF-FIX-1 (BUG 2) — title/description are rendered as raw strings (DailyBriefingModal has zero
// markdown handling), so every string entering a BriefingRec is sanitized to plain text here, once,
// rather than leaving each renderer to cope with whatever markdown a brain happened to produce.
function toTitle(text: string): string {
  const clean = stripMarkdownToPlainText(text)
  const words = clean.trim().split(' ')
  return words.slice(0, 7).join(' ').replace(/[,.:;!?]$/, '') + (words.length > 7 ? '…' : '')
}

function buildBriefingRecs(council: CouncilOutput): BriefingRec[] {
  const recs: BriefingRec[] = []
  let idx = 0

  // 1. Consensus items — all brains agreed → high priority
  for (const rawItem of (council.consensus ?? []).slice(0, 3)) {
    if (!rawItem?.trim()) continue
    const item = stripMarkdownToPlainText(rawItem)
    const cat = detectCategory(item)
    recs.push({ id: 'consensus-' + idx++, priority: 'high', category: cat, title: toTitle(item), description: item, ...actionForCategory(cat), metric: '', metric_label: '', trend: null })
  }

  // 2. Per-brain recommendations — map each brain role to a category
  const brainCatMap: Record<string, BriefingRec['category']> = { growth: 'revenue', risk: 'compliance', strategy: 'marketing', context: 'customers' }
  for (const brain of (council.raw_brain_outputs ?? [])) {
    if (!brain?.succeeded) continue
    const cat = brainCatMap[brain.role] ?? 'revenue'
    for (const rawRec of (brain.recommendations ?? []).slice(0, 1)) {
      if (!rawRec?.trim() || recs.length >= 6) break
      const rec = stripMarkdownToPlainText(rawRec)
      const detectedCat = detectCategory(rec)
      const finalCat = detectedCat !== 'revenue' ? detectedCat : cat
      const confidence = brain.confidence ?? 'medium'
      recs.push({ id: brain.role + '-' + idx++, priority: confidence === 'high' ? 'high' : confidence === 'medium' ? 'medium' : 'low', category: finalCat, title: toTitle(rec), description: rec, ...actionForCategory(finalCat), metric: '', metric_label: '', trend: null })
    }
  }

  // 3. Contested items — brains disagreed → medium priority, worth a look
  for (const rawItem of (council.contested ?? []).slice(0, 2)) {
    if (!rawItem?.trim() || recs.length >= 7) break
    const item = stripMarkdownToPlainText(rawItem)
    const cat = detectCategory(item)
    recs.push({ id: 'contested-' + idx++, priority: 'medium', category: cat, title: toTitle(item), description: item + ' (Aria advisors are split on this — worth reviewing.)', ...actionForCategory(cat), metric: '', metric_label: '', trend: null })
  }

  // 4. Fallback from final_briefing if we still have < 4 cards
  if (recs.length < 4 && council.final_briefing) {
    const cleanBriefing = stripMarkdownToPlainText(council.final_briefing)
    const sentences = cleanBriefing.split(/[.!?]\s+/).map(s => s.trim()).filter(s => s.length > 30)
    const cats: BriefingRec['category'][] = ['revenue', 'customers', 'stock', 'marketing']
    for (let i = 0; i < sentences.length && recs.length < 5; i++) {
      const cat = detectCategory(sentences[i]) !== 'revenue' ? detectCategory(sentences[i]) : cats[i % cats.length]
      recs.push({ id: 'brief-' + idx++, priority: 'medium', category: cat, title: toTitle(sentences[i]), description: sentences[i], ...actionForCategory(cat), metric: '', metric_label: '', trend: null })
    }
  }

  return recs.filter(r => r.title && r.description)
}

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const businessId = searchParams.get('businessId');
  if (!businessId) return NextResponse.json({ error: 'businessId required' }, { status: 400 });
  const pressedRefresh = searchParams.get('force_refresh') === 'true' || searchParams.get('force') === 'true'
  const forceRefresh = searchParams.get('fresh') === 'true' || pressedRefresh

  const { data: business } = await supabase
    .from('businesses')
    .select('*')
    .eq('id', businessId)
    .eq('user_id', user.id)
    .maybeSingle();

  if (!business) return NextResponse.json({ error: 'Not found' }, { status: 404 });

  // ── BRAIN-QUALITY-3 — a business that has never recorded a sale gets its SETUP PLAN, not a council.
  // Live 19 Dec: the council, handed $0 and no lifecycle fact, produced four near-identical "URGENT:
  // verify whether the shop was open" cards for an owner six days into setup. With no trading there is
  // nothing for four advisors to analyse; the honest brief is the concrete missing steps, each linking
  // to the page that does it. Deterministic, no model call ($0). Additive response fields: setup_mode,
  // stage. Any lifecycle-read failure falls through to the normal path (never guesses "new").
  try {
    const lc = await getBusinessLifecycle(businessId, business.timezone)
    if (lc.stage === 'setup') {
      const recommendations: BriefingRec[] = setupCoachRecs(lc.next_steps).map((r, i) => ({
        id: r.id, priority: r.priority, category: SETUP_CATEGORY[lc.next_steps[i].key],
        title: r.title, description: r.description,
        action_label: r.label, action_type: 'navigate', action_payload: { href: r.href },
        metric: '', metric_label: '', trend: null,
      }))
      return NextResponse.json({
        briefing: setupCoachBriefing(business.trading_name ?? business.name ?? null, lc.next_steps, lc.days_since_created),
        recommendations,
        ask_blocks: [],
        council_mode: false,
        setup_mode: true,
        stage: lc.stage,
      })
    }
  } catch (e) {
    console.error('[briefing] lifecycle read failed — continuing with the normal briefing:', (e as Error).message)
  }

  // ── Cache gate: serve today's pre-generated aria_daily_briefings content
  //    rather than running the full council on every page load.
  if (!forceRefresh) {
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: business.timezone || 'Australia/Melbourne' })
    // BRIEF-INTEGRITY-2 — up to 3 rows can now exist for the same (business_id, briefing_date), one
    // per writing pipeline (was a single row with a silent-overwrite race before this). .maybeSingle()
    // would throw once more than one row matches; pickCanonicalBriefing() picks the same row every
    // other read site would pick, deterministically.
    const { data: cachedRows } = await supabaseAdmin
      .from('aria_daily_briefings')
      .select('content, generated_at, pipeline')
      .eq('business_id', businessId)
      .eq('briefing_date', todayStr)
      .not('content', 'is', null)
    const cached = pickCanonicalBriefing(cachedRows ?? [])
    if (cached?.content) {
      return NextResponse.json({
        briefing: cached.content as string,
        recommendations: [],
        ask_blocks: [],
        council_mode: false,
        from_cache: true,
        generated_at: cached.generated_at,
      })
    }
  }

  // MIND-4 (25 Dec 2026) — before the day's brief is written (about 4 am), every dashboard load ran the whole council:
  // eight times in 15 minutes on 25 Dec, about US 7 cents each, while a question to Aria costs under half a cent.
  // `fresh=true` is sent after each invoice or win-back and nobody reads its answer. A brief under six hours old is
  // shown again; the owner's own Refresh always makes a new one.
  if (!pressedRefresh) {
    const page = await recentBriefPage(businessId)
    if (page) return NextResponse.json({ ...page, from_cache: true })
  }

  const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000).toISOString();

  const sevenDaysAgoForScans = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString()

  const [
    { data: recentActivity, count: activityCount },
    { data: activeLeaks },
    { data: lapsedCustomers },
    { data: recentReviews },
    { data: cashSessions },
    { data: overdueCustomers },
    { data: recentStocktakes },
    { data: lowStockProducts },
    { data: recentAudits },
    { data: latestScan },
  ] = await Promise.all([
    allRows(supabase.from('activity_log').select('description', { count: 'exact' }).eq('business_id', businessId).gte('created_at', sevenDaysAgo).order('id')),
    supabase.from('profit_leaks').select('description,monthly_loss').eq('business_id', businessId).eq('status', 'detected'),
    allRows(supabase.from('pos_customers').select('id', { count: 'exact' }).eq('business_id', businessId).lt('last_visit', thirtyDaysAgo).order('id')),
    supabase.from('reviews').select('rating,content').eq('business_id', businessId).order('created_at', { ascending: false }).limit(3),
    supabase.from('pos_cash_sessions').select('variance_cents,closed_at,closed_by').eq('business_id', businessId).eq('status', 'closed').gte('closed_at', sevenDaysAgo).order('closed_at', { ascending: false }).limit(14),
    supabase.from('pos_customers').select('name,current_balance_cents,last_visit').eq('business_id', businessId).gt('current_balance_cents', 0).lt('last_visit', ninetyDaysAgo).limit(20),
    supabase.from('pos_stock_takes').select('status,items_counted,items_with_variance,completed_at').eq('business_id', businessId).order('completed_at', { ascending: false }).limit(1),
    supabase.from('pos_products').select('name,stock_quantity,low_stock_threshold').eq('business_id', businessId).eq('track_stock', true).not('track_inventory', 'is', false).lt('stock_quantity', 5).limit(5),
    supabase.from('pos_shift_audits').select('flagged_items,failed_checks,shift_date').eq('business_id', businessId).gte('shift_date', new Date(Date.now() - 2 * 86400_000).toISOString().slice(0, 10)).order('shift_date', { ascending: false }).limit(5),
    supabase.from('market_price_scans').select('id,finished_at,overpriced_count,underpriced_count,potential_revenue_gain_cents').eq('business_id', businessId).eq('status', 'complete').gte('finished_at', sevenDaysAgoForScans).order('finished_at', { ascending: false }).limit(1),
  ]);

  const totalLeakLoss = (activeLeaks || []).reduce((s: number, l: { monthly_loss?: number }) => s + (l.monthly_loss || 0), 0);

  const cashVariances = (cashSessions || []).map((s: { variance_cents?: number | null }) => s.variance_cents ?? 0);
  const avgVariance = cashVariances.length > 0 ? Math.round(cashVariances.reduce((a: number, b: number) => a + b, 0) / cashVariances.length) : 0;
  const largeVariances = cashVariances.filter((v: number) => Math.abs(v) > 500);

  const overdueTotal = (overdueCustomers || []).reduce((s: number, c: { current_balance_cents?: number }) => s + (c.current_balance_cents ?? 0), 0);

  const lastStocktake = recentStocktakes?.[0];

  // Market price data — only included if a recent scan exists
  const scanRow = latestScan?.[0]
  let marketPriceContext = ''
  if (scanRow) {
    const { data: topOverpriced, error: marketErr } = await supabase
      .from('pos_market_price_cache')
      .select('shelf_price,price_gap_pct,pos_products(name,price)')
      .eq('business_id', businessId)
      .eq('is_overpriced', true)
      .order('price_gap_pct', { ascending: false })
      .limit(1)
    if (marketErr) console.error('[briefing] market price read failed:', marketErr.message)
    const scanDate = new Date(scanRow.finished_at as string).toLocaleDateString('en-AU')
    const overpriced = (scanRow.overpriced_count as number) ?? 0
    const gain = ((scanRow.potential_revenue_gain_cents as number) ?? 0) / 100
    const top = topOverpriced?.[0] as unknown as { shelf_price: number | null; pos_products: { name: string | null; price: number | null } | null } | undefined
    const topItem = top?.pos_products?.name ? { product_name: top.pos_products.name, our_price: top.pos_products.price, market_price: top.shelf_price } : null
    const industryRef = business.industry === 'liquor' ? "Dan Murphy's" : business.industry === 'cafe' ? 'local café average' : 'Coles/Woolworths'
    marketPriceContext = `\nMarket prices (last scanned ${scanDate}): ${overpriced} product${overpriced !== 1 ? 's' : ''} above market vs ${industryRef}.${topItem ? ` Biggest gap: ${topItem.product_name} at $${Number(topItem.our_price ?? 0).toFixed(2)} vs market $${Number(topItem.market_price ?? 0).toFixed(2)}.` : ''} Potential weekly revenue recovery: $${gain.toFixed(2)}.`
  }

  const context = `Business: ${business.name} (${business.industry})
Owner: ${business.owner_name}
Plan: ${business.plan}
Google rating: ${business.google_rating || 'not set'}

Last 7 days: ${activityCount || 0} actions taken
Active profit leaks: ${activeLeaks?.length || 0} totalling $${totalLeakLoss}/mo recoverable
At-risk customers: ${lapsedCustomers?.length || 0}
Recent reviews: ${(recentReviews || []).map((r: { rating?: number }) => `${r.rating}★`).join(', ') || 'none'}

OPERATIONS DATA (feed into briefing):
Cash-up (last 7 days): ${cashSessions?.length || 0} sessions. Avg variance: ${avgVariance > 0 ? '+' : ''}A$${(Math.abs(avgVariance) / 100).toFixed(2)}. ${largeVariances.length > 0 ? largeVariances.length + ' sessions had variance over $5.' : 'All sessions balanced.'}
Overdue customer tabs (90+ days): ${overdueCustomers?.length || 0} customers owing A$${(overdueTotal / 100).toFixed(2)} total.
Last stocktake: ${lastStocktake ? lastStocktake.items_counted + ' items counted, ' + lastStocktake.items_with_variance + ' variances found.' : 'No stocktake on record.'}
Low stock products: ${lowStockProducts?.map((p: { name?: string; stock_quantity?: number }) => p.name + ' (' + p.stock_quantity + ' left)').join(', ') || 'none critical'}
Audit checks (last 48h): ${(() => { const aa = (recentAudits || []) as Array<{failed_checks?: number; flagged_items?: Array<{name: string}>}>; const tot = aa.reduce((s, a) => s + (a.failed_checks ?? 0), 0); const flags = aa.flatMap(a => a.flagged_items ?? []).slice(0,3).map(f => f.name).join(', '); return tot > 0 ? tot + ' required checks failed' + (flags ? ': ' + flags : '') : 'all checks passed'; })()}${marketPriceContext}`.trim();

  // Try council path first — falls back to single-model if it fails
  let council = null
  let usedFallback = false
  try {
    const _bizCtx = await sharedBusinessContext(businessId)
    // I2 GOAL-AWARE — log that Aria was fed the owner's weekly target (or that none is set)
    try {
      const _wt = (JSON.parse(_bizCtx)?.week_tracking ?? {}) as { weekly_target_set?: boolean; weekly_target_pct?: number | null }
      await logAICallSafe({
        business_id: businessId,
        agent_key: 'goal_aware',
        role: 'briefing',
        provider: 'anthropic',
        success: true,
        request_summary: JSON.stringify({ weekly_target_set: _wt.weekly_target_set ?? false, weekly_target_pct: _wt.weekly_target_pct ?? null }),
      })
    } catch { /* logging is best-effort, never block the briefing */ }
    council = await runAriaCouncil(_bizCtx, businessId, 'briefing')
  } catch (e) {
    console.error('[briefing] council failed, using single-model fallback:', (e as Error).message)
    usedFallback = true
  }

  if (council && council.final_briefing) {
    // Fire-and-forget orchestrator — does not delay the briefing response
    if (!usedFallback) {
      runOrchestrator(council, businessId, 'briefing').catch(e =>
        console.error('[orchestrator] failed:', (e as Error).message)
      )
    }
    // BRAIN-QUALITY-3 — server-side backstop: no near-duplicates, badge agrees with wording, no internal tokens.
    const recommendations = shapeBriefingRecs(buildBriefingRecs(council))
    const page = {
      briefing: council.final_briefing,
      recommendations,
      ask_blocks: council.ask_blocks ?? [],
      consensus: council.consensus,
      contested: council.contested,
      confidence_map: council.confidence_map,
      layout: council.layout ?? null,
      council_mode: true,
      generated_at: new Date().toISOString(),
    }
    await insertCouncilRun(businessId, 'briefing', council, false, { page })
    return NextResponse.json(page)
  }

  // FALLBACK: original single-model briefing path — unchanged
  try {
    const _bizCtx = await sharedBusinessContext(businessId)
    const _industry = (JSON.parse(_bizCtx))?.business?.industry ?? 'retail'
    const systemPrompt = getSystemPrompt(_industry as string, _bizCtx)
    const response =
  await trackAICall({ route: 'aria/briefing', model: 'claude-sonnet-4-6', businessId: businessId, purpose: 'daily-briefing' }, () => anthropic.messages.create({
      model: 'claude-sonnet-4-6',
      max_tokens: 300,
      system: systemPrompt,
        tools: [{ type: 'web_search_20250305' as const, name: 'web_search' }],
      messages: [{
        role: 'user',
        content: `Write a short, friendly morning briefing for the business owner. 2-3 sentences max. Be specific and actionable. Context:\n${context}`,
      }],
    }));

    const text = response.content.filter(b => b.type === 'text').map(b => b.text).join('');
    await insertCouncilRun(businessId, 'briefing', null, true)
    return NextResponse.json({ briefing: text, council_mode: false });
  } catch {
    await insertCouncilRun(businessId, 'briefing', null, true)
    return NextResponse.json({ briefing: `Good morning! Aria is running ${activityCount || 0} automations for ${business.name}. Check your dashboard for the latest updates.`, council_mode: false });
  }
}

export const GET = withErrorCapture('aria/briefing', (req: any) => inSlowLane(async () => _GET(req)))
