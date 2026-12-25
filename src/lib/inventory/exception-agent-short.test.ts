import { describe, it, expect } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { scanExceptions } from './exception-agent'

// MB2 P1 sibling fix — the short_delivery scan selected pos_purchase_orders.supplier_name, a column
// that does not exist in production (information_schema, 19 Dec 2026). PostgREST answers that with
// an error and data:null, so the scan filed ZERO short deliveries, ever. This fake client behaves
// like PostgREST: selecting a column the table does not have returns an error.
// Mutation: put `supplier_name` back in the select → this test goes red (0 filed).

const COLUMNS: Record<string, string[]> = {
  pos_purchase_orders: ['id', 'business_id', 'supplier_id', 'status', 'received_at'],
  pos_purchase_order_items: ['id', 'order_id', 'product_id', 'product_name', 'quantity_ordered', 'quantity_received', 'unit_cost', 'receive_status'],
  pos_suppliers: ['id', 'business_id', 'name'],
  inventory_review_queue: ['evidence', 'business_id', 'flag_type', 'created_at', 'status', 'product_id'],
  pos_waste_log: ['product_id', 'product_name', 'cost_cents', 'recorded_at', 'business_id'],
  pos_product_movements: [],
}

const DATA: Record<string, Array<Record<string, unknown>>> = {
  pos_purchase_orders: [{ id: 'po1', business_id: 'b', supplier_id: 's1', status: 'received', received_at: new Date().toISOString() }],
  pos_purchase_order_items: [{ id: 'l1', order_id: 'po1', product_id: 'p1', product_name: 'Oat milk', quantity_ordered: 12, quantity_received: 10, unit_cost: 19.2, receive_status: 'partial' }],
  pos_suppliers: [{ id: 's1', business_id: 'b', name: 'Bidfood' }],
  inventory_review_queue: [],
  pos_waste_log: [],
}

function fakeSb(inserted: Array<Record<string, unknown>>): SupabaseClient {
  function from(table: string) {
    let cols: string[] = []
    const q = {
      select(s: string) { cols = s.split(',').map(c => c.trim()); return q },
      eq() { return q }, gte() { return q }, in() { return q }, not() { return q }, gt() { return q }, lt() { return q }, lte() { return q }, order() { return q }, range() { return q },
      limit() { return q },
      insert(row: Record<string, unknown>) { inserted.push(row); return Promise.resolve({ error: null }) },
      then(res: (v: unknown) => unknown) {
        const known = COLUMNS[table]
        const bad = known && known.length ? cols.find(c => !known.includes(c)) : undefined
        if (bad) return Promise.resolve({ data: null, error: { message: `column ${table}.${bad} does not exist` } }).then(res)
        return Promise.resolve({ data: DATA[table] ?? [], error: null }).then(res)
      },
    }
    return q
  }
  return { from } as unknown as SupabaseClient
}

describe('exception-agent short_delivery — MB2 P1 sibling fix', () => {
  it('files a short delivery with the supplier name resolved from pos_suppliers', async () => {
    const inserted: Array<Record<string, unknown>> = []
    const r = await scanExceptions(fakeSb(inserted), 'b', null)
    expect(r.short_delivery_filed).toBe(1)
    const ev = inserted[0].evidence as Record<string, unknown>
    expect(inserted[0].flag_type).toBe('short_delivery')
    expect(inserted[0].status).toBe('open')
    expect(ev.supplier_name).toBe('Bidfood')
    expect(ev.short_units).toBe(2)
    expect(ev.short_dollars).toBe(38.4)
  })
})
