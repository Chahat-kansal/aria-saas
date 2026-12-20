export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { LIBRARY_COLUMNS } from '@/lib/aria/files/library'

/**
 * PARITY-FEAT-1 P3 (E1–E5) — the owner's file library: every file attached in Ask, newest first.
 *   GET ?goal_id=<uuid>  → only that goal's files (P4)
 * A private chat's files are NOT listed (they carry purge_after and go when the chat goes).
 * Removed files (status 'deleted') are not listed. Business-scoped; admin client after the
 * ownership check (aria_tenant_files is owner-SELECT RLS only).
 */
async function _GET(req: Request, _ctx: unknown, { businessId: bid }: BusinessContext) {
  const goalId = new URL(req.url).searchParams.get('goal_id')
  let q = supabaseAdmin
    .from('aria_tenant_files')
    .select(LIBRARY_COLUMNS)
    .eq('business_id', bid)
    .eq('status', 'ready')
    .is('deleted_at', null)
    .is('purge_after', null)
  if (goalId) q = q.eq('goal_id', goalId)
  const { data, error } = await q.order('created_at', { ascending: false }).limit(200)
  if (error) {
    console.error('[aria/files] list failed:', error.message)
    return NextResponse.json({ error: 'Your files could not be read.' }, { status: 500 })
  }
  return NextResponse.json({ files: data ?? [] })
}

export const GET = withBusinessContext('aria/files', _GET)
