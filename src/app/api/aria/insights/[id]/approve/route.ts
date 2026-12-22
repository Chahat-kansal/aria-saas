export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { answerInsight } from '@/lib/aria/answer-insight'

async function _POST(_req: Request, context: { params: Promise<{ id: string }> | { id: string } }, { businessId: bid }: BusinessContext) {
  const { id } = 'then' in context.params ? await context.params : context.params
  const r = await answerInsight(bid, id, 'approved')
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status })
  return NextResponse.json({ ok: true })
}

export const POST = withBusinessContext('aria/insights/approve', _POST)
