export const dynamic = 'force-dynamic'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { validateQuery } from '@/lib/api/validate'

// M21 B6 — the query keys this route reads (all optional strings, unknown keys kept).
const RouteQuery = z.object({ business_id: z.string().optional() }).passthrough()

export async function GET(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ alerts: [] })

  const qp = validateQuery(req, RouteQuery)
  if ('error' in qp) return qp.error
  const searchParams = qp.params
  const bid = searchParams.get('business_id')
  if (!bid) return NextResponse.json({ alerts: [] })

  // Ownership check
  const { data: biz } = await supabase.from('businesses').select('id').eq('id', bid).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ alerts: [] })

  const { data } = await supabase
    .from('pos_expiry_alerts')
    .select('*')
    .eq('business_id', bid)
    .order('created_at', { ascending: false })
    .limit(50)

  return NextResponse.json({ alerts: data ?? [] })
}
