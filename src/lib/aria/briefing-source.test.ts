import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { briefingSource, briefingSourceLabel } from './briefing-source'
import { featureLabel } from './usage-breakdown'

// FIX-ROUND-4A P3 (phone audit T3) — three surfaces, one true story. Live (read-only SQL, 20 Dec):
// the audited business has 0 business_subscriptions rows and 0 agent_council_sessions, so the daily
// council has never run (the Revenue Council page is right). Its council_* aria_ai_calls rows are
// runAriaCouncil answering Ask questions ("How did I go this week?", 19 Dec 21:02 UTC). The dashboard
// card was the setup plan (setup_mode) under a hard-coded "Council · strategic" label.
describe('briefing card source label', () => {
  it('the setup plan is labelled as the setup plan, never "Council"', () => {
    expect(briefingSource({ setup_mode: true, council_mode: false })).toBe('setup')
    expect(briefingSourceLabel({ setup_mode: true, council_mode: false }, 'strategic')).toBe('Setup plan')
  })
  it('only a real council run says Council (with its mood)', () => {
    expect(briefingSourceLabel({ council_mode: true }, 'strategic')).toBe('Council · strategic')
    expect(briefingSourceLabel({ council_mode: false, from_cache: true }, 'strategic')).toBe('Daily brief')
    expect(briefingSourceLabel({ council_mode: false }, 'strategic')).toBe('Aria')
  })
  it('the card no longer hard-codes "Council ·"', () => {
    const src = readFileSync(join(process.cwd(), 'src/components/dashboard/AriaBriefingCard.tsx'), 'utf8')
    expect(src).not.toMatch(/>\s*Council · \{layout\.mood\}/)
    expect(src).toContain('briefingSourceLabel(data, layout.mood)')
  })
})

describe('AI usage names council-answer spend as council ANSWERS, not the daily council', () => {
  it.each(['council_synthesis', 'council_growth', 'council_risk', 'council_context', 'council_strategy'])('%s', k => {
    expect(featureLabel(k)).toMatch(/^Council answers/)
  })
  it('the AI usage route falls back to the shared table', () => {
    const src = readFileSync(join(process.cwd(), 'src/app/api/dashboard/ai-usage/route.ts'), 'utf8')
    expect(src).toContain('featureLabel(k)')
  })
  it('the Revenue Council empty state explains the difference', () => {
    const src = readFileSync(join(process.cwd(), 'src/app/dashboard/agents/page.tsx'), 'utf8')
    expect(src).toContain("Aria's council can still answer questions you ask in Ask Aria")
  })
})
