export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { resolveMembership } from '@/lib/access/membership'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { searchTerm } from '@/lib/owner-phone/search-term'

// ARIA-PHONE-2 — GET /api/owner/phone-search?business_id=X&q=oat — the phone's one search box, for things in the shop.
// Names and the one fact that tells them apart; never a phone number, an email or a pay rate. Owner only: a linked manager searches apps.
const Query = z.object({ business_id: z.string().optional(), q: z.string().optional() }).passthrough()
async function _GET(req: Request) {
  const v = validateQuery(req, Query)
  if ('error' in v) return v.error
  const c = await ownerRouteContext(v.data.business_id)
  if (!c.ok) return c.res
  if (!(await resolveMembership(c.userId, c.businessId))?.is_owner) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const q = searchTerm(v.data.q)
  if (!q) return NextResponse.json({ products: [], customers: [], staff: [] })
  const like = '%' + q + '%', bid = c.businessId
  const [p, cu, s] = await Promise.all([
    supabaseAdmin.from('pos_products').select('id, name, price, stock_quantity, track_inventory').eq('business_id', bid).is('deleted_at', null).eq('is_active', true).ilike('name', like).order('name').limit(5),
    supabaseAdmin.from('pos_customers').select('id, name, last_visit_at').eq('business_id', bid).is('deleted_at', null).ilike('name', like).order('name').limit(5),
    supabaseAdmin.from('staff_members').select('id, first_name, last_name, position').eq('business_id', bid).or('first_name.ilike.' + like + ',last_name.ilike.' + like).order('first_name').limit(5),
  ])
  const bad = p.error ?? cu.error ?? s.error
  if (bad) { console.error('[owner/phone-search] read failed:', bad.message); return NextResponse.json({ error: 'unavailable' }, { status: 503 }) }
  return NextResponse.json({
    products: (p.data ?? []).map(x => ({ id: x.id, name: x.name, price: x.price, stock: x.track_inventory ? x.stock_quantity : null })),
    customers: (cu.data ?? []).map(x => ({ id: x.id, name: x.name, last_visit_at: x.last_visit_at })),
    staff: (s.data ?? []).map(x => ({ id: x.id, name: [x.first_name, x.last_name].filter(Boolean).join(' '), position: x.position })),
  }, { headers: { 'Cache-Control': 'private, no-store' } })
}

export const GET = withErrorCapture('owner/phone-search', _GET)
