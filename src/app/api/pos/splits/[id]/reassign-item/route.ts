export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { createServerSupabaseClient } from '@/lib/supabase-server'
import { withErrorCapture } from '@/lib/api/with-error-capture'
import { z } from 'zod'
import { validateBody, zId, zNumeric } from '@/lib/api/validate'

// M21 — move one sale item to another split. No in-repo caller, so every type is widened.
const ReassignItemBody = z.object({
  sale_item_id: zId.nullish(),
  to_split_id: zId.nullish(),
  quantity_assigned: zNumeric.nullish(),
  amount_assigned: zNumeric.nullish(),
}).passthrough()

type Ctx = { params: Promise<{ id: string }> | { id: string } }

async function _POST(req: Request, ctx: Ctx) {
  const { id } = 'then' in ctx.params ? await ctx.params : ctx.params
  const supabase = createServerSupabaseClient()
  const { data: { user }, error } = await supabase.auth.getUser()
  if (error || !user) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })

  // Ownership: confirm split belongs to user's business
  const { data: split, error: splitErr } = await supabase.from('pos_sale_splits').select('id, business_id, sale_id').eq('id', id).maybeSingle()
  if (splitErr) return NextResponse.json({ error: splitErr.message }, { status: 500 })
  if (!split) return NextResponse.json({ error: 'Split not found' }, { status: 404 })
  const { data: bizCheck } = await supabase.from('businesses').select('id').eq('id', split.business_id).eq('user_id', user.id).maybeSingle()
  if (!bizCheck) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  const parsed = await validateBody(req, ReassignItemBody)
  if ('error' in parsed) return parsed.error
  const { sale_item_id, to_split_id, quantity_assigned, amount_assigned } = parsed.data
  if (!sale_item_id || !to_split_id) return NextResponse.json({ error: 'sale_item_id and to_split_id required' }, { status: 400 })

  // LIVE-REPAIR-5 A5 — to_split_id was never checked, so an item could be written onto ANY
  // business's split; both writes discarded their errors; and the upsert omitted business_id
  // (NOT NULL on pos_split_items), so it always failed AFTER the delete had removed the item.
  // The target split must now be on the same sale (hence the same business), the target row is
  // written first, and the source row is removed only once that write succeeded.
  const { data: target, error: targetErr } = await supabase.from('pos_sale_splits').select('id').eq('id', to_split_id).eq('business_id', split.business_id).eq('sale_id', split.sale_id).maybeSingle()
  if (targetErr) return NextResponse.json({ error: targetErr.message }, { status: 500 })
  if (!target) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })

  // Add to target split
  const { error: upsertErr } = await supabase.from('pos_split_items').upsert(
    { split_id: to_split_id, sale_item_id, business_id: split.business_id, quantity_assigned: quantity_assigned ?? 1, amount_assigned: amount_assigned ?? 0 },
    { onConflict: 'split_id,sale_item_id' },
  )
  if (upsertErr) return NextResponse.json({ error: upsertErr.message }, { status: 500 })

  // Remove item from current split
  if (String(to_split_id) !== String(id)) {
    const { error: delErr } = await supabase.from('pos_split_items').delete().eq('split_id', id).eq('sale_item_id', sale_item_id)
    if (delErr) return NextResponse.json({ error: delErr.message }, { status: 500 })
  }

  return NextResponse.json({ ok: true })
}

export const POST = withErrorCapture('pos/splits/[id]/reassign-item', _POST)