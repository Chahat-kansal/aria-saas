export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'

/**
 * PARITY-FEAT-1 P2 (parity A14) — delete private chats whose keep-period has ended.
 *
 * Calls aria_purge_expired_incognito() (20261220010828_parity_03), which deletes incognito threads
 * past purge_after — their feedback cascades with them — and writes ONE id-only row per thread to
 * deletion_audit_log (reason 'incognito_expired', old_data NULL: the content is never copied).
 * The founder decided the 30-day keep period; this job only carries it out.
 *
 * Runs nightly from the h17 dispatcher (≈ 04:00 AEDT). pg_cron is not installed, hence a Vercel
 * cron. Batches of 500, up to 10 batches a run; anything left rolls to the next night.
 */
export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  let purged = 0
  for (let batch = 0; batch < 10; batch++) {
    const { data, error } = await supabaseAdmin.rpc('aria_purge_expired_incognito', { p_limit: 500 })
    if (error) {
      console.error('[purge-incognito] purge failed:', error.message)
      return NextResponse.json({ ok: false, purged, error: error.message }, { status: 500 })
    }
    const n = Number(data) || 0
    purged += n
    if (n < 500) break
  }
  console.log('[purge-incognito] purged', purged)
  return NextResponse.json({ ok: true, purged })
}
