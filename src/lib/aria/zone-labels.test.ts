import { describe, it, expect, vi, afterEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * FIX-SWEEP-A PHASE 11 — zone labels are computed, never typed.
 *
 * "AEST" was hard-coded into model prompts and a spend-limit message. In December Melbourne is on
 * AEDT, Brisbane is AEST all year, Adelaide is ACDT, Perth is AWST — so the literal was wrong for most
 * venues for half the year, and the model copied it. The label now comes from `zoneAbbreviation()`.
 */

const read = (p: string) => readFileSync(join(process.cwd(), p), 'utf8')
// Comments stripped, trailing ones too (a URL in a string loses its tail — harmless for this check).
const code = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')

describe('no typed AEST label in prompt/server strings this phase fixed', () => {
  for (const f of [
    'src/lib/aria/get-business-context.ts',
    'src/lib/aria/ask/facts-packet.ts',
    'src/lib/aria/ask/strategies/main.ts',
    'src/app/api/marketing/aria-generate/route.ts',
    'src/lib/aria/cost-guard.ts',
  ]) {
    it(f, () => {
      // The bare word AEST anywhere in code (comments stripped). Helpers such as toAESTStart and
      // startOfWeekAEST do not match \bAEST\b. A first version matched only whole quoted strings and
      // FAILED TO FAIL on template literals that contain quotes inside ${…} (the mutation check caught
      // it: 2 of 5 files stayed green on the old code) — hence this plainer rule.
      const hits = code(read(f)).match(/\bAEST\b/g) ?? []
      expect(hits).toEqual([])
    })
  }
})

describe('cost-guard tells the real reset time, in the venue zone', () => {
  afterEach(() => { vi.useRealTimers(); vi.resetModules(); vi.doUnmock('@/lib/supabase-admin'); vi.doUnmock('@/lib/aria/business-timezone') })

  it('20 Dec, Melbourne (AEDT): the UTC-day limit resets at 11:00 am AEDT, not "midnight AEST"', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T05:00:00Z'), toFake: ['Date'] }) // 4 pm AEDT
    const chain = (data: unknown) => {
      const self: Record<string, unknown> = {}
      for (const m of ['select', 'eq']) self[m] = () => self
      self.maybeSingle = async () => ({ data, error: null })
      return self
    }
    vi.doMock('@/lib/supabase-admin', () => ({
      supabaseAdmin: { from: (t: string) => chain(t === 'businesses' ? { id: 'b1', subscription_tier: 'starter' } : { total_cost_cents: 200, image_count: 0, web_search_count: 0, chat_count: 0 }) },
    }))
    vi.doMock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
    const { checkSpendAllowed } = await import('./cost-guard')
    const r = await checkSpendAllowed('b1', 'chat', 1)
    expect(r.allowed).toBe(false)
    expect(r.reason).toMatch(/Resets (tomorrow|Mon 21 Dec) at 11:00 am AEDT\.$/)
    expect(r.reason).not.toContain('AEST')
  })

  it('Perth: the same reset reads 8:00 am AWST', async () => {
    vi.useFakeTimers({ now: new Date('2026-12-20T05:00:00Z'), toFake: ['Date'] })
    const chain = (data: unknown) => {
      const self: Record<string, unknown> = {}
      for (const m of ['select', 'eq']) self[m] = () => self
      self.maybeSingle = async () => ({ data, error: null })
      return self
    }
    vi.doMock('@/lib/supabase-admin', () => ({
      supabaseAdmin: { from: (t: string) => chain(t === 'businesses' ? { id: 'b1', subscription_tier: 'starter' } : { total_cost_cents: 200, image_count: 0, web_search_count: 0, chat_count: 0 }) },
    }))
    vi.doMock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Perth' }))
    const { checkSpendAllowed } = await import('./cost-guard')
    const r = await checkSpendAllowed('b1', 'chat', 1)
    expect(r.reason).toMatch(/at 8:00 am AWST\.$/)
  })
})
