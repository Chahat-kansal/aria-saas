export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { ownerRoute } from '@/lib/staff/team-actor'
import { resolvePortalIdentity } from '@/lib/staff/portal'
import { BUCKET, docPath } from '@/lib/staff/staff-docs'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

const RouteQuery = z.object({ id: z.string().optional() }).passthrough()

// TEAM-1 — opens one certificate for the owner of that business or the person it belongs to. The link lasts a minute.
async function _GET(req: Request) {
  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const id = qp.params.get('id')
  if (!id) return NextResponse.json({ error: 'id required' }, { status: 400 })
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const [{ data, error }, own, me] = await Promise.all([
    supabaseAdmin.from('staff_documents').select('id,business_id,staff_id').eq('id', id).maybeSingle(), ownerRoute(), resolvePortalIdentity(),
  ])
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const d = data as { business_id: string; staff_id: string } | null
  if (!d || !((!('denied' in own) && d.business_id === own.bid) || (me && me.staff_member_id === d.staff_id))) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data: link, error: e } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(docPath(d.business_id, d.staff_id, id), 60)
  if (e || !link) return NextResponse.json({ error: 'That file could not be opened.' }, { status: 404 })
  return NextResponse.redirect(link.signedUrl)
}

export const GET = withErrorCapture('staff/documents/file', _GET)
