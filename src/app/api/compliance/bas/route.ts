export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { allRows, orStop } from '@/lib/pos/read-all'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getCurrentQuarter, priorQuarter } from '@/lib/agents/bas-agent'
import { businessToday, ymdDiffDays } from '@/lib/date-au'
import { upsertAriaAction } from '@/lib/aria/upsert-aria-action'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

// FIX-SWEEP-A P7 — SUPERSEDED: a local getPriorQuarter() read the SERVER clock (`new Date()`,
// `getMonth()` in UTC on Vercel), so in the first hours of a new quarter in Australia it answered the
// quarter before last. The prior quarter is now `priorQuarter(q)` (bas-agent.ts) of the venue's quarter.

// FIX-SWEEP-A P7 — dates and day counts on the venue's calendar (`today` = its local YYYY-MM-DD), not
// the server's: `new Date(yr, m, d)` is midnight UTC on Vercel, so counts were off by up to a day.
function getAuTaxCalendar(today: string): Array<{ label: string; type: string; date: string; days_until: number }> {
  const DATES: Array<{ label: string; type: string; month: number; day: number }> = [
    { label: 'BAS/PAYG Q2 due',   type: 'bas',   month: 1,  day: 28 },
    { label: 'Super Q3 due',       type: 'super', month: 0,  day: 28 },
    { label: 'BAS/PAYG Q3 due',   type: 'bas',   month: 3,  day: 28 },
    { label: 'Super Q4 due',       type: 'super', month: 3,  day: 28 },
    { label: 'BAS/PAYG Q4 due',   type: 'bas',   month: 6,  day: 28 },
    { label: 'Super Q1 due',       type: 'super', month: 9,  day: 28 },
    { label: 'BAS/PAYG Q1 due',   type: 'bas',   month: 9,  day: 28 },
    { label: 'Super Q2 due',       type: 'super', month: 0,  day: 28 },
  ]
  const upcoming: Array<{ label: string; type: string; date: string; days_until: number }> = []
  for (let yearOffset = 0; yearOffset <= 1; yearOffset++) {
    const yr = Number(today.slice(0, 4)) + yearOffset
    for (const d of DATES) {
      const date = `${yr}-${String(d.month + 1).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`
      const days = ymdDiffDays(today, date)
      if (days >= -7) {
        upcoming.push({ label: d.label, type: d.type, date, days_until: days })
      }
    }
  }
  upcoming.sort((a, b) => a.days_until - b.days_until)
  return upcoming.slice(0, 8)
}

