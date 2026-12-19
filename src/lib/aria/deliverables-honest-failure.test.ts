import { describe, it, expect, vi, beforeEach } from 'vitest'

// OUTPUT-URGENT-1 ITEM 3 — a request the deliverable engine cannot honestly answer is saved as
// status 'failed' with an error_message and NO document, and generateDeliverable() throws.
// Live evidence: "Draft next week's roster and order" was saved weekly as a 'ready' scorecard
// titled "Request Outside System Scope" / "Unable to Process Request" / "Task Outside Analytics System".
//
// MUTATION CHECK: delete the `if (outOfScope) { … throw }` block (or the `if (!html)` block) and
// this suite goes red — the row is inserted as 'ready' and the call resolves.

const inserts: Array<{ table: string; row: Record<string, unknown> }> = []
let failSales = false
function q(table: string) {
  const result = () => {
    if (table === 'pos_sales' && failSales) return { data: null, error: { message: 'boom' } }
    if (table === 'aria_task_outputs') return { data: { id: 'o-' + inserts.length }, error: null }
    return { data: [], error: null }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: unknown) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(result()).then(a, b)
      if (k === 'insert') return (row: Record<string, unknown>) => { inserts.push({ table, row }); return p }
      return () => (k === 'single' || k === 'maybeSingle') ? Promise.resolve(result()) : p
    },
  })
  return p
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => q(t) } }))
vi.mock('@/lib/aria/revenue-snapshot', () => ({
  getRevenueForRange: async () => {
    if (failSales) throw new Error('getRevenueForRange: boom')
    return { revenue: 0, transaction_count: 0 }
  },
}))
const create = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create } } }))

function intent(obj: Record<string, unknown>) {
  create.mockResolvedValueOnce({ content: [{ type: 'text', text: JSON.stringify(obj) }], usage: { input_tokens: 10, output_tokens: 5 } })
}
const outputs = () => inserts.filter(i => i.table === 'aria_task_outputs').map(i => i.row)

beforeEach(() => { inserts.length = 0; create.mockReset(); failSales = false })

describe('generateDeliverable — honest failure', () => {
  it('explicit out_of_scope → failed row, no html, throws DeliverableFailedError', async () => {
    intent({ deliverable: 'out_of_scope', subject: 'none', metric: 'none', direction: 'top', timeframe_days: 7, title: 'Drafting a roster is not a report view' })
    const { generateDeliverable, DeliverableFailedError } = await import('./deliverables')
    const p = generateDeliverable('b1', null, "Draft next week's roster and order", 'dashboard')
    await expect(p).rejects.toBeInstanceOf(DeliverableFailedError)
    const rows = outputs()
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ status: 'failed', render_html: null })
    expect(String(rows[0].error_message)).toContain('out_of_scope')
    expect(rows.some(r => r.status === 'ready')).toBe(false)
    // tokens spent are still on the ledger, marked unsuccessful
    expect(inserts.find(i => i.table === 'aria_ai_calls')?.row).toMatchObject({ success: false, input_tokens: 10 })
  })

  it.each(['Request Outside System Scope', 'Unable to Process Request', 'Task Outside Analytics System'])(
    'the live out-of-scope title "%s" (with a valid kind) is a failure, not a ready scorecard',
    async (title) => {
      intent({ deliverable: 'scorecard', subject: 'none', metric: 'none', direction: 'top', timeframe_days: 7, title })
      const { generateDeliverable } = await import('./deliverables')
      await expect(generateDeliverable('b1', null, "Draft next week's roster and order", 'scorecard')).rejects.toThrow(/could not be produced/)
      expect(outputs()).toEqual([expect.objectContaining({ status: 'failed', title })])
    },
  )

  it('a real request is unaffected', async () => {
    intent({ deliverable: 'scorecard', subject: 'none', metric: 'none', direction: 'top', timeframe_days: 7, title: 'Weekly Roster and Inventory Planning' })
    const { generateDeliverable } = await import('./deliverables')
    const r = await generateDeliverable('b1', null, 'how am I doing', 'scorecard')
    expect(r.html).toContain('<!DOCTYPE html>')
    expect(outputs()).toEqual([expect.objectContaining({ status: 'ready' })])
  })

  it('nothing renderable (single_answer with no parsed intent) → failed, not an empty ready doc', async () => {
    create.mockResolvedValueOnce({ content: [{ type: 'text', text: 'not json' }], usage: { input_tokens: 1, output_tokens: 1 } })
    create.mockResolvedValueOnce({ content: [{ type: 'text', text: 'Average Ticket' }], usage: { input_tokens: 1, output_tokens: 1 } })
    const { generateDeliverable } = await import('./deliverables')
    await expect(generateDeliverable('b1', null, 'what is my average ticket', 'single_answer')).rejects.toThrow(/no_renderable_output/)
    expect(outputs()).toEqual([expect.objectContaining({ status: 'failed', render_html: null })])
  })

  it('a failed data read → failed row with the reason, never a $0.00 document', async () => {
    intent({ deliverable: 'dashboard', subject: 'none', metric: 'none', direction: 'top', timeframe_days: 7, title: 'Business Overview' })
    failSales = true
    const { generateDeliverable } = await import('./deliverables')
    await expect(generateDeliverable('b1', null, 'show me a dashboard', 'dashboard')).rejects.toThrow(/data_read_failed/)
    expect(outputs()).toEqual([expect.objectContaining({ status: 'failed' })])
  })
})
