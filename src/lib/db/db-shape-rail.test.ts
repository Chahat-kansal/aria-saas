import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { filesUnder, loadSchema, scanErrors, scanSource, scanUnpaged, type Finding } from '../../../scripts/db-shape/scan'

/**
 * COLUMN-TRUTH RAIL — every database call in src/ names real tables, real columns and allowed values.
 *
 * It used to cover only the files BROKEN-WRITES-1 repaired. It now covers all of src, against the live schema read on
 * the date in scripts/db-shape/functions.json. A new fault anywhere fails here, before it ships.
 *
 * KNOWN is the dated list of what is left, and why. It can only shrink: an entry whose fault is gone fails too, so it
 * has to be taken out. Never add a line to make this pass. Fix the call; or, if the database really lacks something,
 * write the SQL in docs/aria/ddl-pack/ and give its file name here.
 *
 * After a migration: scripts/db-shape/snapshot.sql, then build-snapshot.ts.
 */
type Known = { file: string; fault: string; since: string; why: string }
const known: { left: Known[]; fine: Known[] } = JSON.parse(fs.readFileSync('scripts/db-shape/known.json', 'utf8'))
const unread: Record<string, number> = JSON.parse(fs.readFileSync('scripts/db-shape/unread-writes.json', 'utf8'))

