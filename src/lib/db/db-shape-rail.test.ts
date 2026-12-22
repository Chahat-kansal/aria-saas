import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import { loadSchema, scanSource } from '../../../scripts/db-shape/scan'

/**
 * BROKEN-WRITES-1 RAIL — every file this sprint repaired is checked against the live schema snapshot, so a
 * column that does not exist, a value a CHECK refuses or a conflict target with no index cannot come back.
 *
 * Only repaired files are listed: a file with a KNOWN mismatch (parked, or never called) is in
 * docs/aria/RUN-BROKEN-WRITES-1.md instead. When a migration adds a column one of these files starts to
 * use, refresh that table in scripts/db-shape/schema.json from information_schema.
 */
const FIXED: string[] = JSON.parse(fs.readFileSync('scripts/db-shape/fixed-files.json', 'utf8'))

/** Reported by the scan, checked by hand, and fine: the value is screened before the write. */
const FALSE_ALARMS: Record<string, string[]> = {
  'src/app/api/pos/hardware-devices/[id]/route.ts': ['CHECK event_type=test_print'],
  'src/app/api/pos/migrate/route.ts': ['CHECK source=custom_csv'],
}

const schema = loadSchema()

describe('the repaired files match the live schema', () => {
  it('ANTI-VACUITY — the snapshot and the list are real', () => {
    expect(Object.keys(schema).length).toBeGreaterThan(450)
    expect(FIXED.length).toBeGreaterThan(100)
  })

  it('the scan sees each kind of mismatch', () => {
    const src = `
      await db.from('campaigns').insert({ business_id: b, status: 'draft', user_id: u })
      await db.from('pos_products').upsert(rows, { onConflict: 'business_id,sku' })
      await db.from('pos_purchase_orders').select('supplier_name, total').eq('status', 'pending')
      await db.from('no_such_table').select('id')
      await db.from('staff_leave').select('*, staff_members(first_name)')
      const row = ok ? { type: 'expired' } : { type: 'earn' }
      await db.from('pos_loyalty_transactions').insert({ business_id: b, ...row })`
    const found = scanSource('x.ts', src, schema).map(f => `${f.table} ${f.op} ${f.problem}`)
    expect(found).toEqual([
      'campaigns insert CHECK status=draft', 'campaigns insert user_id',
      'pos_products upsert onConflict business_id,sku has no matching unique index',
      'pos_purchase_orders select supplier_name', 'pos_purchase_orders filter CHECK status=pending',
      'no_such_table from TABLE missing',
      'staff_leave embed staff_members (ambiguous: 2 foreign keys)',
      'pos_loyalty_transactions insert CHECK type=expired',
    ])
  })

  it.each(FIXED)('%s', file => {
    const bad = scanSource(file, fs.readFileSync(file, 'utf8'), schema).filter(f => !(FALSE_ALARMS[file] ?? []).includes(f.problem))
    expect(bad.map(f => `${f.line}: ${f.table} ${f.op} ${f.problem}`)).toEqual([])
  })
})
