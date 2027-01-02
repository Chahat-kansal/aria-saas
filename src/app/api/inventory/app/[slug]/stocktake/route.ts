export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 30

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { resolveBusinessId } from '@/lib/aria/resolve-business'
import { getActingStaff } from '@/lib/inventory/staff-session'
import { resolveOutletId } from '@/lib/inventory/outlet-stock'
import { countBaseline } from '@/lib/inventory/count-baseline'
import { openCount, openStocktake, getStocktake, countStocktakeLine, submitStocktake, generateCycleCountList, countPattern, type CountType } from '@/lib/inventory/stocktake'
import { z } from 'zod'
import { validateOptionalBody, zId, zNumeric } from '@/lib/api/validate'

// M21 B6 — called by the installed inventory staff app, whose offline queue (enqueueSafe) can replay
// an older payload after a deploy: every field optional and wide, unknown keys kept, line lists only
// checked to be lists. The handler keeps its own 400 messages.
const StocktakeBody = z.object({
  action: z.string().nullish(), type: z.string().nullish(), outlet_id: zId.nullish(), session_id: zId.nullish(),
  product_id: zId.nullish(), counted: zNumeric.nullish(),
}).passthrough()

// INV-4 — counting engine endpoint (staff-scoped). GET: cycle list / session detail / open sessions / pattern.
// POST: open|count|submit. A count NEVER moves stock — submit files variances to the owner review queue; the
// owner accepts there. Per-outlet throughout.

type Params = { params: Promise<{ slug: string }> }
const TYPES = new Set<CountType>(['full', 'cycle', 'perpetual'])

const cycleAll = (bid: string, outletId: string | null) => generateCycleCountList(supabaseAdmin, bid, outletId, 5000)

async function _GET(req: Request, { params }: Params) {
  const { slug } = await params
  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const acting = await getActingStaff(bid)
  if (!acting) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const sp = new URL(req.url).searchParams
  const outletId = await resolveOutletId(supabaseAdmin, bid, sp.get('outlet_id'))

  if (sp.get('cycle') === '1') {
    const limit = Math.min(50, Math.max(1, Number(sp.get('limit')) || 10))
    const cycle = await generateCycleCountList(supabaseAdmin, bid, outletId, limit)
    return NextResponse.json({ acting: { id: acting.staff_id, name: acting.staff_name }, outlet_id: outletId, cycle })
  }
  const patternFor = sp.get('pattern')
  if (patternFor) {
    const pattern = await countPattern(supabaseAdmin, bid, patternFor, outletId)
    return NextResponse.json({ pattern })
  }
  // M127 / INV-STOCK-BASELINE — what is still to count in a full count, never-counted things first. Names only: the count is blind.
  if (sp.get('left') === '1') {
    try {
      const [base, open] = await Promise.all([countBaseline(supabaseAdmin, bid, outletId), outletId ? openCount(supabaseAdmin, bid, outletId) : null])
      const done = new Set(open ? ((await getStocktake(supabaseAdmin, bid, open.id))?.lines ?? []).filter(l => l.counted_qty != null).map(l => l.product_id) : [])
      const never = new Set(base.never.map(p => p.id)), all = await cycleAll(bid, outletId)
      const left = [...base.never.map(p => ({ id: p.id, name: p.name, never_counted: true })), ...all.filter(p => !never.has(p.product_id)).map(p => ({ id: p.product_id, name: p.name, never_counted: false }))].filter(p => !done.has(p.id))
      return NextResponse.json({ open, total: base.total, counted_ever: base.counted, left: left.slice(0, 500), left_total: left.length })
    } catch (e) {
      console.error('[inventory/app/stocktake] left:', (e as Error).message)
      return NextResponse.json({ error: 'What is left to count could not be read.' }, { status: 500 })
    }
  }
  const sessionId = sp.get('session_id')
  if (sessionId) {
    const detail = await getStocktake(supabaseAdmin, bid, sessionId)
    return detail ? NextResponse.json(detail) : NextResponse.json({ error: 'Session not found' }, { status: 404 })
  }
  // open sessions (resume list)
  let q = supabaseAdmin.from('pos_stock_takes')
    .select('id, outlet_id, count_type, status, started_by, started_at, items_counted, items_with_variance, total_variance_cents')
    .eq('business_id', bid).eq('status', 'in_progress').order('started_at', { ascending: false }).limit(50)
  if (outletId) q = q.eq('outlet_id', outletId)
  const { data: sessions } = await q
  return NextResponse.json({ acting: { id: acting.staff_id, name: acting.staff_name }, outlet_id: outletId, sessions: sessions ?? [] })
}

async function _POST(req: Request, { params }: Params) {
  const { slug } = await params
  const bid = await resolveBusinessId(supabaseAdmin, slug)
  if (!bid) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const acting = await getActingStaff(bid)
  if (!acting) return NextResponse.json({ error: 'Not signed in' }, { status: 401 })

  const bodyParse = await validateOptionalBody(req, StocktakeBody)
  if ('error' in bodyParse) return bodyParse.error
  const body = bodyParse.data as { action?: string; type?: string; outlet_id?: string | null; session_id?: string; product_id?: string; counted?: number }

  if (body.action === 'open') {
    const type = (TYPES.has(body.type as CountType) ? body.type : 'full') as CountType
    const session = await openStocktake(supabaseAdmin, bid, body.outlet_id ?? null, type, acting.staff_id)
    return session ? NextResponse.json({ ok: true, session }) : NextResponse.json({ error: 'Could not open a session (no outlet?)' }, { status: 400 })
  }
  if (body.action === 'count') {
    if (!body.session_id || !body.product_id) return NextResponse.json({ error: 'session_id and product_id required' }, { status: 400 })
    const line = await countStocktakeLine(supabaseAdmin, bid, body.session_id, body.product_id, Number(body.counted) || 0, acting.staff_id)
    return line ? NextResponse.json({ ok: true, line }) : NextResponse.json({ error: 'Session not open or product not found' }, { status: 400 })
  }
  if (body.action === 'submit') {
    if (!body.session_id) return NextResponse.json({ error: 'session_id required' }, { status: 400 })
    // INV-BASELINE-1 PHASE 2 — 'staff' stated explicitly rather than leaning on the default. Staff
    // counts ALWAYS route to owner review, however small; this is the staff-PIN app.
    const result = await submitStocktake(supabaseAdmin, bid, body.session_id, acting.staff_id, acting.staff_name, 'staff')
    return result ? NextResponse.json({ ok: true, result }) : NextResponse.json({ ok: true, idempotent: true, message: 'Session already submitted' })
  }
  return NextResponse.json({ error: 'Unknown action' }, { status: 400 })
}

export const GET = withErrorCapture('inventory/app/stocktake:get', _GET)
export const POST = withErrorCapture('inventory/app/stocktake:post', _POST)