const schema = loadSchema()
const files = filesUnder('src').map(f => f.replace(/\\/g, '/'))
const text = new Map(files.map(f => [f, fs.readFileSync(f, 'utf8')]))
const key = (f: Finding) => `${f.file} | ${f.table} ${f.op} ${f.problem}`
const found = files.flatMap(f => (/\.(from|rpc)\(|upsertByKey|=> \w+\./.test(text.get(f)!) ? scanSource(f, text.get(f)!, schema) : []))

describe('database calls match the live schema', () => {
  it('ANTI-VACUITY: the snapshot, the file list and the scan are real', () => {
    expect(Object.keys(schema).length).toBeGreaterThan(450)
    expect(schema.pos_products.ty?.stock_quantity).toBe('i')
    expect(files.length).toBeGreaterThan(1500)
    expect(files.filter(f => text.get(f)!.includes('.from(')).length).toBeGreaterThan(700)
  })

  const scan = (src: string) => scanSource('x.ts', src, schema).map(f => `${f.table} ${f.op} ${f.problem}`)

  it('the scan sees each kind of mismatch', () => {
    expect(scan(`
      await db.from('campaigns').insert({ business_id: b, status: 'draft', user_id: u })
      await db.from('pos_products').upsert(rows, { onConflict: 'business_id,sku' })
      await db.from('pos_purchase_orders').select('supplier_name, total').eq('status', 'pending')
      await db.from('no_such_table').select('id')
      await db.from('staff_leave').select('*, staff_members(first_name)')
      const row = ok ? { type: 'expired' } : { type: 'earn' }
      await db.from('pos_loyalty_transactions').insert({ business_id: b, ...row })`)).toEqual([
      'campaigns insert CHECK status=draft', 'campaigns insert user_id',
      'pos_products upsert onConflict business_id,sku has no matching unique index',
      'pos_purchase_orders select supplier_name', 'pos_purchase_orders filter CHECK status=pending',
      'no_such_table from TABLE missing',
      'staff_leave embed staff_members (ambiguous: 2 foreign keys)',
      'pos_loyalty_transactions insert CHECK type=expired',
    ])
  })

  it.each([
    ['a query kept in a variable', `let q = db.from('pos_sales').select('id'); if (x) q = q.eq('total', 1)`, 'pos_sales eq total'],
    ['an object filled in key by key', `const patch: Record<string, unknown> = {}; patch.likes_count = 1; await db.from('social_posts').update(patch).eq('id', id)`, 'social_posts update likes_count'],
    ['rows pushed into a list', `const rows = []; for (const x of xs) rows.push({ business_id: b, name: x, nope: 1 }); await db.from('pos_products').insert(rows)`, 'pos_products insert nope'],
    ['a helper that takes the table and a callback', `await run('pos_sales', q => q.gte('sale_date', d))`, 'pos_sales gte sale_date'],
    ['.or()', `await db.from('pos_products').select('id').or('name.ilike.%a%,retail_price.gt.5')`, 'pos_products or retail_price'],
    ['a template with a value in it', 'await db.from(\'pos_products\').select(`id, ${extra}, retail_price`)', 'pos_products select retail_price'],
    ['a filter on an embedded table', `await db.from('pos_sale_items').select('id, pos_sales!inner(id)').eq('pos_sales.total', 1)`, 'pos_sales eq total'],
    ['null into NOT NULL', `await db.from('pos_split_payments').update({ tip_portion: tip ?? null }).eq('id', id)`, 'pos_split_payments update NULL into NOT NULL tip_portion'],
    ['a word in a number column', `await db.from('pos_products').update({ price: 'free' }).eq('id', id)`, "pos_products update TYPE price='free' is not a number"],
    ['a function that is not there', `await db.rpc('sum_revenue', { p_business_id: b })`, 'sum_revenue rpc FUNCTION missing'],
    ['an argument the function does not take', `await db.rpc('increment_numeric', { p_table: 't', p_id: i, p_column: 'c', p_by: 1 })`, 'increment_numeric rpc arguments'],
  ])('sees %s', (_n, src, want) => {
    expect(scan(src).join('\n')).toContain(want)
  })

  it('no new fault anywhere in src', () => {
    const ok = new Set([...known.left, ...known.fine].map(k => `${k.file} | ${k.fault}`))
    expect(found.filter(f => !ok.has(key(f))).map(f => `${f.file}:${f.line} ${f.table} ${f.op} ${f.problem}`)).toEqual([])
  })

  it('the known list only shrinks: a fault that is gone comes off it, and every line has a date and a reason', () => {
    const now = new Set(found.map(key))
    const all = [...known.left, ...known.fine]
    expect(all.filter(k => !now.has(`${k.file} | ${k.fault}`))).toEqual([])
    expect(all.filter(k => !/^\d{4}-\d\d-\d\d$/.test(k.since) || k.why.length < 15)).toEqual([])
    expect(known.left.length).toBeLessThanOrEqual(11)
  })
})

describe('a write reads its answer', () => {
  const writes = files.flatMap(f => (text.get(f)!.includes('.from(') || text.get(f)!.includes('.rpc(') ? scanErrors(f, text.get(f)!) : [])).filter(e => e.op !== 'select')

  it('the scan tells a read answer from a dropped one', () => {
    const how = (src: string) => scanErrors('x.ts', src).map(e => e.how)
    expect(how(`await db.from('t').insert({})`)).toEqual(['error not read'])
    expect(how(`const { data } = await db.from('t').insert({}).select()`)).toEqual(['error not read'])
    expect(how(`await db.from('t').insert({}).then(() => null, () => null)`)).toEqual(['error not read'])
    expect(how(`void db.from('t').insert({})`)).toEqual(['never sent'])
    expect(how(`const { error } = await db.from('t').insert({})`)).toEqual([])
    expect(how(`must(await db.from('t').insert({}), 'x')`)).toEqual([])
    expect(how(`const r = await db.from('t').insert({}); if (r.error) throw r.error`)).toEqual([])
    expect(how(`return db.from('t').insert({})`)).toEqual([])
  })

  it('no write is started and never sent', () => {
    expect(writes.filter(w => w.how === 'never sent').map(w => `${w.file}:${w.line}`)).toEqual([])
  })

  // The rest carry on as if they had saved. Counted per file as of
  // 24 Dec 2026; a file may only go down, and a new file starts at none. Use must() or noted() from lib/db/saved.ts.
  it('no file gains a write that ignores its answer', () => {
    const by: Record<string, number> = {}
    for (const w of writes) by[w.file] = (by[w.file] ?? 0) + 1
    expect(Object.entries(by).filter(([f, n]) => n > (unread[f] ?? 0)).map(([f, n]) => `${f}: ${n}, was ${unread[f] ?? 0}`)).toEqual([])
  })
})

/**
 * LISTS CUT AT 1,000. The API returns at most 1,000 rows and says nothing about the rest, whatever .limit() asks for. On
 * 24 Dec 2026 that made Aria tell an owner May was $6,650 from 320 sales; it was $19,144 from 966. So a read of a table that
 * grows is paged (allRows / allRowsFor / readAll in lib/pos/read-all.ts), counted by the database, or listed here with why.
 */
describe('a read of a growing table is never cut short in silence', () => {
  const allowed: Record<string, { reads: number; since: string; why: string }> = JSON.parse(fs.readFileSync('scripts/db-shape/cut-short.json', 'utf8'))
  const n = (src: string) => scanUnpaged('x.ts', src).length

  it('the scan tells a cut read from a whole one', () => {
    expect(n(`const { data } = await db.from('pos_sales').select('total_amount').eq('business_id', b)`)).toBe(1)
    expect(n(`const { data } = await db.from('pos_sales').select('total_amount').eq('business_id', b).limit(5000)`)).toBe(1)
    expect(n(`let q = db.from('pos_sales').select('id'); if (o) q = q.eq('outlet_id', o); const { data } = await q`)).toBe(1)
    expect(n(`const { data } = await allRows(db.from('pos_sales').select('id').order('id'))`)).toBe(0)
    expect(n(`const { data } = await allRowsFor(ids, some => db.from('pos_sale_items').select('id').in('sale_id', some).order('id'))`)).toBe(0)
    expect(n(`const rows = await readAll((a, b) => db.from('pos_sales').select('id').order('id').range(a, b))`)).toBe(0)
    expect(n(`let q = db.from('pos_sales').select('id'); if (o) q = q.eq('outlet_id', o); const { data } = await allRows(q.order('id'))`)).toBe(0)
    expect(n(`await db.from('pos_sales').select('id', { count: 'exact', head: true }).eq('business_id', b)`)).toBe(0)
    expect(n(`await db.from('pos_sales').select('id').eq('id', x).maybeSingle()`)).toBe(0)
    expect(n(`await db.from('pos_sales').select('id').order('created_at').limit(20)`)).toBe(0)
    expect(n(`await db.from('pos_sale_items').select('id').eq('sale_id', x)`)).toBe(0)
  })

  it('no new cut read, and the list only shrinks', () => {
    const by: Record<string, number> = {}
    for (const f of files) for (const u of scanUnpaged(f, text.get(f)!)) by[u.file] = (by[u.file] ?? 0) + 1
    expect(Object.entries(by).filter(([f, k]) => k > (allowed[f]?.reads ?? 0)).map(([f, k]) => `${f}: ${k}, allowed ${allowed[f]?.reads ?? 0}`)).toEqual([])
    expect(Object.keys(allowed).filter(f => !by[f])).toEqual([])
    expect(Object.values(allowed).filter(a => a.why.length < 15)).toEqual([])
  }, 60_000) // reads every source file: 5 seconds is not enough on a busy machine
})
