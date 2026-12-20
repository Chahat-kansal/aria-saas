import { describe, it, expect, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { finishSms } from './insight-text'

/**
 * FIX-ROUND-6 P3 — small output caps that could cut owner/customer-facing text.
 *   sms-draft (100, plus a slice(0,140)!) · query-agent summary (80) · price-intelligence tip (60) ·
 *   barcode-lookup JSON (100) · deliverables title (60).
 * Caps raised; what reaches a person is complete or not shown. The SMS draft is refused, never cut.
 */

const h = vi.hoisted(() => ({ replies: [] as Array<{ content: Array<{ type: string; text?: string }>; stop_reason: string }> }))
vi.mock('@anthropic-ai/sdk', () => ({
  default: class { messages = { create: async () => h.replies.shift() } },
}))
vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { business_id: 'b1' }, error: null }) }) }) }),
  }),
}))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
function rows(table: string) {
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'order', 'limit', 'gte', 'lte']) self[m] = () => self
  self.insert = async () => ({ error: null })
  self.then = (f: (v: unknown) => unknown) => Promise.resolve({ data: table === 'pos_products' ? [{ name: 'Latte', price: 5 }] : [], error: null }).then(f)
  return self
}
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: rows } }))

beforeEach(() => { h.replies.length = 0 })
const text = (t: string, stop = 'end_turn') => ({ content: [{ type: 'text', text: t }], stop_reason: stop })
const root = join(__dirname, '..', '..', '..')
const src = (p: string) => readFileSync(join(root, p), 'utf8')

describe('finishSms — whole or refused', () => {
  it('returns a complete short draft as written (surrounding quotes dropped)', () => {
    expect(finishSms('"Hi Sam, we miss you! Pop in this week for 10% off your coffee."', 140, 'end_turn'))
      .toBe('Hi Sam, we miss you! Pop in this week for 10% off your coffee.')
  })
  it('refuses a reply cut at the token cap, even if it reads finished', () => {
    expect(finishSms('Hi Sam, we miss you!', 140, 'max_tokens')).toBeNull()
  })
  it('refuses an over-length draft instead of slicing it', () => {
    expect(finishSms('Hi Sam! ' + 'We have a lovely new seasonal menu. '.repeat(5), 140, 'end_turn')).toBeNull()
  })
  it('refuses an unfinished tail after the last full sentence', () => {
    expect(finishSms('Hi Sam, we miss you! Pop in this week for', 140, 'end_turn')).toBeNull()
    expect(finishSms('', 140, 'end_turn')).toBeNull()
  })
})

describe('sms-draft route', () => {
  const post = async (reply: ReturnType<typeof text>) => {
    h.replies.push(reply)
    const { POST } = await import('@/app/api/pos/customers/sms-draft/route')
    const res = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://x/api/pos/customers/sms-draft', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ customer_name: 'Sam', segment: 'At Risk', days_since: 40, ltv: 120 }),
    }))
    return res.json() as Promise<{ message: string | null; error?: string }>
  }
  it('a complete draft is returned whole', async () => {
    expect((await post(text('Hi Sam, we miss you! Pop in this week and say hello.'))).message).toBe('Hi Sam, we miss you! Pop in this week and say hello.')
  })
  it('a cut-off draft is refused — no message, a reason, never a 140-char slice', async () => {
    const long = 'Hi Sam, it has been a while since we last saw you at the café and we would really love to welcome you back soon with something special'
    const d = await post(text(long, 'max_tokens'))
    expect(d.message).toBeNull()
    expect(d.error).toMatch(/incomplete/)
    const d2 = await post(text(long + ' waiting just for you at the counter this coming weekend, Sam.'))
    expect(d2.message).toBeNull()
  })
})

describe('query-agent summary', () => {
  it('a summary cut mid-sentence falls back to the row count, a complete one is kept', async () => {
    const { queryAgent } = await import('./agents/query-agent')
    const plan = JSON.stringify({ table: 'pos_products', select: 'name,price', filters: {}, order: '', limit: 5 })
    h.replies.push(text(plan), text('Latte is your only listed product and it sells for', 'max_tokens'))
    expect((await queryAgent('what do I sell?', 'b1')).summary).toBe('1 rows returned')
    h.replies.push(text(plan), text('Latte is your only listed product, at A$5.00.'))
    expect((await queryAgent('what do I sell?', 'b1')).summary).toBe('Latte is your only listed product, at A$5.00.')
  })
})

describe('caps raised and guards wired (source)', () => {
  it.each([
    ['src/app/api/aria/price-intelligence/route.ts', /max_tokens: 200,\s*tools: \[\{ type: 'web_search/, /finishInsight\(raw\)/],
    ['src/lib/aria/agents/query-agent.ts', /max_tokens: 200,\s*temperature: 0,\s*system: SUMMARY_SYSTEM/, /finishInsight\(rawSummary\)/],
    ['src/app/api/pos/customers/sms-draft/route.ts', /max_tokens: 200,/, /finishSms\(raw, 140, msg\.stop_reason\)/],
    ['src/app/api/products/barcode-lookup/route.ts', /max_tokens: 200,/, /stop_reason === 'max_tokens' \? ''/],
    ['src/lib/aria/deliverables.ts', /max_tokens: 100,\s*messages: \[\{ role: 'user', content: 'Write a short 4-6 word title/, /titleRes\.stop_reason === 'max_tokens'/],
  ])('%s', (p, cap, guard) => {
    const t = src(p)
    expect(t).toMatch(cap)
    expect(t).toMatch(guard)
  })
  it('sms-draft no longer slices the draft', () => {
    expect(src('src/app/api/pos/customers/sms-draft/route.ts')).not.toMatch(/text\.slice\(0, 140\)/)
  })
})
