export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { FILES_BUCKET } from '@/lib/aria/files/library'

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
 * P3: then the files attached in expired private chats (aria_tenant_files.purge_after).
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
  // PARITY-FEAT-1 P3 — the files attached in those private chats go with them. The bytes are
  // removed from the private bucket; the row is kept as a 'deleted' record (ids only — no content),
  // so the library never offers a file whose chat is gone.
  const files = await purgePrivateChatFiles()
  console.log('[purge-incognito] purged', purged, 'files', files)
  if (!files.ok) return NextResponse.json({ ok: false, purged, files }, { status: 500 })
  return NextResponse.json({ ok: true, purged, files_removed: files.removed })
}

async function purgePrivateChatFiles(): Promise<{ ok: boolean; removed: number; error?: string }> {
  const { data, error } = await supabaseAdmin
    .from('aria_tenant_files')
    .select('id, storage_path')
    .lt('purge_after', new Date().toISOString())
    .is('deleted_at', null)
    .limit(500)
  if (error) return { ok: false, removed: 0, error: error.message }
  const rows = (data ?? []) as Array<{ id: string; storage_path: string }>
  if (rows.length === 0) return { ok: true, removed: 0 }
  const { error: rmErr } = await supabaseAdmin.storage.from(FILES_BUCKET).remove(rows.map(r => r.storage_path))
  if (rmErr) return { ok: false, removed: 0, error: rmErr.message }
  const { error: upErr } = await supabaseAdmin
    .from('aria_tenant_files')
    .update({ status: 'deleted', deleted_at: new Date().toISOString() })
    .in('id', rows.map(r => r.id))
  if (upErr) return { ok: false, removed: rows.length, error: upErr.message }
  return { ok: true, removed: rows.length }
}
