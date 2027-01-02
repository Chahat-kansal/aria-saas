export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

import { NextResponse } from 'next/server'
import { z } from 'zod'
import { withBusinessContext, type BusinessContext } from '@/lib/api/with-error-capture'
import { validateBody, zId } from '@/lib/api/validate'
import { beforeChange, keepUndo } from '@/lib/undo/store'

const Body = z.object({ ids: z.array(zId).min(1).max(2000), action: z.enum(['activate', 'deactivate', 'delete']) })

/** M90 — the products list's bulk buttons in one call, so one Undo takes the whole lot back. The page used to send one request per item. */
async function _POST(req: Request, _context: unknown, { supabase, userId, businessId }: BusinessContext) {
  const parsed = await validateBody(req, Body)
  if ('error' in parsed) return parsed.error
  const ids = [...new Set(parsed.data.ids)], { action } = parsed.data, at = new Date().toISOString()
  // The same columns the one-item buttons write. A product is never really deleted: its sales keep it.
  const change = action === 'delete' ? { is_active: false, show_online: false, deleted_at: at } : { is_active: action === 'activate' }
  const before = await beforeChange('pos_products', businessId, ids, Object.keys(change)), done: string[] = []
  let failed: string | null = null
  for (let i = 0; i < ids.length && !failed; i += 100) {
    const { data, error } = await supabase.from('pos_products').update({ ...change, updated_at: at }).in('id', ids.slice(i, i + 100)).eq('business_id', businessId).select('id')
    if (error) failed = error.message
    done.push(...(data ?? []).map(r => String(r.id)))
  }
  const undo = done.length ? await keepUndo({ businessId, userId, what: 'bulk_edit', before: [before] }) : {}
  if (!done.length) return NextResponse.json({ error: failed ?? 'None of these products could be changed.' }, { status: failed ? 500 : 404 })
  return NextResponse.json({ ok: true, done, ...(done.length < ids.length ? { not_saved: [`${ids.length - done.length} of ${ids.length} products`] } : {}), ...undo })
}
export const POST = withBusinessContext('pos/products/bulk', _POST)
