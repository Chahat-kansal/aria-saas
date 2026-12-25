export const dynamic = 'force-dynamic'
export const maxDuration = 60
import { NextResponse } from 'next/server'
import { verifyCronAuth } from '@/lib/auth/cron'
import { createClient } from '@/lib/supabase-fresh'

// Daily cleanup: mark collected orders older than 24h as archived
// The actual SMS notification happens when KDS expo is bumped (pos/kds/[id] PATCH)


function adminClient() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { persistSession: false } }
  )
}

export async function GET(req: Request) {
  const denied = verifyCronAuth(req)
  if (denied) return denied

  const sb = adminClient()
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

  // Archive old cancelled orders. 'collected' was never an order status (the live CHECK calls it 'completed'),
  // so picked-up orders have never been archived. They are left alone on purpose: the customer page finds
  // "your usual" by status 'completed', and archiving would empty it.
  const { data: archivedRows, error } = await sb
    .from('pos_online_orders')
    .update({ status: 'archived', updated_at: new Date().toISOString() })
    .eq('status', 'cancelled')
    .lt('updated_at', cutoff)
    .select('id')

  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, archived: archivedRows?.length ?? 0 })
}
