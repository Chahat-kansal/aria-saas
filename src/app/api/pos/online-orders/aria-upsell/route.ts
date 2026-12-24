export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'
import { noted } from '@/lib/db/saved'
import { isSoldOut } from '@/lib/products/availability'
import { logAICallSafe } from '@/lib/aria/log-ai-call'
import { createClient } from '@/lib/supabase-fresh'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { NextResponse } from 'next/server'
import Anthropic from '@anthropic-ai/sdk'
import { waitUntil } from '@vercel/functions'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId } from '@/lib/api/validate'

// M21 — one online order and its items, for a one-line add-on suggestion. The handler keeps its own messages.
const AriaUpsellBody = z.object({
  order_id: zId.nullish(),
  business_id: zId.nullish(),
  items: z.unknown(),
}).passthrough()

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY })

async function _POST(req: Request) {
  const supabase = createServerSupabaseClient()
  const { data: { user }, error: authError } = await supabase.auth.getUser()
  if (authError || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  const parsed = await validateBody(req, AriaUpsellBody)
  if ('error' in parsed) return parsed.error
  const body = parsed.data
  const { order_id, business_id, items } = body
  if (!order_id || !business_id) return NextResponse.json({ error: 'order_id and business_id required' }, { status: 400 })

  const { data: biz } = await supabase.from('businesses').select('id').eq('id', business_id as string).eq('user_id', user.id).maybeSingle()
  if (!biz) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const { data: products, error: productsErr } = await db.from('pos_products').select('name, price, category, status').eq('business_id', business_id as string).eq('is_active', true).limit(30)
  if (productsErr) return NextResponse.json({ error: productsErr.message }, { status: 500 })
  const itemList = Array.isArray(items) ? (items as Array<{ name: string; qty: number }>).map(i => `${i.qty}x ${i.name}`).join(', ') : 'unknown items'
  const productList = (products ?? []).filter(p => !isSoldOut(p)).map((p: Record<string,unknown>) => `${p.name} ($${p.price})`).join(', ')
  const resp = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 150,
    messages: [{ role: 'user', content: `Customer ordered: ${itemList}. Available products: ${productList}. Suggest ONE complementary add-on in 1 sentence, casual Australian tone, under 80 chars. e.g. "Add a slice of banana bread for $4.50?"` }],
  })
  const upsell = ((resp.content[0] as { type: string; text: string }).text ?? '').trim()
  noted(await db.from('pos_online_orders').update({ aria_upsell: upsell }).eq('id', order_id as string).eq('business_id', business_id as string), 'pos_online_orders update')
  waitUntil(logAICallSafe({ business_id: String(business_id), agent_key: 'online_order_upsell', provider: 'anthropic', role: 'other', model_id: 'claude-haiku-4-5-20251001', input_tokens: resp.usage.input_tokens, output_tokens: resp.usage.output_tokens, success: true, request_summary: 'online_order_upsell', response_summary: upsell }))
  return NextResponse.json({ upsell })
}

export const POST = withErrorCapture('pos/online-orders/aria-upsell', _POST)
