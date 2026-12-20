import { describe, it, expect } from 'vitest'
import { parseSpokenDecision, readBackScript, canApproveByVoice } from './hands-busy'
import type { ActionProposal } from '@/lib/aria/action-approval'

// VOICE-1 PHASE 3 — a spoken yes must be unambiguous, a propose-only action never takes one, and
// the read-back quotes only the payload's own figures.
// MUTATION CHECK (run, see RUN-VOICE-1.md): drop the AMEND guard → "yes but…" tests go red;
// drop the proposeOnly line in canApproveByVoice → the propose-only test goes red.

const promo = (over: Partial<ActionProposal> = {}): ActionProposal => ({
  planned: {
    type: 'create_promotion', title: 'Create a 10% off weekday lunch promotion', description: '', preview: [],
    affected_count: 3, payload: { promotion_type: 'percentage_discount', discount_amount: 10, min_spend: 15 },
    reversible: true,
  },
  proposeOnly: false,
  ...over,
})

describe('parseSpokenDecision — strict', () => {
  it.each(['Yes', 'yeah go ahead', 'Yep.', 'approve', 'do it', 'okay'])('"%s" → yes', s => expect(parseSpokenDecision(s)).toBe('yes'))
  it.each(['No', 'nope', 'cancel that', "don't", 'not now'])('"%s" → no', s => expect(parseSpokenDecision(s)).toBe('no'))
  it.each([
    'yes but make it fifteen percent',
    'yes, change the price',
    'no, yes',
    'yes actually wait',
    'hmm',
    '',
    'yes I think we should probably go ahead with all of it today',
  ])('"%s" → null (nothing runs; the card waits for a tap)', s => expect(parseSpokenDecision(s)).toBeNull())
  it('null/undefined → null', () => { expect(parseSpokenDecision(null)).toBeNull(); expect(parseSpokenDecision(undefined)).toBeNull() })
})

describe('readBackScript', () => {
  it('reads the title, the count and the payload’s own money lines, then asks', () => {
    const s = readBackScript(promo())
    expect(s).toContain('Create a 10% off weekday lunch promotion.')
    expect(s).toContain('It affects 3 items.')
    expect(s).toContain('Discount: 10%.')
    expect(s).toContain('Minimum spend: $15.00.')
    expect(s).toContain('It can be undone.')
    expect(s).toMatch(/Say yes to approve, or no to cancel\.$/)
  })
  it('never invents a figure the payload does not carry', () => {
    const s = readBackScript(promo({ planned: { ...promo().planned, payload: {} } }))
    expect(s).not.toMatch(/\$/)
  })
  it('propose-only is read as review-only and never asks for a yes', () => {
    const s = readBackScript(promo({ proposeOnly: true }))
    expect(s).toContain('for review only')
    expect(s).not.toContain('Say yes')
  })
})

describe('canApproveByVoice', () => {
  it('pending, not muted, not propose-only → may listen for a yes', () => {
    expect(canApproveByVoice(promo(), 'pending', false)).toBe(true)
    expect(canApproveByVoice(promo(), undefined, false)).toBe(true)
  })
  it('propose-only → never', () => expect(canApproveByVoice(promo({ proposeOnly: true }), 'pending', false)).toBe(false))
  it('muted → never (the read-back was not heard)', () => expect(canApproveByVoice(promo(), 'pending', true)).toBe(false))
  it('already approved / rejected / working → never', () => {
    for (const st of ['approved', 'rejected', 'working', 'error', 'replaced']) expect(canApproveByVoice(promo(), st, false)).toBe(false)
  })
  it('no proposal → never', () => expect(canApproveByVoice(null, 'pending', false)).toBe(false))
})
