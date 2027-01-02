import { beforeEach, describe, expect, it, vi } from 'vitest'
type Row = Record<string, unknown>
const h = vi.hoisted(() => ({ lines: [] as unknown, saved: null as Row[] | null, keepFails: false, owner: true, scans: [] as Row[] }))
function db(t: string) {
  let change: Row | null = null; const q: Row = {}
  const answer = () => {
    if (t === 'businesses') return { data: { id: 'b', data_source: 'aria_pos' }, error: null }
    if (t === 'pos_products') return { data: change ? [{ id: 'p1' }] : { id: 'made' }, error: null }
    if (t === 'pos_receipt_scans') { if (!change) return { data: h.scans.length ? h.scans : { line_items: h.lines }, error: null }; if (h.keepFails) return { data: null, error: { message: 'down' } }; h.saved = change.line_items as Row[]; return { data: [{ id: 's' }], error: null } }
    return { data: null, error: null }
  }
  for (const m of ['select', 'eq', 'single', 'maybeSingle', 'order', 'limit']) q[m] = () => q
  q.update = (c: Row) => { change = c; return q }; q.insert = () => q
  q.then = (ok: (x: unknown) => unknown, no: (e: unknown) => unknown) => Promise.resolve(answer()).then(ok, no)
  return q
}
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: { id: 'u' } }, error: null }) }, from: db }) }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: db } }))
vi.mock('@/lib/owner-app/owner-route', () => ({ ownerRouteContext: async () => ({ ok: true, userId: 'u', businessId: 'b' }) }))
vi.mock('@/lib/access/membership', async o => ({ ...(await o<object>()), resolveMembership: async () => ({ is_owner: h.owner, role: h.owner ? 'owner' : 'manager', permissions: {} }) }))
import { POST } from '@/app/api/aria/receipt-scan/confirm/route'
import { GET } from '@/app/api/aria/receipt-scan/kept/route'
import { chosenLines, keptBills, markLines } from './kept-bills'

const SCAN = '33333333-3333-4333-8333-333333333333', line = (description: string, more: Row = {}) => ({ description, quantity: 2, unit: 'each', unit_price_aud: 4, total_price_aud: 8, match_confidence: 'exact', suggested_new_stock: 5, matched_item: { id: 'p-' + description }, ...more })
const send = async (body: Row) => (await POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ business_id: 'b', ...body }) }), { params: {} } as never)).json()
beforeEach(() => { h.lines = [line('Milk'), line('Eggs'), line('Cups')]; h.saved = null; h.keepFails = false; h.owner = true; h.scans = [] })

describe('M122 a confirmed bill keeps its lines', () => {
  it('each line keeps its own stock count when one above it is unticked', () => {
    const out = chosenLines([line('Milk'), line('Eggs'), line('Cups', { match_confidence: 'none', matched_item: null })], { checked: { 0: false, 1: true }, stocks: { 0: 99, 1: 12 }, asNew: { 2: true } }, 'Milk Co')
    expect(out).toMatchObject([{ line: 1, item_id: 'p-Eggs', new_stock: 12 }, { line: 2, create_new: true, supplier_name: 'Milk Co' }])
  })
  it('all of them, with what was done to each; the ones not ticked are kept as left out', async () => {
    const d = await send({ scan_id: SCAN, updates: [{ line: 1, item_id: 'p1', new_stock: 12, quantity_added: 2 }, { line: 2, create_new: true, description: 'Cups', quantity: 2 }] })
    expect(d).toMatchObject({ ok: true, updated: 1, created: 1, lines_kept: 3 })
    expect(h.saved!.map(l => (l.kept as Row).did)).toEqual(['left', 'stock', 'new']); expect(h.saved![1]).toMatchObject({ description: 'Eggs', unit_price_aud: 4, kept: { item_id: 'p1' } })
  })
  it('an older screen that sends no scan still works, and says none were kept', async () => { expect(await send({ updates: [{ item_id: 'p1', new_stock: 3, quantity_added: 1 }] })).toMatchObject({ ok: true, updated: 1, lines_kept: 0 }); expect(h.saved).toBeNull() })
  it('the stock stays saved when the lines cannot be kept, and the answer says so', async () => { h.keepFails = true; expect(await send({ scan_id: SCAN, updates: [{ line: 0, item_id: 'p1', new_stock: 3, quantity_added: 1 }] })).toMatchObject({ updated: 1, lines_kept: 0 }) })
  it('a price is put beside the same item in the same unit, and only a confirmed bill is listed', () => {
    const at = '2026-12-01T00:00:00Z', did = new Map([[0, { did: 'stock' as const, item_id: 'p' }]]), row = (id: string, date: string, l: Row, mark = true) => ({ id, supplier_name: 'Milk Co', invoice_number: null, invoice_date: date, grand_total: 8, created_at: at, line_items: mark ? markLines([l], did, at) : [l] })
    const out = keptBills([row('b', '2026-12-08', line('Milk', { unit_price_aud: 5 })), row('a', '2026-12-01', line('Milk')), row('c', '2026-12-09', line('Milk', { unit: 'box', unit_price_aud: 40 })), row('no', '2026-12-10', line('Milk'), false)])
    expect(out.map(b => b.id)).toEqual(['c', 'b', 'a']); expect(out[1].lines[0].before).toEqual({ price: 4, on: '2026-12-01', supplier: 'Milk Co' }); expect(out[0].lines[0].before).toBeNull()
  })
  it('what suppliers charge is for the owner', async () => { h.owner = false; expect((await GET(new Request('http://x/?business_id=b'), { params: {} } as never)).status).toBe(403) })
})
