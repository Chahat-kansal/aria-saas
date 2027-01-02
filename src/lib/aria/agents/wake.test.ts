import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, late: [] as Array<{ key: string; name: string }> }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/staff/late-alert', () => ({ lateNow: async () => h.late }))
const { lookForEvents, turnsFor } = await import('./wake')

const NOW = new Date('2027-01-11T01:00:00.000Z'), ago = (min: number) => new Date(NOW.getTime() - min * 60_000).toISOString()
const job = (id: string, schedule: string, x: object = {}) => ({ id, business_id: 'a', schedule, enabled: true, last_run_at: null, title: id, task_prompt: '/order', spec: { event_state: { since: ago(5), low: [], late: [] } }, ...x })
const product = (id: string, q: number) => ({ id, business_id: 'a', is_active: true, deleted_at: null, stock_quantity: q, reorder_point: 5, low_stock_threshold: null, track_stock: true, track_inventory: true })
const seed = (jobs: object[]) => { h.late = []; h.db = schemaDb({ aria_user_tasks: jobs as never, google_reviews: [{ id: 'r', business_id: 'a', created_at: ago(1), has_reply: false }], pos_products: [product('milk', 2)], pos_sales: [], pos_stock_adjustments: [], pos_receipt_scans: [], supplier_invoices: [] }); return jobs as never as Array<ReturnType<typeof job>> }
beforeEach(() => { seed([]) })

describe('V13 waking on the event', () => {
  it('a review that just came in starts its agent, once, even when two looks land together', async () => {
    const jobs = seed([job('j', 'on_new_review')])
    const both = await Promise.all([lookForEvents(jobs, NOW, true), lookForEvents(jobs, NOW, false)])
    expect(both.flatMap(b => b.start.map(s => s.id))).toEqual(['j'])
    expect(h.db.tables.aria_user_tasks[0].spec).toMatchObject({ started_by: 'a new review came in' })
  })
  it('stock is not counted when nothing was sold or moved; after a sale it is', async () => {
    const jobs = seed([job('j', 'on_low_stock')])
    expect(await lookForEvents(jobs, NOW, true)).toEqual({ start: [], looked: 0 }); expect(h.db.calls.some(c => JSON.stringify(c).includes('pos_products'))).toBe(false)
    h.db.tables.pos_sales = [{ id: 's', business_id: 'a', created_at: ago(2) }]; expect((await lookForEvents(jobs, NOW, true)).start).toHaveLength(1)
  })
  it('somebody who has not clocked in starts it once; the first look only takes note', async () => {
    let jobs = seed([job('j', 'on_missed_clock_in', { spec: {} })]); h.late = [{ key: 'sam|8', name: 'Sam' }]
    expect((await lookForEvents(jobs, NOW, true)).start).toHaveLength(0)
    jobs = h.db.tables.aria_user_tasks as never; h.late.push({ key: 'kim|9', name: 'Kim' })
    expect((await lookForEvents(jobs, new Date(NOW.getTime() + 300_000), true)).start[0].spec).toMatchObject({ started_by: 'Kim has not clocked in' })
  })
  it('one look a shop each time, longest unchecked first; a rest after a run; six an hour; the hourly look sees all', () => {
    const a = job('a', 'on_new_review'), b = job('b', 'on_supplier_bill', { spec: { event_state: { since: ago(30) } } })
    expect(turnsFor([a, b], NOW, true).map(j => j.id)).toEqual(['b']); expect(turnsFor([a, b], NOW, false)).toHaveLength(2)
    expect(turnsFor([job('a', 'on_new_review', { last_run_at: ago(4) })], NOW, true)).toEqual([])
    const ran = Array.from({ length: 6 }, (_, i) => job('x' + i, 'on_new_review', { last_run_at: ago(40) }))
    expect(turnsFor([...ran, a], NOW, true)).toEqual([]); expect(turnsFor([...ran.slice(1), a], NOW, true)).toHaveLength(1)
    expect(turnsFor([...ran, { ...a, business_id: 'b' }], NOW, true).map(j => j.business_id)).toEqual(['b'])
  })
  it('what could not be kept is not started', async () => { const jobs = seed([job('j', 'on_new_review')]); h.db.fail['aria_user_tasks:update'] = 'down'; expect((await lookForEvents(jobs, NOW, true)).start).toEqual([]) })
})
