export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, zId } from '@/lib/api/validate'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { checkArrivals, loadDeliveries, loadExtras, saveExtra, sendAgain } from '@/lib/reports/deliveries-store'
import { emailAgain } from '@/lib/reports/send-scheduled-reports'

/** M267 — what was sent, where, when and what became of it. The owner's own business only. `phones` = how many would get a phone alert. */
async function _GET(_req: Request, _context: unknown, { businessId, userId }: BusinessContext) {
  const [items, extras, phones, daily] = await Promise.all([
    loadDeliveries(businessId), loadExtras(businessId),
    supabaseAdmin.from('push_subscriptions').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('user_id', userId).eq('disabled', false),
    supabaseAdmin.from('aria_scheduled_reports').select('id, name, report_type').eq('business_id', businessId).eq('is_active', true).eq('report_type', 'daily_summary').order('created_at'),
  ])
  return NextResponse.json({ items, extras, phones: phones.error ? null : phones.count ?? 0, daily: (daily.data ?? []).map(d => ({ id: d.id, label: d.name })) })
}

const Post = z.discriminatedUnion('action', [z.object({ action: z.literal('again'), id: z.string().uuid() }), z.object({ action: z.literal('check') })])
async function _POST(req: Request, _context: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, Post)
  if ('error' in parsed) return parsed.error
  if (parsed.data.action === 'check') return NextResponse.json({ items: await checkArrivals(businessId) })
  const { data: biz, error } = await supabaseAdmin.from('businesses').select('name, trading_name').eq('id', businessId).maybeSingle()
  if (error || !biz) return NextResponse.json({ error: 'Your business could not be read. Nothing was sent.' }, { status: 500 })
  const first = (await loadDeliveries(businessId)).find(d => d.id === (parsed.data as { id: string }).id)
  const r = await sendAgain(businessId, parsed.data.id, String(biz.trading_name ?? biz.name ?? 'Your shop'), (d, once) => emailAgain(businessId, d, new Date(first?.at ?? d.at), once))
  return 'ok' in r ? NextResponse.json({ ok: true }) : NextResponse.json({ error: r.error }, { status: r.status })
}

const Put = z.object({ report_id: zId, push: z.boolean(), sms: z.array(z.object({ name: z.string().max(80), phone: z.string().min(6).max(24) })).max(5) })
async function _PUT(req: Request, _context: unknown, { businessId }: BusinessContext) {
  const parsed = await validateBody(req, Put)
  if ('error' in parsed) return parsed.error
  const id = String(parsed.data.report_id), [a, b] = await Promise.all((['scheduled_pdf_reports', 'aria_scheduled_reports'] as const).map(t => supabaseAdmin.from(t).select('id').eq('id', id).eq('business_id', businessId).maybeSingle()))
  if (!a.data && !b.data) return NextResponse.json({ error: 'That report was not found.' }, { status: 404 })
  const r = await saveExtra(businessId, id, { push: parsed.data.push, sms: parsed.data.sms })
  return 'error' in r ? NextResponse.json({ error: r.error }, { status: 400 }) : NextResponse.json({ ok: true, extra: r.extra })
}
export const GET = withBusinessContext('scheduled-reports/sent', _GET)
export const POST = withBusinessContext('scheduled-reports/sent', _POST)
export const PUT = withBusinessContext('scheduled-reports/sent', _PUT)
