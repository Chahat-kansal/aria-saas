import { describe, expect, it } from 'vitest'
import { loadSchema } from '../../../scripts/db-shape/scan'
import { storedTaskType, taskKind, type GuidanceKind } from './task-kind'
import { countedUpdate, newCountRow, toCountItem } from '@/lib/warehouse/cycle-count-row'

const TITLES: Record<GuidanceKind, string> = {
  expiry_risk: 'Review expiring stock · $42 at risk', demand_dow: 'Stock check — Flat White (Monday peak)',
  slow_mover: 'Review dead stock — Chai', portioning: 'Big Brekkie: check portioning',
}
describe('guidance tasks are stored under a type the table allows and read back as what they are', () => {
  const allowed = loadSchema().inventory_tasks.ck!.task_type
  it.each(Object.keys(TITLES) as GuidanceKind[])('%s', kind => {
    expect(allowed).toContain(storedTaskType(kind))
    expect(taskKind({ task_type: storedTaskType(kind), title: TITLES[kind] })).toBe(kind)
  })
  it('the plain tasks of the same types are left as they are', () => {
    expect(taskKind({ task_type: 'velocity', title: 'Check prep stock — Milk' })).toBe('velocity')
    expect(taskKind({ task_type: 'waste', title: 'Reduce Milk waste' })).toBe('waste')
    expect(taskKind({ task_type: 'expiring', title: 'Milk expires today' })).toBe('expiring')
  })
})

describe('warehouse cycle count: one item per stored session', () => {
  it('goes in, comes back, and records the count', () => {
    const row = { id: 'x', ...newCountRow('A', { id: 'i1', name: 'Beans', expected: 10 }, '2026-12-23') }
    const item = toCountItem(row)
    expect(item).toMatchObject({ item_id: 'i1', item_name: 'Beans', expected_qty: 10, status: 'pending', counted_qty: null })
    const { variance, update } = countedUpdate(item, 7)
    expect(variance).toBe(-3)
    expect(toCountItem({ ...row, ...update })).toMatchObject({ counted_qty: 7, variance: -3, status: 'completed' })
    const t = loadSchema().warehouse_cycle_counts
    for (const k of [...Object.keys(row), ...Object.keys(update)]) expect(t.c).toContain(k)
    expect(t.ck!.status).toContain(update.status)
  })
})
