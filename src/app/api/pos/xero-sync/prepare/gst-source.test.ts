import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { saleGstOf, sumSaleGst } from '@/lib/pos/sales-stats'

// SUBSTRATE-1 FIX A (19 Dec 2026) — the Xero sync posted GST from pos_sales.tax_total, which no
// writer fills (0 of 1,808 completed sales non-zero). tax_amount holds the GST (total/11) and is
// what the BAS export reads. Every Xero journal therefore carried NO GST line and booked the whole
// GST-inclusive total as revenue.
//
// MUTATION CHECK: revert the prepare route to `Number(x.tax_total ?? 0)` and the "posts the
// recorded GST" test goes red (total_tax 0, no 820 line); make saleGstOf fall back to 0 instead of
// null and the "unknown GST" tests go red.

type R = { data: unknown; error: { message: string } | null }
let salesRows: Array<Record<string, unknown>> = []
let inserted: unknown = null
function q(table: string) {
  const ops: string[] = []
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      const res = (): R => {
        if (table === 'pos_sales') return { data: salesRows, error: null }
        if (table === 'xero_sync_previews' && ops.includes('insert')) return { data: { id: 'p1', payload: inserted }, error: null }
        return { data: null, error: null }
      }
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(res()).then(a, b)
      return (arg?: unknown) => {
        ops.push(String(k))
        if (k === 'insert') inserted = (arg as { payload?: unknown })?.payload
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(res())
        return p
      }
    },
  })
  return p
}
const fakeClient = { from: (t: string) => q(t) }
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: fakeClient }))
vi.mock('@/lib/api/with-error-capture', () => ({
  withBusinessContext: (_n: string, fn: (r: Request, c: unknown, b: unknown) => unknown) =>
    (r: Request, c: unknown) => fn(r, c, { supabase: fakeClient, userId: 'u1', businessId: 'b1' }),
}))

const prepare = async () => {
  const { POST } = await import('./route')
  return (POST as unknown as (r: Request, c: unknown) => Promise<Response>)(new Request('http://aria.test/api/pos/xero-sync/prepare', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ date: '2026-12-18' }),
  }), {})
}
beforeEach(() => { inserted = null })

describe('saleGstOf / sumSaleGst', () => {
  it('reads tax_amount first, then tax_total', () => {
    expect(saleGstOf({ tax_amount: 1, tax_total: 0 })).toBe(1)
    expect(saleGstOf({ tax_amount: null, tax_total: 2 })).toBe(2)
    expect(saleGstOf({ tax_amount: 0, tax_total: 5 })).toBe(0) // a recorded zero is a value (GST-free)
  })
  it('returns null — never 0 — when neither column holds a number', () => {
    expect(saleGstOf({ tax_amount: null, tax_total: null })).toBeNull()
    expect(saleGstOf({})).toBeNull()
    expect(saleGstOf({ tax_amount: 'x' })).toBeNull()
  })
  it('sums known GST and lists the unknown sales', () => {
    expect(sumSaleGst([{ id: 'a', tax_amount: 1.1 }, { id: 'b', tax_amount: 2.2 }])).toEqual({ total: 3.3, unknown: [] })
    expect(sumSaleGst([{ id: 'a', tax_amount: 1 }, { id: 'b' }]).unknown).toEqual(['b'])
  })
})

describe('POST /api/pos/xero-sync/prepare — GST source', () => {
  it('posts the recorded GST (tax_amount), not the never-written tax_total', async () => {
    salesRows = [
      { id: 's1', total_amount: 11, tax_amount: 1, tax_total: 0, payment_method: 'cash', status: 'completed' },
      { id: 's2', total_amount: 22, tax_amount: 2, tax_total: 0, payment_method: 'card', status: 'completed' },
    ]
    const res = await prepare()
    expect(res.status).toBe(201)
    const p = inserted as { total_tax: number; total_ex_gst: number; journal_lines: Array<{ account_code: string; amount: number }> }
    expect(p.total_tax).toBe(3)
    expect(p.total_ex_gst).toBe(30)
    expect(p.journal_lines.find(l => l.account_code === '820')?.amount).toBe(3)
  })
  it('refuses (422) rather than previewing $0 GST when a sale has no GST recorded', async () => {
    salesRows = [
      { id: 's1', total_amount: 11, tax_amount: 1, tax_total: 0, payment_method: 'cash', status: 'completed' },
      { id: 's2', total_amount: 22, tax_amount: null, tax_total: null, payment_method: 'card', status: 'completed' },
    ]
    const res = await prepare()
    expect(res.status).toBe(422)
    const body = await res.json() as { error: string; unknown_gst_sale_ids: string[] }
    expect(body.unknown_gst_sale_ids).toEqual(['s2'])
    expect(inserted).toBeNull()
  })
})

describe('sibling Xero writers read GST through the shared helper', () => {
  const ROOT = process.cwd()
  for (const f of [
    'src/app/api/pos/xero-sync/route.ts',
    'src/app/api/pos/xero-sync/prepare/route.ts',
    'src/app/api/cron/xero-auto-sync/route.ts',
    'src/app/api/cron/xero-sync/route.ts',
  ]) {
    it(f, () => {
      const src = readFileSync(join(ROOT, f), 'utf8')
      expect(src).toMatch(/sumSaleGst\(sales\)/)
      expect(src).not.toMatch(/Number\(x\.tax_total/)
      expect(src).not.toMatch(/Number\(s\.tax_amount\)\s*\|\|\s*0/)
    })
  }
})
