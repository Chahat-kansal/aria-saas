import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, notified: [] as unknown[], events: [] as Array<{ event_type: string }> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/orders/resolve-unit-cost', () => ({ resolveUnitCost: async () => 2 }))
vi.mock('@/lib/moat/recordEvent', () => ({ recordEvent: async (e: { event_type: string }) => { h.events.push(e) } }))
vi.mock('@/lib/phone/notify', () => ({ notifyOwner: async (n: unknown) => { h.notified.push(n) } }))
vi.mock('./base-agent', () => ({
  BaseAgent: class {
    constructor(protected supabase: SchemaDb) {}
    async claudeReason() { return 'Milk is low.' }
    async getSettings() { return { enabled: true, config: {} } }
    async saveDecisions(d: unknown[]) { return d }
    async logRun() {}
  },
}))
import { ReorderAgent } from './reorder-agent'
import { approveLinkedDraft, supplierIdForDb, UNASSIGNED_SUPPLIER } from './reorder-draft'

const seed = () => {
  const at = new Date(Date.now() - 86400000).toISOString()
  return schemaDb({
    pos_products: [{ id: 'milk', business_id: 'A', name: 'Milk', stock_quantity: 1, is_active: true, track_stock: true, supplier_id: 'sup', case_quantity: 6, cost_price: 2 }],
    pos_suppliers: [{ id: 'sup', business_id: 'A', name: 'Dairy Co', email: 'orders@dairy.test' }],
    pos_sales: [{ id: 's1', business_id: 'A', status: 'completed', created_at: at }],
    pos_sale_items: [{ sale_id: 's1', product_id: 'milk', product_name: 'Milk', quantity: 60, created_at: at }],
  })
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const run = () => new (ReorderAgent as any)(h.db).run('A')

beforeEach(() => { h.db = seed(); h.notified = []; h.events = [] })

describe('B2 — "Every Monday draft the order" really saves the draft', () => {
  it('writes a draft the live table accepts, names the supplier, and links the decision to it', async () => {
    const r = await run()
    expect(r.errors).toEqual([])
    const [draft] = h.db.tables.purchase_order_drafts
    expect(draft).toMatchObject({ draft_type: 'ai_generated', status: 'pending_approval', supplier_id: 'sup', supplier_name: 'Dairy Co', supplier_email: 'orders@dairy.test' })
    expect(r.decisions[0].decision_data.draft_id).toBe(draft.id)
  })

  it('a refused draft is an error, not "nothing to order", and makes no decision', async () => {
    h.db.fail['purchase_order_drafts:insert'] = 'refused'
    const r = await run()
    expect(r.decisions).toEqual([])
    expect(r.errors[0].message).toMatch(/Dairy Co was not saved: refused/)
  })

  it('approving one decision approves its own draft and leaves the others waiting', async () => {
    h.db = schemaDb({ purchase_order_drafts: [
      { id: 'd1', business_id: 'A', draft_type: 'ai_generated', status: 'pending_approval' },
      { id: 'd2', business_id: 'A', draft_type: 'ai_generated', status: 'pending_approval' },
      { id: 'd1b', business_id: 'B', draft_type: 'ai_generated', status: 'pending_approval' },
    ] })
    expect(await approveLinkedDraft(h.db, 'A', 'd1')).toBeNull()
    await approveLinkedDraft(h.db, 'A', 'd1b') // another business's id
    expect(h.db.tables.purchase_order_drafts.map(d => d.status)).toEqual(['approved', 'pending_approval', 'pending_approval'])
  })

  it('the "unassigned" label never reaches a uuid column', () => {
    expect(supplierIdForDb(UNASSIGNED_SUPPLIER)).toBeNull()
    expect(supplierIdForDb('sup')).toBe('sup')
  })
})
