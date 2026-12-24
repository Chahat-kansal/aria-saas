import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'

const PRICES: Record<string, { input: number; output: number; cacheRead?: number; cacheWrite?: number }> = {
  'claude-sonnet-4-5-20250929': { input: 3,    output: 15,  cacheRead: 0.30, cacheWrite: 3.75 }, // retired 30 Nov 2026 — kept for history
  'claude-sonnet-4-6':          { input: 3,    output: 15,  cacheRead: 0.30, cacheWrite: 3.75 }, // MODEL-1: same rates, Anthropic pricing page 17 Dec 2026
  'claude-haiku-4-5-20251001':  { input: 1,    output: 5,   cacheRead: 0.10, cacheWrite: 1.25 },
  // MODEL-2 (19 Dec 2026): Anthropic pricing page, read that day. Without a key here a call to one of
  // these models is skipped by the daily ceiling (`if (!p) continue`) — invisible to the budget guard.
  // Haiku 5.5's >100k-token request tier ($0.50/$2.50) is not modelled here: this guard sums a day's
  // rows, not single requests, so it uses the base rate and reads LOW for such requests.
  'claude-opus-5-5':            { input: 4,    output: 20,  cacheRead: 0.20, cacheWrite: 5 },
  'claude-sonnet-5-5':          { input: 2,    output: 10,  cacheRead: 0.10, cacheWrite: 2.5 },
  'claude-haiku-5-5':           { input: 0.10, output: 0.50, cacheRead: 0.01, cacheWrite: 0.125 },
  'gpt-4o-mini':                { input: 0.15, output: 0.60 },
  'gpt-4o':                     { input: 2.50, output: 10 },
  'gemini-2.5-flash-lite':      { input: 0.10, output: 0.40 },
}

export async function checkCostCeiling(businessId: string): Promise<{ ok: boolean; spent: number; ceiling: number }> {
  const dayStart = new Date()
  dayStart.setHours(0, 0, 0, 0)

  const { data: calls } = await allRows(supabaseAdmin
    .from('aria_ai_calls')
    .select('model_id,input_tokens,output_tokens,cache_read_tokens,cache_write_tokens')
    .eq('business_id', businessId)
    .gte('created_at', dayStart.toISOString()).order('id'))

  let total = 0
  for (const c of calls ?? []) {
    const p = PRICES[c.model_id as string]
    if (!p) continue
    total += ((Number(c.input_tokens)  || 0) / 1e6) * p.input
    total += ((Number(c.output_tokens) || 0) / 1e6) * p.output
    if (p.cacheRead)  total += ((Number(c.cache_read_tokens)  || 0) / 1e6) * p.cacheRead
    if (p.cacheWrite) total += ((Number(c.cache_write_tokens) || 0) / 1e6) * p.cacheWrite
  }

  const ceiling = parseFloat(process.env.ARIA_DAILY_COST_CEILING ?? '5.00')
  return { ok: total < ceiling, spent: total, ceiling }
}
