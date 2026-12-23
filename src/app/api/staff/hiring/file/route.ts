export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
/** TEAM-3 — the owner opens an applicant's résumé. The link lasts a minute. */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { validateQuery } from '@/lib/api/validate'
import { teamGate } from '@/lib/staff/team-actor'
import { BUCKET } from '@/lib/staff/staff-docs'
import { loadHiring } from '@/lib/staff/hiring-store'

const Query = z.object({ id: z.string() }).passthrough()
async function _GET(req: Request) {
  const g = await teamGate(null)
  if ('denied' in g) return g.denied
  const qp = validateQuery(req, Query)
  if ('error' in qp) return qp.error
  const file = (await loadHiring(g.actor.businessId)).apps[qp.params.get('id') ?? '']?.file
  if (!file) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const { data, error } = await supabaseAdmin.storage.from(BUCKET).createSignedUrl(file.path, 60)
  return error || !data ? NextResponse.json({ error: 'That file could not be opened.' }, { status: 404 }) : NextResponse.redirect(data.signedUrl)
}
export const GET = withErrorCapture('staff/hiring/file', _GET)
