import { describe, it, expect, vi, beforeEach } from 'vitest'

// LIVE-REPAIR-3 D6 — the 'deliverable' row in aria_ai_calls must carry the real token usage the
// Anthropic API returned for the calls generateDeliverable() made, not a placeholder.
//
// MUTATION CHECK: put `input_tokens: 0, output_tokens: 0` back in the aria_ai_calls insert and
// the test goes red.

// Minimal chainable Supabase fake: every builder method chains; awaiting (or .single/.maybeSingle)
// resolves to `resolve(table, ops)`. Records every op so a test can see what was written.
type R = { data: unknown; error: { message: string; code?: string } | null }
const calls: { table: string; ops: string[] }[] = []
let resolve: (table: string, ops: string[]) => R = () => ({ data: null, error: null })
function q(table: string) {
  const ops: string[] = []
  calls.push({ table, ops })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: R) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(resolve(table, ops)).then(a, b)
      return () => {
        ops.push(String(k))
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(resolve(table, ops))
        return p
      }
    },
  })
  return p
}
const fakeClient = {
  from: (t: string) => q(t),
  auth: { getUser: async () => ({ data: { user: { id: 'u1', email: 'admin@aria.test' } }, error: null }) },
}
const writeOp = (ops: string[]) => ops.find((o) => ['update', 'delete', 'insert', 'upsert'].includes(o))

const inserts: { table: string; row: Record<string, unknown> }[] = []
const admin = {
  from: (t: string) => {
    const b = q(t)
    return new Proxy(b, {
      get(target, k) {
        if (k === 'insert') return (row: Record<string, unknown>) => { inserts.push({ table: t, row }); return target.insert(row) }
        return target[k as keyof typeof target]
      },
    })
  },
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: admin }))

const create = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create } } }))

beforeEach(() => {
  inserts.length = 0; calls.length = 0; create.mockReset()
  resolve = (t) => t === 'aria_task_outputs' ? { data: { id: 'o1' }, error: null } : { data: [], error: null }
})

describe('generateDeliverable — aria_ai_calls usage', () => {
  it('logs the summed real usage of the intent and title calls', async () => {
    create
      .mockResolvedValueOnce({ content: [{ type: 'text', text: '{"deliverable":"dashboard","subject":"none","metric":"none","direction":"top","timeframe_days":7,"title":""}' }], usage: { input_tokens: 812, output_tokens: 41 } })
      .mockResolvedValueOnce({ content: [{ type: 'text', text: 'Business Overview Today' }], usage: { input_tokens: 57, output_tokens: 6 } })
    const { generateDeliverable } = await import('./deliverables')
    await generateDeliverable('b1', null, 'show me a dashboard', 'dashboard')
    expect(create).toHaveBeenCalledTimes(2)
    const log = inserts.find((i) => i.table === 'aria_ai_calls')
    expect(log?.row).toMatchObject({ agent_key: 'deliverable', input_tokens: 869, output_tokens: 47 })
  })

  // Follow-up: cost is priced from the real tokens (computeCostCentsOrNull), and a failed ledger
  // write is logged without failing the deliverable.
  // MUTATION CHECK: put `cost_usd_cents: 1` back and the cost assertion goes red; drop the
  // `if (ledgerErr) console.error(...)` line and the logging assertion goes red.
  it('prices the row from real tokens and logs a failed ledger insert without throwing', async () => {
    create
      .mockResolvedValueOnce({ content: [{ type: 'text', text: '{"deliverable":"dashboard","subject":"none","metric":"none","direction":"top","timeframe_days":7,"title":"Business Overview Today"}' }], usage: { input_tokens: 2_000_000, output_tokens: 1_000_000 } })
    resolve = (t, ops) => t === 'aria_task_outputs' ? { data: { id: 'o1' }, error: null }
      : t === 'aria_ai_calls' && ops.includes('insert') ? { data: null, error: { message: 'ledger down' } }
      : { data: [], error: null }
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { generateDeliverable } = await import('./deliverables')
    const out = await generateDeliverable('b1', null, 'show me a dashboard', 'dashboard')
    expect(out.outputId).toBe('o1')
    const log = inserts.find((i) => i.table === 'aria_ai_calls')
    // haiku 4.5: $1/M in, $5/M out -> 2M in + 1M out = $7 = 700 cents
    expect(log?.row.cost_usd_cents).toBe(700)
    expect(err.mock.calls.some((c) => String(c[0]).includes('aria_ai_calls insert failed'))).toBe(true)
    err.mockRestore()
  })
})
