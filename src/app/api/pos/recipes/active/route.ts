export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
import { NextResponse } from 'next/server'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { fractionsOn } from '@/lib/inventory/recipe-stock'

/** M123 — do this shop's sales take ingredients off stock? Asked by the void and refund steps, which then say they are not put back. */
async function _GET(_req: Request, _c: unknown, { businessId }: BusinessContext) {
  if (!fractionsOn()) return NextResponse.json({ active: false })
  const { data, error } = await supabaseAdmin.from('recipes').select('id, recipe_ingredients!inner(product_id)').eq('business_id', businessId).eq('is_active', true).is('deleted_at', null).not('recipe_ingredients.product_id', 'is', null).limit(1)
  if (error) return NextResponse.json({ error: 'This could not be read.' }, { status: 500 })
  return NextResponse.json({ active: (data ?? []).length > 0 })
}
export const GET = withBusinessContext('pos/recipes/active', _GET)
