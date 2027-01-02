export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** M28 — ?business_id=&till=1&till_user=: the one line on Home and in the till. Takings only for those allowed to see them. No model. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { ownerRouteContext } from '@/lib/owner-app/owner-route'
import { maySeeReports, resolveMembership } from '@/lib/access/membership'
import { checkFlag, getPosUser, resolvePermissions } from '@/lib/pos/check-permission'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { seesTakings } from '@/lib/today/strip'
import { loadStrip } from '@/lib/today/strip-load'

const Query = z.object({ business_id: z.string().optional(), till: z.string().optional(), till_user: z.string().optional() }).passthrough()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

async function _GET(req: Request) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const c = await ownerRouteContext(q.params.get('business_id'))
  if (!c.ok) return c.res
  const me = await resolveMembership(c.userId, c.businessId), on = q.params.get('till') === '1', id = q.params.get('till_user') || null
  let userMay = false, hasStaffLogins = false
  if (on && id && id !== 'owner') { const u = UUID.test(id) ? await getPosUser(supabaseAdmin, id, c.businessId) : null; userMay = !!u && (u.role === 'owner' || checkFlag(resolvePermissions(u), 'can_view_reports')) }
  if (on && !id) {
    const r = await supabaseAdmin.from('pos_users').select('id', { count: 'exact', head: true }).eq('business_id', c.businessId).eq('is_active', true)
    hasStaffLogins = !!r.error || (r.count ?? 0) > 0 // a failed read hides the takings
  }
  const takings = seesTakings(maySeeReports(me), { on, user: id, userMay, hasStaffLogins })
  return NextResponse.json(await loadStrip(c.businessId, { takings, needs: !!me && (!on || takings) }))
}
export const GET = withErrorCapture('today/strip', _GET)
