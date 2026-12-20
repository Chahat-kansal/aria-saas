export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { FILES_BUCKET } from '@/lib/aria/files/library'
import { retentionPurgeActive } from '@/lib/aria/privacy/retention'

/**
 * PARITY-14+15 P2 (P6) — carries out the owners' keep-periods.
 *   1 · library files older than a business's files_retention_days: the stored file is removed from the
 *       private bucket FIRST, then the row is marked deleted (status/deleted_at — the row stays as the record).
 *   2 · aria_retention_purge(): chats past chat_retention_days (pinned + private chats excluded), evidence past
 *       retain_until, expired/revoked share links > 90 days, rule firings > 2 years. Ids only to deletion_audit_log.
 *
 * ⚠️ NOT SCHEDULED, AND INERT UNTIL ARIA_RETENTION_PURGE=on. It deletes data, including the 180-day
 * evidence default that applies to every business without anyone choosing it — that is the founder's
 * call (RUN-PARITY-14-15, PARKED). When switched on, add it to a dispatcher.
 */
export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  if (!retentionPurgeActive()) return NextResponse.json({ ok: true, skipped: 'ARIA_RETENTION_PURGE is not on' })

  const { data: settings, error } = await supabaseAdmin.from('aria_privacy_settings').select('business_id, files_retention_days').not('files_retention_days', 'is', null)
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  let filesRemoved = 0
  for (const s of (settings ?? []) as Array<{ business_id: string; files_retention_days: number }>) {
    const cutoff = new Date(Date.now() - s.files_retention_days * 86_400_000).toISOString()
    const { data: files, error: fErr } = await supabaseAdmin.from('aria_tenant_files').select('id, storage_path')
      .eq('business_id', s.business_id).eq('status', 'ready').is('deleted_at', null).lt('created_at', cutoff).limit(200)
    if (fErr) { console.error('[retention-purge] files read failed:', fErr.message); continue }
    for (const f of (files ?? []) as Array<{ id: string; storage_path: string }>) {
      if (!f.storage_path.startsWith(s.business_id + '/')) continue
      const { error: rmErr } = await supabaseAdmin.storage.from(FILES_BUCKET).remove([f.storage_path])
      if (rmErr) { console.error('[retention-purge] remove failed:', rmErr.message); continue }
      const { error: uErr } = await supabaseAdmin.from('aria_tenant_files').update({ status: 'deleted', deleted_at: new Date().toISOString() }).eq('id', f.id).eq('business_id', s.business_id)
      if (uErr) console.error('[retention-purge] mark deleted failed:', uErr.message); else filesRemoved++
    }
  }
  const { data: purged, error: pErr } = await supabaseAdmin.rpc('aria_retention_purge', { p_limit: 1000 })
  if (pErr) return NextResponse.json({ ok: false, filesRemoved, error: pErr.message }, { status: 500 })
  return NextResponse.json({ ok: true, filesRemoved, purged })
}
