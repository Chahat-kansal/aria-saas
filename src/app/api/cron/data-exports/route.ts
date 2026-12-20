export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 300

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { EXPORT_BUCKET, runExport } from '@/lib/aria/export/data-export'

/**
 * PARITY-14+15 P2 (P6) — the export sweeper (h17 dispatcher).
 *   1 · an export still queued, or stuck "building" for 15+ minutes (its function was cut off), is run again;
 *   2 · a ready export past its 7-day expiry: its zip is removed from the private bucket and the row is
 *       marked 'expired' (the row stays as the record that an export happened — nothing else is deleted).
 */
export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const stale = new Date(Date.now() - 15 * 60_000).toISOString()
  const { data: todo, error } = await supabaseAdmin.from('aria_data_exports').select('id, status, requested_at')
    .or(`status.eq.queued,and(status.eq.building,requested_at.lt.${stale})`).order('requested_at', { ascending: true }).limit(3)
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  const ran: Record<string, string> = {}
  for (const r of (todo ?? []) as Array<{ id: string }>) ran[r.id] = await runExport(r.id)

  const { data: old, error: oErr } = await supabaseAdmin.from('aria_data_exports').select('id, storage_path')
    .eq('status', 'ready').lt('expires_at', new Date().toISOString()).limit(200)
  if (oErr) return NextResponse.json({ ok: false, ran, error: oErr.message }, { status: 500 })
  let expired = 0
  for (const r of (old ?? []) as Array<{ id: string; storage_path: string | null }>) {
    if (r.storage_path) {
      const { error: rmErr } = await supabaseAdmin.storage.from(EXPORT_BUCKET).remove([r.storage_path])
      if (rmErr) { console.error('[cron/data-exports] remove failed:', rmErr.message); continue }
    }
    const { error: uErr } = await supabaseAdmin.from('aria_data_exports').update({ status: 'expired' }).eq('id', r.id).eq('status', 'ready')
    if (uErr) { console.error('[cron/data-exports] expire failed:', uErr.message); continue }
    expired++
  }
  return NextResponse.json({ ok: true, ran, expired })
}
