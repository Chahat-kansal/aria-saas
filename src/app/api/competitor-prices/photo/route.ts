export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * M104b / M104d — POST a picture: what is printed in it, as lines to check. Nothing is saved and the picture is not kept.
 * PUT one line the owner has checked: it goes into the same store the price search uses (competitor_price_cache), under the owner's own product.
 */
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { parseForm, validateBody, zFormFile } from '@/lib/api/validate'
import { requireSection } from '@/lib/billing/enforce'
import { checkSpendAllowed, trackSpend } from '@/lib/aria/cost-guard'
import { OWNER_PHOTO, priceLines, readPrices } from '@/lib/aria/input/price-photo'
import type { ProductRow } from '@/lib/aria/input/photo-proposal'

const IMAGES = ['image/jpeg', 'image/png', 'image/webp'], MAX = 5 * 1024 * 1024

async function _POST(req: Request, _c: unknown, { businessId }: BusinessContext) {
  const gate = await requireSection(businessId, 'Reputation'); if (gate) return gate // the same plan rule as the price search
  const f = await parseForm(req, z.object({ file: zFormFile }).passthrough())
  if ('error' in f) return f.error
  const file = f.form?.get('file') as File | null
  if (!file || typeof file === 'string') return NextResponse.json({ error: 'Choose a picture first.' }, { status: 400 })
  if (!IMAGES.includes(file.type)) return NextResponse.json({ error: 'Only JPEG, PNG or WebP pictures can be read.' }, { status: 400 })
  if (file.size > MAX) return NextResponse.json({ error: 'That picture is too big. 5 MB is the most.' }, { status: 400 })
  const { data, error } = await allRows(supabaseAdmin.from('pos_products').select('id, name, sku, barcode, supplier_sku, supplier_barcode, price').eq('business_id', businessId).is('deleted_at', null).eq('is_active', true).order('id'))
  if (error) return NextResponse.json({ error: 'Your products could not be read, so the picture was not looked at. Try again.' }, { status: 500 })
  const spend = await checkSpendAllowed(businessId, 'chat', 1)
  if (!spend.allowed) return NextResponse.json({ error: spend.reason ?? 'Today’s limit for Aria’s AI is reached.' }, { status: 429 })
  const r = await readPrices(Buffer.from(await file.arrayBuffer()).toString('base64'), file.type, businessId)
  await trackSpend(businessId, r.cost_cents, 'chat')
  if (!r.ok) return NextResponse.json({ error: r.note }, { status: 502 })
  const products = (data ?? []) as Array<ProductRow & { price: number | null }>
  return NextResponse.json({ shop: r.shop, note: r.note, lines: priceLines(r.items, products), products: products.map(p => ({ id: p.id, name: p.name })).sort((a, b) => a.name.localeCompare(b.name)) })
}

const Confirm = z.object({ product_id: z.string().uuid(), shop: z.string().trim().min(1).max(80), cents: z.number().int().positive().max(10_000_00), url: z.string().url().startsWith('https://').max(500).nullish() })
async function _PUT(req: Request, _c: unknown, { businessId }: BusinessContext) {
  const b = await validateBody(req, Confirm)
  if ('error' in b) return b.error
  const { data: p, error } = await supabaseAdmin.from('pos_products').select('id, name').eq('id', b.data.product_id).eq('business_id', businessId).is('deleted_at', null).maybeSingle()
  if (error) return NextResponse.json({ error: 'That price was not saved. Try again.' }, { status: 500 })
  if (!p) return NextResponse.json({ error: 'That product could not be found.' }, { status: 404 })
  const now = new Date()
  const { error: bad } = await supabaseAdmin.from('competitor_price_cache').insert({
    business_id: businessId, product_name: p.name, competitor_name: b.data.shop, competitor_price_cents: b.data.cents, confidence: 'high', source: OWNER_PHOTO, found_url: b.data.url ?? null,
    searched_at: now.toISOString(), expires_at: new Date(now.getTime() + 7 * 86400_000).toISOString(),
  })
  if (bad) { console.error('[competitor-prices/photo] not saved:', bad.message); return NextResponse.json({ error: 'That price was not saved. Try again.' }, { status: 500 }) }
  return NextResponse.json({ saved: { product: p.name, shop: b.data.shop, cents: b.data.cents } })
}
export const POST = withBusinessContext('competitor-prices/photo', _POST)
export const PUT = withBusinessContext('competitor-prices/photo:confirm', _PUT)
