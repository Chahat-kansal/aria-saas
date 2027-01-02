export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
/** MS-NOTICE (M53) — what happened to one product, customer, supplier or order. Read only. The owner, or a manager with a login, each seeing what they may (record-history/access.ts). */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getBid } from '@/lib/auth/get-bid'
import { resolveMembership } from '@/lib/access/membership'
import { getPosUser, resolvePermissions } from '@/lib/pos/check-permission'
import { both, OWNER, viewerFrom } from '@/lib/record-history/access'
import { readHistory } from '@/lib/record-history/read'
import { RECORD_TYPES, type RecordType } from '@/lib/record-history/words'

const Query = z.object({ type: z.string().optional(), id: z.string().optional(), till_user: z.string().optional() }).passthrough()
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const no = (error: string, status: number) => NextResponse.json({ error }, { status })

async function _GET(req: Request) {
  const q = validateQuery(req, Query); if ('error' in q) return q.error
  const type = q.params.get('type') as RecordType, id = q.params.get('id') ?? '', till = q.params.get('till_user')
  if (!RECORD_TYPES.includes(type) || !UUID.test(id)) return no('type and id are needed', 400)
  const supabase = createServerSupabaseClient(), { data: { user } } = await supabase.auth.getUser()
  if (!user) return no('Unauthorized', 401)
  const bid = await getBid(supabase, user.id), me = bid ? await resolveMembership(user.id, bid) : null
  if (!bid || !me) return no('Only the owner, or a manager with a login, can see this.', 403)
  let viewer = me.is_owner ? OWNER : viewerFrom(me.permissions)
  // The owner's login with somebody else signed in on the till. It can only take away. A name that is not found sees what a cashier sees.
  if (till && till !== 'owner') { const u = UUID.test(till) ? await getPosUser(supabaseAdmin, till, bid) : null; if (u?.role !== 'owner') viewer = both(viewer, viewerFrom(u ? resolvePermissions(u) as unknown as Record<string, unknown> : {})) }
  try {
    const h = await readHistory({ businessId: bid, type, id, viewer, userId: user.id })
    if (h === null) return no('That record was not found.', 404)
    if (h === 'not_allowed') return no('Your permissions do not include this history. The owner can change that under Till roles.', 403)
    return NextResponse.json(h)
  } catch (e) { console.error('[records/history]', (e as Error).message); return no('The history could not be read just now. This does not mean there is none.', 500) }
}
export const GET = withErrorCapture('records/history', _GET)
