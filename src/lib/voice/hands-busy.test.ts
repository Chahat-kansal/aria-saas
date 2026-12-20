import { describe, it, expect } from 'vitest'
import { parseSpokenDecision, readBackScript, canApproveByVoice, needsTapToApprove, parseSpokenMoneyConfirm } from './hands-busy'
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
    // PARITY-13 P3 (21 Dec 2026) — CHANGED: a promotion is money, so the read-back no longer ends
    // "Say yes to approve" — it asks for "yes, confirm" AND a tap. A non-money action still does.
    expect(s).toMatch(/needs a tap as well\. Say yes, confirm — then tap Approve on the screen\.$/)
    const stock = readBackScript(promo({ planned: { ...promo().planned, type: 'adjust_stock', title: 'Set milk stock to 20', payload: { adjust_type: 'set', quantity: 20 } } }))
    expect(stock).toMatch(/Say yes to approve, or no to cancel\.$/)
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

describe('PARITY-13 P3 — money actions need the tap', () => {
  it('money is read from the capability registry (gate_reason money) or a dollar figure on the card', () => {
    expect(needsTapToApprove(promo())).toBe(true)                                         // create_promotion: money
    expect(needsTapToApprove(promo({ planned: { ...promo().planned, type: 'create_invoice', payload: {} } }))).toBe(true)
    expect(needsTapToApprove(promo({ planned: { ...promo().planned, type: 'approve_po_draft', payload: {} } }))).toBe(true)
    expect(needsTapToApprove(promo({ planned: { ...promo().planned, type: 'adjust_stock', payload: { adjust_type: 'add', quantity: 2 } } }))).toBe(false)
    expect(needsTapToApprove(promo({ planned: { ...promo().planned, type: 'set_low_stock_threshold', payload: { threshold: 3 } } }))).toBe(false)
  })
  it('an unknown action type is treated as money (when in doubt, ask for the tap)', () => {
    expect(needsTapToApprove(promo({ planned: { ...promo().planned, type: 'send_sms_campaign', payload: {} } }))).toBe(true)
    expect(needsTapToApprove(null)).toBe(true)
  })
  it('for money, only an explicit "confirm"/"approve" arms it — a bare "yeah" does not', () => {
    expect(parseSpokenMoneyConfirm('yes, confirm')).toBe('yes')
    expect(parseSpokenMoneyConfirm('confirm')).toBe('yes')
    expect(parseSpokenMoneyConfirm('approve')).toBe('yes')
    expect(parseSpokenMoneyConfirm('yeah')).toBeNull()
    expect(parseSpokenMoneyConfirm('ok')).toBeNull()
    expect(parseSpokenMoneyConfirm('yes confirm but make it 15')).toBeNull()
    expect(parseSpokenMoneyConfirm('no')).toBe('no')
  })
  it('the surface never calls onApprove for a money action from voice — it only arms it', async () => {
    const { readFileSync } = await import('node:fs')
    const src = readFileSync('src/components/voice/HandsBusyVoice.tsx', 'utf8')
    const i = src.indexOf("if (d === 'yes' && money) {")
    expect(i).toBeGreaterThan(0)
    const block = src.slice(i, src.indexOf('break', i))
    expect(block).toContain('onArmMoney?.(t.index)')
    expect(block).not.toContain('onApprove(')
    // and the money branch is checked BEFORE the plain yes that approves
    expect(i).toBeLessThan(src.indexOf("if (d === 'yes') {"))
  })
})
