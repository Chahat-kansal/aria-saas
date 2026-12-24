import { afterEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '@/lib/supabase-fresh'
import { allRows, allRowsFor, orStop } from './read-all'

/** A database that behaves like the real API: 1,000 rows at most, whatever is asked for, and no word about the rest. */
const serve = (total: number, failAt = Infinity) => {
  const asked: URL[] = []
  vi.stubGlobal('fetch', async (input: string) => {
    const url = new URL(input); asked.push(url)
    const from = Number(url.searchParams.get('offset') ?? 0), want = Number(url.searchParams.get('limit') ?? Infinity)
    if (from >= failAt) return new Response(JSON.stringify({ message: 'down' }), { status: 500, headers: { 'content-type': 'application/json' } })
    const ids = url.searchParams.get('sale_id')?.match(/\((.*)\)/)?.[1].split(',')
    const rows = ids ? ids.map(id => ({ id, total_amount: 1 })) : Array.from({ length: Math.max(0, Math.min(1000, want, total - from)) }, (_, i) => ({ id: from + i, total_amount: 1 }))
    return new Response(JSON.stringify(rows), { status: 200, headers: { 'content-type': 'application/json' } })
  })
  return asked
}
const db = () => createClient('http://db.test', 'k', { auth: { persistSession: false } })
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('allRows — with the real Supabase client', () => {
  it('a plain read stops at 1,000 of 2,500; this one does not', async () => {
    serve(2500)
    expect((await db().from('pos_sales').select('id, total_amount').limit(5000)).data).toHaveLength(1000)
    const asked = serve(2500)
    const { data, error } = await allRows(db().from('pos_sales').select('id, total_amount').eq('business_id', 'b').order('id'))
    expect(error).toBeNull()
    expect(new Set((data ?? []).map(r => (r as { id: number }).id)).size).toBe(2500)
    // The same query each time: only the page moves, and the filter is never lost.
    expect(asked.map(u => u.searchParams.get('offset'))).toEqual(['0', '1000', '2000'])
    expect(asked.every(u => u.searchParams.get('business_id') === 'eq.b' && u.searchParams.get('order') === 'id.asc')).toBe(true)
  })
  it('asks once when one page is all there is, and once more when it is exactly full', async () => {
    expect((serve(3), await allRows(db().from('t').select('id').order('id'))).data).toHaveLength(3)
    const asked = serve(1000)
    expect((await allRows(db().from('t').select('id').order('id'))).data).toHaveLength(1000)
    expect(asked).toHaveLength(2)
  })
  it('a page that fails gives no rows, not the ones before it', async () => {
    serve(2500, 1000); const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const r = await allRows(db().from('t').select('id').order('id'))
    expect(r.data).toBeNull(); expect(r.error?.message).toBe('down'); expect(log).toHaveBeenCalled()
  })
  it('a long list of ids goes 100 at a time, each once', async () => {
    const asked = serve(0)
    const ids = Array.from({ length: 250 }, (_, i) => 's' + i)
    const { data } = await allRowsFor([...ids, 's1', null], some => db().from('pos_sale_items').select('id').in('sale_id', some).order('id'))
    expect(data).toHaveLength(250); expect(asked).toHaveLength(3)
    expect((await allRowsFor([], some => db().from('t').select('id').in('sale_id', some))).data).toEqual([])
    expect(asked).toHaveLength(3)
  })
  it('a money figure stops when a page is missing, and passes through when all is read', async () => {
    serve(2500, 1000); vi.spyOn(console, 'error').mockImplementation(() => {})
    await expect(orStop(allRows(db().from('t').select('id').order('id')))).rejects.toThrow('not everything could be read')
    serve(1200)
    expect((await orStop(allRows(db().from('t').select('id').order('id')))).data).toHaveLength(1200)
  })
})
