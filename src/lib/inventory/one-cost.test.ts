import { describe, expect, it } from 'vitest'
import { execSync } from 'child_process'
import { readFileSync } from 'fs'
import { resolveCostBatch } from './resolve-cost'

const guard = readFileSync('scripts/canon-rail-guard.ts', 'utf8')
const list = (name: string) => [...guard.slice(guard.indexOf(`const ${name} = [`)).split('\n]')[0].matchAll(/^  '(src\/[^']+)'/gm)].map(m => m[1])

describe('M112 — one answer to "what did this cost"', () => {
  it('nothing reads the catalogue cost straight from pos_products but the files named as allowed', () => {
    const own = list('COST_READ_ALLOWLIST'), homes = ['src/lib/inventory/resolve-cost.ts', 'src/lib/inventory/stock-value.ts']
    const files = execSync("grep -rl cost_price src --include=*.ts --include=*.tsx", { encoding: 'utf8' }).split('\n').filter(f => f && !/\.test\.ts|database\.types/.test(f))
    const reads = files.filter(f => /from\('pos_products'\)\s*\.select\(\s*['"`][^'"`]*\bcost_price\b/.test(readFileSync(f, 'utf8')))
    expect(reads.filter(f => !own.includes(f) && !homes.includes(f))).toEqual([])
    expect(own.filter(f => !reads.includes(f))).toEqual([]) // an entry that is no longer needed is taken off
    expect(own.length).toBeLessThanOrEqual(6)
  })

  it('asked about a few products, it reads only those, in one business, and answers the same', async () => {
    const asked: string[] = []
    const rows: Record<string, unknown[]> = {
      pos_products: [{ id: 'a', cost_price: 4, price: 9 }, { id: 'b', cost_price: 4, price: 10 }],
      pos_purchase_order_lines: [], pos_purchase_order_items: [{ product_id: 'a', unit_cost: 5 }],
    }
    const db = { from: (t: string) => {
      const q: Record<string, unknown> = { range: async () => ({ data: rows[t] ?? [], error: null }) }
      for (const m of ['select', 'eq', 'order']) q[m] = (c: string, v: unknown) => { if (m === 'eq') asked.push(`${t}.${c}=${v}`); return q }
      q.in = (c: string, v: string[]) => { asked.push(`${t}.${c} in ${v}`); return q }
      return q
    } }
    const r = await resolveCostBatch(db as never, 'b1', null, ['a', 'b'])
    expect([r.get('a')?.cost, r.get('a')?.source]).toEqual([5, 'purchase_order'])
    expect(r.get('b')?.cost).toBeNull() // 40% of the price to the cent: made up, so not a cost
    expect(asked).toContain('pos_products.id in a,b')
    expect(asked).toContain('pos_products.business_id=b1')
    asked.length = 0
    expect((await resolveCostBatch(db as never, 'b1', null, [])).size).toBe(0)
    expect(asked).toEqual([])
  })
})
