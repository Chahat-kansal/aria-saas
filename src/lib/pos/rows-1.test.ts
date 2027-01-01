/** ROWS-1 — the database hands back 1,000 rows at most, however many are asked for. A total made from them is wrong, and says nothing. */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '@/lib/supabase-fresh'

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })
const db = () => {
  vi.stubGlobal('fetch', vi.fn(async (_u: unknown, i?: RequestInit) => new Response(i?.method === 'HEAD' ? null : '[]', { status: 206, headers: { 'content-type': 'application/json', 'content-range': '0-999/1900' } })))
  const said = vi.spyOn(console, 'error').mockImplementation(() => {})
  return { c: createClient('http://db.test', 'k', { auth: { persistSession: false } }), said }
}
describe('the warning about a list cut short', () => {
  it('is quiet when a read only counts', async () => { const { c, said } = db(); await c.from('pos_sales').select('id', { count: 'exact', head: true }); expect(said).not.toHaveBeenCalled() })
  it('speaks for a read with no page, and for one that asks for more than it can get', async () => {
    const { c, said } = db(); await c.from('pos_sales').select('id'); expect(said).toHaveBeenCalledTimes(1)
    await c.from('v_ai_costs').select('id').limit(50_000); expect(said).toHaveBeenCalledTimes(2)
  })
  it('is quiet for a page that was asked for', async () => { const { c, said } = db(); await c.from('pos_sales').select('id').range(0, 999); await c.from('pos_sales').select('id').limit(1000); expect(said).not.toHaveBeenCalled() })
})
it('nothing asks for more than 1,000 rows in one read. Use allRows(…order(\'id\')) instead', () => {
  const found = execSync(`grep -rnE "\\.limit\\(([2-9]_?[0-9]{3}|1_?[0-9]*[1-9][0-9]{0,2}|[1-9][0-9]+_?[0-9]{3})\\)" src --include=*.ts --include=*.tsx || true`).toString().split('\n')
    .filter(l => l && !/\.test\./.test(l)).filter(l => [...l.matchAll(/\.limit\(([\d_]+)\)/g)].some(m => Number(m[1].replace(/_/g, '')) > 1000))
  expect(found).toEqual([])
})
it('low and dead stock are looked for in every product', () => {
  expect(readFileSync('src/lib/aria-tools.ts', 'utf8')).toContain("input.low_stock_only || input.dead_stock_only ? await allRows(")
})
