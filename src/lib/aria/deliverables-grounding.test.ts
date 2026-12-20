import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

// OUTPUT-URGENT-1 ITEM 2 — GROUNDING-TEETH for deliverables.
// Before: scorecard sparklines were rev7×0.7/0.85/0.9/…, comparison "last week" was rev30/4.3×0.92
// and "last month" rev30×0.88 — invented trend lines and baselines drawn as data. Every figure must
// now come from real completed sales.
//
// MUTATION CHECK: put `sparkData: JSON.stringify([data.rev7 * 0.7, …])` back, or the
// `(data.rev30 * 0.88)` baseline, and this suite goes red.

type Call = { table: string; ops: Array<[string, unknown[]]> }
const calls: Call[] = []
let salesRows: Array<{ total_amount: number; created_at: string }> = []
let failTable: string | null = null

function q(table: string) {
  const call: Call = { table, ops: [] }
  calls.push(call)
  const result = () => {
    if (failTable === table) return { data: null, error: { message: 'boom' } }
    if (table === 'aria_task_outputs') return { data: { id: 'o1' }, error: null }
    if (table === 'pos_sales') return { data: salesRows, error: null }
    return { data: [], error: null }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const p: any = new Proxy({}, {
    get(_t, k) {
      if (k === 'then') return (a: (v: unknown) => unknown, b?: (e: unknown) => unknown) => Promise.resolve(result()).then(a, b)
      return (...args: unknown[]) => {
        call.ops.push([String(k), args])
        if (k === 'single' || k === 'maybeSingle') return Promise.resolve(result())
        return p
      }
    },
  })
  return p
}
const inserts: Array<Record<string, unknown>> = []
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: {
    from: (t: string) => {
      const b = q(t)
      return new Proxy(b, {
        get(target, k) {
          if (k === 'insert') return (row: Record<string, unknown>) => { if (t === 'aria_task_outputs') inserts.push(row); return target.insert(row) }
          return target[k as keyof typeof target]
        },
      })
    },
  },
}))

// Real prior periods, keyed by the range the canonical helper is asked for.
const ranges: Array<{ start: string; end: string }> = []
vi.mock('@/lib/aria/revenue-snapshot', () => ({
  getRevenueForRange: async (_b: string, start: string, end: string) => {
    ranges.push({ start, end })
    const days = Math.round((Date.parse(end) - Date.parse(start)) / 86400000) + 1
    const idx = ranges.length - 1
    // call order in fetchDashboardData: week, month, prevWeek, prevMonth
    const revenue = [700, 2600, 512.34, 1999.99][idx % 4]
    return { revenue, transaction_count: idx % 4 === 0 ? 3 : 10, start_date: start, end_date: end, days }
  },
}))

const create = vi.fn()
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create } } }))

function intent(kind: string) {
  create.mockResolvedValueOnce({
    content: [{ type: 'text', text: JSON.stringify({ deliverable: kind, subject: 'none', metric: 'revenue', direction: 'top', timeframe_days: 7, title: 'Test ' + kind }) }],
    usage: { input_tokens: 1, output_tokens: 1 },
  })
}

beforeEach(() => {
  calls.length = 0; inserts.length = 0; ranges.length = 0; create.mockReset(); failTable = null
  const today = new Date()
  // three real sales on two distinct recent days
  salesRows = [
    { total_amount: 100, created_at: new Date(today.getTime() - 1 * 86400000).toISOString() },
    { total_amount: 250, created_at: new Date(today.getTime() - 1 * 86400000 + 60000).toISOString() },
    { total_amount: 350, created_at: new Date(today.getTime() - 3 * 86400000).toISOString() },
  ]
})