async function _GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const business_id = searchParams.get('business_id')
  if (!business_id) return NextResponse.json({ error: 'business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses')
    .select('id, name, gst_registered_from, timezone')
    .eq('id', business_id).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Not found' }, { status: 404 })

  // FIX-SWEEP-A P7 — the venue's clock (businesses.timezone; date-au falls back to Melbourne), not the
  // server's. The same `getCurrentQuarter(at, tz)` the BAS draft route already uses.
  const tz = (biz as { timezone?: string | null }).timezone ?? null
  const now = new Date()
  const today = businessToday(tz, now)
  const q = getCurrentQuarter(now, tz)
  const pq = priorQuarter(q)
  const daysUntilDue = ymdDiffDays(today, q.due_date.toISOString().slice(0, 10))

  // Fetch current quarter BAS draft (populated by bas-agent cron)
  const { data: draft } = await supabaseAdmin
    .from('bas_drafts')
    .select('id,quarter,period_start,period_end,due_date,status,g1_total_sales,field_1a_gst_on_sales,field_1b_gst_credits,net_gst,w1_total_salary_wages,w2_amounts_withheld,total_super,total_payable,notes')
    .eq('business_id', business_id)
    .eq('period_start', q.period_start.toISOString().slice(0, 10))
    .maybeSingle()

  // Fetch business_expenses for 1B GST credits.
  // INTEL-COMPUTE-1 — this used to be `totalExpenses * 0.1`, treating amount as GST-EXCLUSIVE and
  // adding 10% on top. business_expenses.amount is a GST-inclusive dollar figure (the normal
  // convention for a logged expense — e.g. a $110 supplier invoice is entered as $110, not $100),
  // so the correct GST-credit extraction is `amount * rate/(1+rate)`, the exact formula
  // bas-agent.ts's generateBasDraft() already uses correctly for both G1 sales and 1B credits on
  // supplier_invoices (src/lib/agents/bas-agent.ts:139,154). The old formula overstated every
  // credit by 10% (a $110 inclusive expense yielded $11 here instead of the correct $10).
  //
  // INTEL-COMPUTE-2 — this fallback also had NO period filter at all: it summed ALL-TIME
  // business_expenses (a different table from bas-agent.ts's period-scoped supplier_invoices) and
  // used it as this quarter's 1B credits whenever bas_drafts hasn't been populated yet (new
  // business, or before the quarter's first cron run). Confirmed live: Sip Cafe's all-time
  // business_expenses = $1,300 -> old fallback = $118.18, vs the canonical bas-agent draft's
  // period-scoped $0.00 for the current quarter (no supplier invoices this quarter). Scoped to the
  // current quarter's real period below, matching bas-agent.ts's own window.
  const GST_RATE = 0.10
  const { data: expenses } = await orStop(allRows(supabaseAdmin
    .from('business_expenses')
    .select('amount')
    .eq('business_id', business_id)
    .gte('expense_date', q.period_start.toISOString().slice(0, 10))
    .lte('expense_date', q.period_end.toISOString().slice(0, 10)).order('id')))

  const totalExpenses = (expenses ?? []).reduce((s, e) => s + (Number(e.amount) || 0), 0)
  const gstOnExpenses = +(totalExpenses * GST_RATE / (1 + GST_RATE)).toFixed(2)

  // Merge: if draft has field_1b_gst_credits use it, otherwise derive from expenses
  const field1b = draft?.field_1b_gst_credits ?? gstOnExpenses

  // Fetch prior quarter for GST spike comparison
  const { data: priorDraft } = await supabaseAdmin
    .from('bas_drafts')
    .select('field_1a_gst_on_sales,net_gst')
    .eq('business_id', business_id)
    .eq('period_start', pq.period_start.toISOString().slice(0, 10))
    .maybeSingle()

  // Aria Intelligence: 14-day reminder
  if (daysUntilDue >= 1 && daysUntilDue <= 14 && draft && draft.status !== 'lodged') {
    upsertAriaAction({
      business_id,
      category: 'compliance',
      priority: 'high',
      title: `BAS ${q.quarter} due in ${daysUntilDue} day${daysUntilDue !== 1 ? 's' : ''}`,
      recommendation: `Lodge your BAS for ${q.quarter} by ${q.due_date.toLocaleDateString('en-AU')}. Net GST: $${(draft.net_gst ?? 0).toFixed(0)}`,
      reason: 'ATO quarterly lodgement deadline approaching',
      source: 'compliance_page',
    }).catch(() => null)
  }

  // Aria Intelligence: GST spike > 20% vs prior quarter
  if (draft && priorDraft) {
    const cur = draft.field_1a_gst_on_sales ?? 0
    const prev = priorDraft.field_1a_gst_on_sales ?? 0
    if (prev > 0 && (cur - prev) / prev > 0.2) {
      upsertAriaAction({
        business_id,
        category: 'compliance',
        priority: 'high',
        title: `GST spike detected — ${q.quarter}`,
        recommendation: `GST collected is ${Math.round(((cur - prev) / prev) * 100)}% higher than prior quarter. Review before lodging.`,
        reason: `Prior: $${prev.toFixed(0)}, Current: $${cur.toFixed(0)}`,
        source: 'compliance_page',
      }).catch(() => null)
    }
  }

  return NextResponse.json({
    quarter: q.quarter,
    period_start: q.period_start.toISOString().slice(0, 10),
    period_end: q.period_end.toISOString().slice(0, 10),
    due_date: q.due_date.toISOString().slice(0, 10),
    days_until_due: daysUntilDue,
    draft: draft ? { ...draft, field_1b_gst_credits: field1b } : null,
    total_expenses: +totalExpenses.toFixed(2),
    gst_on_expenses: gstOnExpenses,
    prior_gst: priorDraft?.field_1a_gst_on_sales ?? null,
    tax_calendar: getAuTaxCalendar(today),
  })
}

export const GET = withErrorCapture('compliance/bas', _GET)
