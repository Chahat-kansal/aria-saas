export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { waitUntil } from '@vercel/functions'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveMembership } from '@/lib/access/membership'
import { hasValidStepUp, stepUpRequired } from '@/lib/auth/step-up'
import { recordDataExport } from '@/lib/security/export-watch'
import { EXPORT_BUCKET, SIGNED_URL_SECONDS, runExport } from '@/lib/aria/export/data-export'

/**
 * PARITY-14+15 P2 (P6) — "Download everything", as a background job.
 *   GET  → the business's last 10 exports; a ready, unexpired one carries a 10-minute signed link.
 *   POST → OWNER-ONLY + step-up (as /api/account/export): queue one, build it right after the response.
 *          One per hour per business. The SCAM-5 export alarm is told (customers + staff are in it).
 */
const NO_STORE = { 'Cache-Control': 'private, no-store' }

async function _GET(_req: Request, _ctx: unknown, { businessId }: BusinessContext) {
  const { data, error } = await supabaseAdmin.from('aria_data_exports')
    .select('id, status, size_bytes, error_message, requested_at, completed_at, expires_at, storage_path')
    .eq('business_id', businessId).order('requested_at', { ascending: false }).limit(10)
  if (error) return NextResponse.json({ error: 'Your exports could not be read.' }, { status: 503, headers: NO_STORE })
  const now = Date.now()
  const out = []
  for (const r of (data ?? []) as Array<Record<string, string | number | null>>) {
    let url: string | null = null
    const path = String(r.storage_path ?? '')
    if (r.status === 'ready' && path.startsWith(businessId + '/') && Date.parse(String(r.expires_at)) > now) {
      const { data: s, error: sErr } = await supabaseAdmin.storage.from(EXPORT_BUCKET).createSignedUrl(path, SIGNED_URL_SECONDS, { download: 'aria-export.zip' })
      if (sErr) console.error('[aria/exports] sign failed:', sErr.message)
      url = s?.signedUrl ?? null
    }
    const { storage_path: _p, ...rest } = r
    void _p
    out.push({ ...rest, download_url: url })
  }
  return NextResponse.json({ exports: out }, { headers: NO_STORE })
}

async function _POST(req: Request, _ctx: unknown, { businessId, userId }: BusinessContext) {
  const m = await resolveMembership(userId, businessId)
  if (!m?.is_owner) return NextResponse.json({ error: 'Only the business owner can export everything.' }, { status: 403, headers: NO_STORE })
  if (!hasValidStepUp(req, userId)) return stepUpRequired()

  const since = new Date(Date.now() - 3_600_000).toISOString()
  const { data: recent, error: rErr } = await supabaseAdmin.from('aria_data_exports').select('id, status')
    .eq('business_id', businessId).gte('requested_at', since).limit(1)
  if (rErr) return NextResponse.json({ error: 'Could not start your export just now. Try again.' }, { status: 503, headers: NO_STORE })
  if ((recent ?? []).length > 0) return NextResponse.json({ error: 'One full export an hour — your last one is still there below.' }, { status: 429, headers: NO_STORE })

  const { data: row, error } = await supabaseAdmin.from('aria_data_exports')
    .insert({ business_id: businessId, requested_by: userId, status: 'queued', scope: ['all'] })
    .select('id, status, requested_at, expires_at').maybeSingle()
  if (error || !row) return NextResponse.json({ error: 'Could not start your export just now. Try again.' }, { status: 500, headers: NO_STORE })

  const [{ count: customers }, { count: staff }] = await Promise.all([
    supabaseAdmin.from('pos_customers').select('id', { count: 'exact', head: true }).eq('business_id', businessId),
    supabaseAdmin.from('staff_members').select('id', { count: 'exact', head: true }).eq('business_id', businessId),
  ])
  await recordDataExport({ businessId, userId, actor: 'Your account', kind: 'customers', rowCount: customers ?? 0, source: 'Full business export (zip)', request: req })
  await recordDataExport({ businessId, userId, actor: 'Your account', kind: 'staff', rowCount: staff ?? 0, source: 'Full business export (zip)', request: req })

  const id = String((row as { id: string }).id)
  waitUntil(runExport(id).then(r => { if (r !== 'ready') console.warn('[aria/exports] export', id, r) }).catch(e => console.error('[aria/exports] run failed:', (e as Error).message)))
  return NextResponse.json({ export: row }, { status: 202, headers: NO_STORE })
}

export const GET = withBusinessContext('aria/exports', _GET)
export const POST = withBusinessContext('aria/exports', _POST)
