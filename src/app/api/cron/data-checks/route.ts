export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { checkShop } from '@/lib/ops/invariants'
import { trackCron } from '../_lib/track-cron'

const BUDGET_MS = 60_000

/**
 * M146 — once a night (3 am in Melbourne, after the day is closed): does what must always be true still hold?
 * One shop at a time, longest unchecked first, and it stops when its minute is up; the rest come first tomorrow.
 * Reads shop records only. The one thing it writes is its own result.
 */
export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied
  const started = Date.now()
  const out = await trackCron('data-checks', async mark => {
    const [shops, seen] = await Promise.all([
      allRows<{ id: string }>(supabaseAdmin.from('businesses').select('id').eq('is_active', true).order('id')),
      allRows<{ business_id: string; updated_at: string | null }>(supabaseAdmin.from('agent_settings').select('business_id, updated_at').eq('agent_type', 'data_checks').order('business_id')),
    ])
    if (shops.error || seen.error) throw new Error('shops not read: ' + (shops.error ?? seen.error)!.message)
    const last = new Map((seen.data ?? []).map(r => [r.business_id, r.updated_at ?? '']))
    const queue = (shops.data ?? []).sort((a, b) => (last.get(a.id) ?? '').localeCompare(last.get(b.id) ?? ''))
    let done = 0, broken = 0, unread = 0
    for (const b of queue) {
      if (Date.now() - started > BUDGET_MS) break
      try { for (const r of await checkShop(b.id)) { broken += r.broken; if (r.state === 'unknown') unread++ } } catch (e) { unread++; console.error('[data-checks] a shop was not checked:', (e as Error).message) }
      done++
    }
    const totals = { shops: done, left: queue.length - done, broken, unread }
    mark({ rowsAffected: done, metadata: totals })
    return totals
  })
  return NextResponse.json(out)
}
