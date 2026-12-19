import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/aria/providers/anthropic', () => ({ callAnthropicWithTools: vi.fn() }))
vi.mock('@/lib/aria-tools', () => ({ ARIA_POS_TOOLS: [], executePOSTool: vi.fn() }))

import { applyDayCountCheck, validateAndHeal } from './response-validator'
import { venueClock, venueClockLine } from './venue-clock'

const clock = venueClock('Australia/Melbourne', new Date('2026-12-19T07:41:00Z'))
const groundTruth = JSON.stringify({ business_health: { venue_clock: { ...clock, summary: venueClockLine(clock) } } })
const live = 'Order before Christmas trading kicks in (5 days away). Christmas (6 days) is close.'

describe('validator Check 7 — day counts (ASK-MOBILE-3 C)', () => {
  it('council: rewrites a mismatched count to the venue-clock fact and marks the turn healed', () => {
    const r = applyDayCountCheck({ pipelinePath: 'council', rawResponse: live, groundTruth }, { blocks: [], healed: false })
    expect(r.healed).toBe(true)
    expect(r.healedText).toBe('Order before Christmas trading kicks in (6 days away). Christmas (6 days) is close.')
  })
  it('corrects an earlier heal’s text, not the raw text', () => {
    const r = applyDayCountCheck({ pipelinePath: 'council', rawResponse: 'raw', groundTruth },
      { blocks: [], healed: true, healReason: 'fabrication_stripped', healedText: 'Boxing Day is 3 days out.' })
    expect(r.healedText).toBe('Boxing Day is 7 days out.')
    expect(r.healReason).toBe('fabrication_stripped')
  })
  it('leaves other paths, consistent text, and clock-less context untouched', () => {
    const base = { blocks: [], healed: false as const }
    expect(applyDayCountCheck({ pipelinePath: 'main', rawResponse: live, groundTruth }, base)).toBe(base)
    expect(applyDayCountCheck({ pipelinePath: 'council', rawResponse: 'Christmas (6 days).', groundTruth }, base)).toBe(base)
    expect(applyDayCountCheck({ pipelinePath: 'council', rawResponse: live, groundTruth: '{}' }, base)).toBe(base)
  })
})

describe('wiring', () => {
  it('validateAndHeal itself runs Check 7 on the council path', async () => {
    const r = await validateAndHeal({
      userMessage: 'anything to plan for?', blocks: [{ type: 'lead', content: 'x' }] as never, rawResponse: live,
      pipelinePath: 'council', businessId: 'b', toolsUsed: 1, groundTruth,
    })
    expect(r.healedText).toContain('(6 days away)')
  })
})
