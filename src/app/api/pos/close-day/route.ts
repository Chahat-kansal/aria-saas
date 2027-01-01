export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { keptOn } from '@/lib/money/kept'
import { readDay } from '@/lib/pos/close-day-server'

const Query = z.object({ id: z.string().uuid().optional(), list: z.string().optional() })

/** M34 — nothing asked: what is still to do today. `list`: the last closings. `id`: one closing, with the register's own figures. */
async function _GET(req: Request, _c: unknown, { supabase, businessId }: BusinessContext) {
  const q = validateQuery(req, Query)
  if ('error' in q) return q.error
  const id = q.params.get('id')
  if (!id && !q.params.get('list')) return NextResponse.json(await readDay(supabase, businessId))
  const closings = supabase.from('pos_audit_log').select('id, created_at, metadata').eq('business_id', businessId).eq('action', 'day_closed')
  if (!id) {
    const { data, error } = await closings.order('created_at', { ascending: false }).limit(7)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json({ closings: (data ?? []).map(r => { const m = (r.metadata as { report?: { by?: string | null; lines?: Array<{ look: boolean }> } } | null)?.report; return { id: r.id, at: r.created_at, by: m?.by ?? null, to_look_at: (m?.lines ?? []).filter(l => l.look).length } }) })
  }
  const { data, error } = await closings.eq('id', id).maybeSingle()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const report = (data?.metadata as { report?: { session_id?: string } } | null)?.report
  if (!report) return NextResponse.json({ error: 'That closing was not found. If it was done with no signal, it arrives when the till is back online.' }, { status: 404 })
  const [session, late] = await Promise.all([
    report.session_id ? supabase.from('pos_cash_sessions').select('status, opening_float, actual_cash_cents, expected_cash_cents, variance_cents').eq('id', report.session_id).eq('business_id', businessId).maybeSingle() : { data: null, error: null },
    supabase.from('pos_audit_log').select('action, metadata').eq('business_id', businessId).like('action', 'closing_%').contains('metadata', { session_id: report.session_id ?? '' }),
  ])
  if (session.error ?? late.error) return NextResponse.json({ error: (session.error ?? late.error)!.message }, { status: 500 })
  const not_done = (late.data ?? []).map(r => r.metadata as { label?: string; not_done?: string }).filter(m => m.not_done).map(m => `${m.label ?? 'One thing'}: ${m.not_done}`)
  // MS-BOOK — deposits kept that trading day, as its own line: they are not sales and not in the register's count.
  const kept = await keptOn(businessId, String(data!.created_at)).catch((e: Error) => { console.error('[close-day] kept deposits not read:', e.message); return null })
  return NextResponse.json({ report, register: session.data ?? null, not_done, kept_deposits: kept })
}
export const GET = withBusinessContext('pos/close-day', _GET)
