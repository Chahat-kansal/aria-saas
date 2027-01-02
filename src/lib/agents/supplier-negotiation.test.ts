import { describe, it, expect, vi, beforeEach } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

// M216 — the supplier agent: what it says about a supplier comes from the bills, and what it does not know it says.
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, asked: [] as string[], answer: null as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
const { SupplierNegotiationAgent } = await import('./supplier-negotiation-agent')
const { negotiationPriority } = await import('./negotiation-priority')

const day = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10)
const run = async () => {
  const a = new SupplierNegotiationAgent(h.db as never)
  ;(a as unknown as { claudeStructured: (x: { user: string }) => Promise<unknown> }).claudeStructured = async x => { h.asked.push(x.user); return h.answer }
  return a.run('b1')
}
const bill = (supplier_name: string, total: number, ago: number, business_id = 'b1') => ({ business_id, supplier_name, total, invoice_date: day(-ago) })
const over = (n: number, supplier_name = 'Milk Co') => Array.from({ length: n }, () => ({ business_id: 'b1', supplier_name, variance_amount: 200, created_at: new Date().toISOString() }))
beforeEach(() => {
  h.asked = []; h.answer = { negotiation_goal: 'Hold the price', leverage_arguments: [], expected_outcome: 'Likely', success_probability: 0.7, draft_email_subject: 's', draft_email_body: 'b', draft_talking_points: [] }
  h.db = schemaDb({ supplier_invoices: [bill('Milk Co', 1000, 20), bill('Milk Co', 500, 50), bill('Bread Co', 100, 5), bill('Milk Co', 9999, 5, 'b2')], supplier_price_variances: [], supplier_contracts: [], supplier_negotiation_profiles: [], supplier_negotiation_briefs: [], agent_settings: [], agent_decisions: [], agent_runs: [], aria_ai_calls: [] } as never)
  for (const k of ['error', 'warn'] as const) vi.spyOn(console, k).mockImplementation(() => {})
})
const profile = (n = 'Milk Co') => h.db.tables.supplier_negotiation_profiles.find(p => p.supplier_name === n)!

it('the spend is this shop’s bills; paying on time is not recorded, so it is not claimed', async () => {
  await run()
  expect(profile()).toMatchObject({ total_spend_12m: 1500, total_orders_12m: 2, payment_on_time_pct: null, invoice_accuracy_pct: 100 })
  expect(h.asked).toEqual([]); expect(h.db.tables.supplier_negotiation_briefs).toEqual([]) // nothing pressing, so nothing written and nothing paid for
})
it('overcharges: counted and added, and how many bills were right is then not known', async () => {
  h.db.tables.supplier_price_variances = over(4)
  await run()
  expect(profile()).toMatchObject({ overcharge_count_12m: 4, total_overcharge_12m: 800, invoice_accuracy_pct: null }); expect(profile('Bread Co').invoice_accuracy_pct).toBe(100)
  expect(h.db.tables.supplier_negotiation_briefs).toHaveLength(1)
  const d = h.db.tables.agent_decisions[0]; expect(d).toMatchObject({ agent_type: 'supplier_negotiation', status: 'pending' }) // a proposal; nobody is written to
})
it('run again, and with two briefs already there, it does not write another', async () => {
  h.db.tables.supplier_price_variances = over(4)
  await run(); await run(); expect(h.db.tables.supplier_negotiation_briefs).toHaveLength(1)
  h.db.tables.supplier_negotiation_briefs.push({ ...h.db.tables.supplier_negotiation_briefs[0], id: 'two' })
  await run(); expect(h.db.tables.supplier_negotiation_briefs).toHaveLength(2)
})
it('no model: the letter is plain and the chances are not known, never a made-up 50%', async () => {
  h.answer = null; h.db.tables.supplier_price_variances = over(4); await run()
  expect(h.db.tables.supplier_negotiation_briefs[0]).toMatchObject({ success_probability: null, expected_outcome: 'How likely this is to work is not known' })
})
it.each(['supplier_invoices', 'supplier_price_variances', 'supplier_contracts'])('%s cannot be read: it stops and says so, and writes nothing', async t => {
  h.db.fail[t + ':select'] = 'down'; const r = await run()
  expect(r.errors[0].message).toContain('read failed'); expect(h.db.tables.supplier_negotiation_profiles).toEqual([])
})
it('how pressing it is', () => {
  const p = (x: object) => negotiationPriority(x)
  expect([p({ contract_renewal_date: day(10) }), p({ contract_renewal_date: day(60) }), p({ total_overcharge_12m: 501 }), p({ price_creep_pct: 9 }), p({ price_creep_pct: 4 }), p({})]).toEqual(['urgent', 'high', 'high', 'urgent', 'medium', 'low'])
})