describe('deliverables — no invented figures', () => {
  it('scorecard sparklines are real per-day sales, never multiples of the headline', async () => {
    intent('scorecard')
    const { generateDeliverable } = await import('./deliverables')
    const r = await generateDeliverable('b1', null, 'scorecard please', 'scorecard')
    const sparks = r.html.match(/const SPARKS=\[(.*?)\];/)?.[1] ?? ''
    // revenue series: 7 days, sums 700 (100+250 on one day, 350 on another), zeros elsewhere
    const rev = JSON.parse(sparks.split('],')[0] + ']') as number[]
    expect(rev).toHaveLength(7)
    expect(rev.filter(v => v === 0)).toHaveLength(5)
    expect(rev.filter(v => v > 0).sort((a, b) => a - b)).toEqual([350, 350])
    // the fabricated series would contain 490 (700×0.7) and 595 (700×0.85)
    expect(sparks).not.toContain('490')
    expect(sparks).not.toContain('595')
    // low stock has no history → empty series, rendered as "No daily history recorded"
    expect(sparks.endsWith('[]')).toBe(true)
    expect(r.html).toContain('No daily history recorded')
  })

  it('comparison baselines are the real previous periods from the canonical range helper', async () => {
    intent('comparison')
    const { generateDeliverable } = await import('./deliverables')
    const r = await generateDeliverable('b1', null, 'compare this week to last', 'comparison')
    expect(r.html).toContain('"week_vs_last":[700.00,512.34,"Last 7 days","Previous 7 days"]')
    expect(r.html).toContain('"month_vs_last":[2600.00,1999.99,"Last 30 days","Previous 30 days"]')
    expect(r.html).not.toContain('(est.)')
    expect(r.html).not.toContain((2600 * 0.88).toFixed(2))
    expect(r.html).toContain('No baseline')
    // the four periods asked for are contiguous, non-overlapping real windows
    expect(ranges).toHaveLength(4)
  })

  it('every pos_sales read uses status=completed (RULE 6), never != voided', async () => {
    intent('dashboard')
    const { generateDeliverable } = await import('./deliverables')
    await generateDeliverable('b1', null, 'dashboard', 'dashboard')
    const sales = calls.filter(c => c.table === 'pos_sales')
    expect(sales.length).toBeGreaterThan(0)
    for (const c of sales) {
      expect(c.ops.some(([m, a]) => m === 'eq' && a[0] === 'status' && a[1] === 'completed')).toBe(true)
      expect(c.ops.some(([m]) => m === 'neq')).toBe(false)
    }
  })

  it('a failed read throws instead of rendering $0.00 (RULE 7)', async () => {
    intent('scorecard')
    failTable = 'pos_sales'
    const { generateDeliverable } = await import('./deliverables')
    await expect(generateDeliverable('b1', null, 'scorecard', 'scorecard')).rejects.toThrow(/pos_sales read failed/)
    // Changed in OUTPUT-URGENT-1 item 3: the failure is now RECORDED (status 'failed', no html) —
    // still never a 'ready' document.
    expect(inserts.filter(r => r.status === 'ready')).toHaveLength(0)
    expect(inserts.every(r => r.status === 'failed' && r.render_html === null)).toBe(true)
  })
})

describe('revenue filters in the tool lane (RULE 6)', () => {
  // FIX-ROUND-6 P1 — this used to assert exactly ONE neq('voided') left (the generic query guard).
  // That guard's injected default is now status='completed' (RULE 6), so the file has none.
  it('aria-tools.ts has no != voided filter (query guard injects completed); parallel-tasks has none', () => {
    const tools = readFileSync(join(__dirname, '..', 'aria-tools.ts'), 'utf8')
    const hits = tools.match(/\.neq\(\s*'(pos_sales\.)?status',\s*'voided'\s*\)/g) ?? []
    expect(hits).toHaveLength(0)
    expect(tools).toMatch(/if \(!\('status' in filters\)\) \{\s*query = query\.eq\('status', 'completed'\)/)
    const tasks = readFileSync(join(__dirname, 'parallel-tasks.ts'), 'utf8')
    expect(tasks).not.toMatch(/\.neq\(\s*'status',\s*'voided'\s*\)/)
  })
})
