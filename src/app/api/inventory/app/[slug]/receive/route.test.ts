// EXTERNAL-1 — a line that is not on this order changes nothing: not another order's line, not stock.
import { beforeEach, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ stock: [] as string[], updates: [] as unknown[][], lineErr: null as unknown }))
vi.mock('@/lib/aria/resolve-business', () => ({ resolveBusinessId: async () => 'biz' }))
vi.mock('@/lib/inventory/staff-session', () => ({ getActingStaff: async () => ({ staff_id: 's', staff_name: 'Sam' }) }))
vi.mock('@/lib/inventory/outlet-stock', () => ({ resolveOutletId: async () => 'o', adjustOutletStock: async (_: unknown, a: { productId: string }) => { h.stock.push(a.productId); return 9 } }))
vi.mock('@/lib/inventory/resolve-cost', () => ({ captureReceiptCost: async () => {} }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => {
  const eqs: Record<string, unknown> = {}; let upd = false
  const q: Record<string, unknown> = {
    select: () => q, eq: (k: string, v: unknown) => { eqs[k] = v; return q }, insert: () => q, in: () => q, order: () => q, limit: () => q, range: () => q, // M116: the order page's lines are looked at too
    update: () => { upd = true; return q },
    maybeSingle: async () => ({ error: null, data: t === 'pos_purchase_orders' ? { id: 'po', order_number: 'PO-1' }
      : t === 'pos_purchase_order_items' ? (eqs.id === 'mine' && eqs.order_id === '00000000-0000-4000-8000-000000000001' && eqs.product_id === 'coffee-beans' ? { unit_cost: 2, quantity_ordered: 5 } : null) : { id: 'b' } }),
    then: (ok: (v: unknown) => unknown) => { if (upd) h.updates.push([t, { ...eqs }]); return Promise.resolve({ error: upd ? h.lineErr : null }).then(ok) },
  }
  return q
} } }))
import { POST } from './route'
const PO = '00000000-0000-4000-8000-000000000001'
const send = async (lines: unknown[]) => { const r = await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ po_id: PO, lines }) }) as never, { params: Promise.resolve({ slug: 's' }) } as never); return r.json() }
beforeEach(() => { h.stock = []; h.updates = []; h.lineErr = null })
vi.mock('@/lib/api/validate', async o => ({ ...(await o() as object) }))

it('receives its own line, ignores one from another order and says so', async () => {
  const d = await send([{ line_id: 'mine', product_id: 'coffee-beans', received_qty: 5 }, { line_id: 'theirs', product_id: 'coffee-beans', received_qty: 99 }])
  expect(h.stock).toEqual(['coffee-beans']); expect(d.lines).toHaveLength(1); expect(d.not_saved).toEqual(['theirs'])
})
it('a refused save is reported', async () => {
  h.lineErr = { message: 'refused' }
  expect((await send([{ line_id: 'mine', product_id: 'coffee-beans', received_qty: 5 }])).not_saved).toEqual(['mine'])
})
