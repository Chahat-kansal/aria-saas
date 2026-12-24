import { describe, it, expect, vi, beforeEach } from 'vitest'

/** PARITY-10 P3 — @-mentions: parsing, tenant-filtered re-reads, minimum personal data, honest misses. */
const calls: Array<{ table: string; select: string; filters: Array<[string, unknown]> }> = []
const tables: Record<string, Array<Record<string, unknown>>> = {}

vi.mock('@/lib/supabase-admin', () => {
  function query(table: string) {
    const rec = { table, select: '', filters: [] as Array<[string, unknown]> }
    calls.push(rec)
    const preds: Array<(r: Record<string, unknown>) => boolean> = []
    const q: Record<string, unknown> = {
      select: (s: string) => { rec.select = s; return q },
      eq: (c: string, v: unknown) => { rec.filters.push([c, v]); preds.push(r => r[c] === v); return q },
      in: (c: string, vs: unknown[]) => { rec.filters.push([c, vs]); preds.push(r => vs.includes(r[c])); return q },
      is: () => q, ilike: () => q, or: () => q, limit: () => q, order: () => q, range: () => q,
      then: (res: (v: unknown) => unknown) => Promise.resolve({ data: (tables[table] ?? []).filter(r => preds.every(p => p(r))), error: null }).then(res),
    }
    return q
  }
  return { supabaseAdmin: { from: (t: string) => query(t) } }
})

const { parseMentions, mentionContextBlock, searchMentions } = await import('./mentions')
const { activeMention, activeSlash } = await import('@/components/ask-aria-ax/composer-tokens')

const A = 'aaaaaaaa-0000-4000-8000-000000000001'
const B = 'bbbbbbbb-0000-4000-8000-000000000002'
const P1 = '11111111-0000-4000-8000-00000000000a'
const S1 = '22222222-0000-4000-8000-00000000000b'
const C1 = '33333333-0000-4000-8000-00000000000c'
const FOREIGN = '44444444-0000-4000-8000-00000000000d'

beforeEach(() => {
  calls.length = 0
  tables.pos_products = [{ id: P1, business_id: A, name: 'Flat White', price: 5.5, category: 'Coffee' }, { id: FOREIGN, business_id: B, name: 'Rival Latte', price: 9, category: 'Coffee' }]
  tables.pos_outlet_inventory = [{ product_id: P1, business_id: A, items_on_hand: 12 }, { product_id: P1, business_id: A, items_on_hand: 3 }]
  tables.staff_members = [{ id: S1, business_id: A, first_name: 'Maya', last_name: 'Ng', preferred_name: null, position: 'Barista', employment_type: 'casual', status: 'active' }]
  tables.pos_customers = [{ id: C1, business_id: A, name: 'Jo Smith', visit_count: 14, total_spent: 210.5, last_visit: '2026-12-01T03:00:00Z' }]
  tables.pos_suppliers = []
})

describe('PARITY-10 P3 · @-mentions', () => {
  it('parseMentions keeps only known types with uuid ids, dedupes, caps at 8, and never throws', () => {
    expect(parseMentions(undefined)).toEqual([])
    expect(parseMentions('x')).toEqual([])
    expect(parseMentions([{ type: 'product', id: P1 }, { type: 'product', id: P1 }, { type: 'invoice', id: P1 }, { type: 'staff', id: "1' or 1=1" }, null])).toEqual([{ type: 'product', id: P1 }])
    expect(parseMentions(Array.from({ length: 12 }, (_, i) => ({ type: 'product', id: P1.slice(0, -2) + String(i).padStart(2, '0') })))).toHaveLength(8)
  })

  it('re-reads every mentioned record by id AND business id — another business\'s record resolves to "not found"', async () => {
    const block = await mentionContextBlock(A, [{ type: 'product', id: P1 }, { type: 'product', id: FOREIGN }, { type: 'staff', id: S1 }, { type: 'customer', id: C1 }])
    expect(block).toMatch(/product "Flat White" \(id 1111.*price \$5\.50, category Coffee, on hand 15/)
    expect(block).toMatch(/staff member Maya Ng .*Barista, casual, active/)
    expect(block).toMatch(/customer Jo Smith .*14 visits, \$210\.50 spent, last visit 2026-12-01/)
    expect(block).not.toMatch(/Rival Latte/)
    expect(block).toMatch(/1 mentioned record\(s\) could not be found in this business/)
    for (const c of calls) expect(c.filters, c.table).toContainEqual(['business_id', A])
  })

  it('reads the minimum personal data: never pay, bank, tax file number, phone, email or notes', async () => {
    await mentionContextBlock(A, [{ type: 'staff', id: S1 }, { type: 'customer', id: C1 }])
    await searchMentions(A, 'jo')
    const selected = calls.map(c => c.select).join(' ')
    expect(selected).not.toMatch(/pay_rate|bank|tax_file|mobile|phone|email|notes|visa|date_of_birth/)
  })

  it('nothing mentioned → no block at all', async () => {
    expect(await mentionContextBlock(A, [])).toBe('')
    expect(calls).toHaveLength(0)
  })

  it('the composer sees `@word` at the end and `/word` as the whole box — and nothing else', () => {
    expect(activeMention('how is @flat')).toEqual({ start: 7, query: 'flat' })
    expect(activeMention('email me@home')).toBeNull()
    expect(activeMention('@')).toBeNull()
    expect(activeSlash('/ba')).toBe('ba')
    expect(activeSlash('/')).toBe('')
    expect(activeSlash('/bas now')).toBeNull()
    expect(activeSlash('a/b')).toBeNull()
  })
})
