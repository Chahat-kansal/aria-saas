/** ERRORS-1 (1 Jan 2027) — five faults read from the live error log. Each check fails on the code as it was. */
import { readFileSync } from 'node:fs'
import { beforeEach, describe, expect, it, vi } from 'vitest'
const h = vi.hoisted(() => ({ rows: [] as Array<Record<string, unknown>> }))
/** aria_signal_cache as the database has it: cache_key is unique across every business. */
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => {
  const f: Array<[string, unknown]> = []; let del = false
  const q: Record<string, unknown> = {}
  for (const k of ['select', 'gt', 'order', 'limit']) q[k] = () => q
  q.eq = (c: string, v: unknown) => { f.push([c, v]); return q }
  q.delete = () => { del = true; return q }
  q.maybeSingle = async () => ({ data: h.rows.find(r => f.every(([c, v]) => r[c] === v)) ?? null, error: null })
  q.then = (ok: (v: unknown) => void) => { if (del) h.rows = h.rows.filter(r => !f.every(([c, v]) => r[c] === v)); ok({ data: null, error: null }) }
  const add = (row: Record<string, unknown>, over: boolean) => { const i = h.rows.findIndex(r => r.cache_key === row.cache_key); if (i >= 0 && !over) return Promise.resolve({ error: { message: 'duplicate key' } }); if (i >= 0) h.rows[i] = row; else h.rows.push(row); return Promise.resolve({ error: null }) }
  q.insert = (r: Record<string, unknown>) => add(r, false); q.upsert = (r: Record<string, unknown>) => add(r, true)
  return q
} } }))
import { getOrRefreshSignalPattern } from '@/lib/aria/owner-patterns'
const read = (f: string) => readFileSync(f, 'utf8')

describe('ERRORS-1', () => {
  beforeEach(() => { h.rows = [] })
  it('two shops each keep their own pattern, and each is worked out once', async () => {
    let n = 0; const make = async (b: string) => { n++; return { b } }
    for (let i = 0; i < 2; i++) for (const b of ['a', 'b']) expect(await getOrRefreshSignalPattern(b, 'owner_pattern', 1000, make)).toEqual({ b })
    expect(n).toBe(2); expect(h.rows.map(r => r.cache_key).sort()).toEqual(['a:owner_pattern', 'b:owner_pattern'])
  })
  it('the weather and day baselines are kept per shop too', () => { const s = read('src/lib/aria/health-signals.ts'); expect(s).not.toMatch(/cache_key: '/); expect(s).not.toMatch(/from\('aria_signal_cache'\)\.insert/) })
  it('a remark made by a scheduled job is kept', () => expect(read('src/lib/aria-insights.ts')).not.toContain('createServerSupabaseClient'))
  it('names real columns, and sorts by a column it asked for', () => {
    expect(read('src/lib/ops/cold-list.ts')).toContain("table: 'aria_advice_weights', timeColumn: 'last_updated_at'")
    expect(read('src/lib/inventory/replenishment-agent.ts')).toContain('pos_purchase_orders!inner(supplier_id, business_id, created_at)')
  })
  it('the nightly council only meets for businesses that exist', () => expect(read('src/app/api/cron/council-session/route.ts')).toContain("from('businesses').select('id').in('id'"))
})
