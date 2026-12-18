export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { parseBody, zId } from '@/lib/api/validate'

// M21 — a business id and the customer ids on screen. A bad body keeps its old quiet `{}`.
const PerformanceBody = z.object({
  business_id: zId.nullish(),
  customer_ids: z.array(z.unknown()).nullish(),
}).passthrough()

async function _POST(req: Request) {
  try {
    const supabase = createServerSupabaseClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({}, { status: 401 })

    const bodyParsed = await parseBody(req, PerformanceBody)
    if (!bodyParsed.ok) return NextResponse.json({})
    const { business_id, customer_ids } = bodyParsed.data
    if (!customer_ids?.length) return NextResponse.json({})

    const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id).eq('user_id', user.id).maybeSingle()
    if (!biz) return NextResponse.json({}, { status: 404 })

    const result: Record<string, number[]> = {}
    const since = new Date(Date.now() - 365 * 24 * 3600 * 1000).toISOString()

    await Promise.all((customer_ids as string[]).slice(0, 50).map(async (id: string) => {
      const { data } = await supabase
        .from('pos_sales')
        .select('total_amount, created_at')
        .eq('business_id', business_id)
        .eq('customer_id', id)
        .gte('created_at', since)
        .order('created_at', { ascending: true })

      const monthly = Array(12).fill(0)
      ;(data || []).forEach(sale => {
        const monthsAgo = Math.floor(
          (Date.now() - new Date(sale.created_at).getTime()) / (30 * 24 * 3600 * 1000)
        )
        if (monthsAgo < 12) monthly[11 - monthsAgo] += (sale.total_amount || 0)
      })
      result[id] = monthly
    }))

    return NextResponse.json(result)
  } catch {
    return NextResponse.json({})
  }
}

export const POST = withErrorCapture('pos/customers/performance', _POST)
