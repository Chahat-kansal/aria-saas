import { describe, it, expect, vi } from 'vitest'
import type { ClassifiedIntent } from '@/lib/aria/ask/intent'
import type { AriaIntent } from '@/lib/aria/ask/aria-intent'

// MIND-1 (24 Dec 2026): this file pins the lanes as they are with one mind OFF, which stays a supported switch and is
// still how "Think it through" runs. The routes with it ON are pinned in src/lib/aria/ask/pipeline/one-mind-routing.test.ts.
process.env.ARIA_ONE_MIND = 'off'


/**
 * ASK-QUALITY-2 P3 — business-intent messages never reach the context-free general lane, even when
 * BOTH classifiers say 'general'; genuinely general questions still do. Runs the real understand() +
 * decide() with the classifiers pinned to 'general' — the exact verdicts recorded on the live failures.
 */
vi.mock('@/lib/aria/ask/intent', () => ({
  classifyIntent: async () => ({ type: 'general', complexity: 'simple', confidence: 'high' }) as ClassifiedIntent,
  detectOutputFormat: () => ({ wants_download: false, wants_chart: false, wants_table: false, wants_comparison: false }),
}))
vi.mock('@/lib/aria/ask/aria-intent', () => ({
  classifyAriaIntent: async () => ({ intent_type: 'general', comparison_period: null, routing_reason: 'r' }) as AriaIntent,
}))

const { understand, decide, BUSINESS_INTENT_RE } = await import('./run-turn')

const INPUT = (message: string) => ({
  req: new Request('http://localhost/api/aria/ask', { method: 'POST' }),
  bid: 'ff5055a0-c351-4ada-817a-1804961035f3', userId: 'u1', supabase: {} as never,
  message, conversationId: null, attachments: [], clientMessages: [],
  noticeRef: null, branchIntent: { mode: 'append' as const },
}) as never

async function first(message: string): Promise<string> {
  const u = await understand(INPUT(message))
  return decide(u, INPUT(message))[0].name
}

describe('ASK-QUALITY-2 P3 · business intent skips the general lane', () => {
  const BUSINESS = [
    'Tidy up before the weekend',
    'How do I start using Aria?',
    'how does Aria work',
    'prep for the lunch rush',
    'get ready for Christmas trading',
    'what should my staff focus on',
    'clean up the stockroom',
    'sort out our menu',
  ]
  for (const m of BUSINESS) {
    it(`"${m}" → not general`, async () => {
      expect(BUSINESS_INTENT_RE.test(m)).toBe(true)
      expect(await first(m)).not.toBe('general')
    })
  }

  const GENERAL = [
    'What is the capital of France?',
    'How do I boil an egg?',
    'thanks, that helps',
    'tell me a joke',
    'what is a good book to read',
  ]
  for (const m of GENERAL) {
    it(`CONTROL "${m}" → still general`, async () => {
      expect(BUSINESS_INTENT_RE.test(m)).toBe(false)
      expect(await first(m)).toBe('general')
    })
  }
})
