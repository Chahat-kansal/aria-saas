export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** BEAT-THEM-1 — the lowest margin a markdown may leave, today's suggestions, and how last night went. Changes no price. No AI call. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateBody } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { resolveMembership } from '@/lib/access/membership'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { proposeMarkdowns } from '@/lib/inventory/fresh'
import { lastNight, loadLearning, markDown, saveFloor } from '@/lib/inventory/markdown-learning'

const Body = z.union([z.object({ floor_pct: z.number().min(0).max(90).nullable() }), z.object({ mark: z.string().uuid(), pct: z.number().min(1).max(100) })])
async function _GET(_req: Request, _c: unknown, { businessId: bid, userId }: BusinessContext) {
  const [doc, today, night, m] = await Promise.all([loadLearning(bid), proposeMarkdowns(supabaseAdmin, bid, null), lastNight(bid), resolveMembership(userId, bid)])
  return NextResponse.json({ floor_pct: doc.floor_pct, proposals: today.proposals, expiring: today.expiring, last_night: night, owner: !!m?.is_owner })
}
async function _POST(req: Request, _c: unknown, { businessId: bid, userId }: BusinessContext) {
  const p = await validateBody(req, Body); if ('error' in p) return p.error
  if ('mark' in p.data) { await markDown(bid, p.data.mark, p.data.pct); return NextResponse.json({ ok: true }) }
  // How little may be earned on an item is the owner's to say.
  if (!(await resolveMembership(userId, bid))?.is_owner) return NextResponse.json({ error: 'Only the owner can change this.' }, { status: 403 })
  await saveFloor(bid, p.data.floor_pct); return NextResponse.json({ ok: true })
}
export const GET = withBusinessContext('pos/eod-markdown/learning', _GET)
export const POST = withBusinessContext('pos/eod-markdown/learning', _POST)
