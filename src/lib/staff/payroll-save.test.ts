import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
import { savePayrollRun, type PayrollLineItem } from './payroll'

const line = (name: string, net: number) => ({
  staff_member_id: name, staff_name: name, position: 'Barista', employment_type: 'casual', pay_frequency: 'weekly', hours_worked: 10,
  hourly_rate_cents: 3000, gross_pay_cents: 30000, tax_withheld_cents: 30000 - net, superannuation_rate: 12, super_cents: 3600, net_pay_cents: net,
  allowances_cents: 0, timesheet_ids: ['t-' + name], ytd_gross_cents: 90000, bank_bsb: null, bank_account: null, bank_account_name: null, tax_free_threshold: true,
}) as PayrollLineItem
const save = () => savePayrollRun('A', 'u', '2026-12-14', '2026-12-20', [line('Ana', 25000), line('Ben', 26000)])

beforeEach(() => { h.db = schemaDb() })

describe('B17 — a pay run is saved with its staff lines or not at all', () => {
  it('every person gets a line with their net pay', async () => {
    const id = await save()
    expect(h.db.tables.payroll_line_items.map(l => [l.payroll_run_id, l.staff_name, l.net_estimate_cents, l.timesheet_ids])).toEqual([
      [id, 'Ana', 25000, ['t-Ana']], [id, 'Ben', 26000, ['t-Ben']],
    ])
    expect(h.db.tables.payroll_runs[0]).toMatchObject({ staff_count: 2, total_net_estimate_cents: 51000 })
  })

  it('refused lines → no run id, and no half-made run left behind', async () => {
    h.db.fail['payroll_line_items:insert'] = 'refused'
    expect(await save()).toBeNull()
    expect(h.db.tables.payroll_runs).toEqual([])
  })
})
