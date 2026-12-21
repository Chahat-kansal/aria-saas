import { describe, it, expect, vi, beforeEach } from 'vitest'

// INBOX-1 P2 — the reply copilot: prices/stock come from the catalogue (code), allergens never reach the
// model, and a figure the model invents never reaches the customer.

const calls: Array<{ systemPrompt: string; userPrompt: string }> = []
let modelReply = ''
vi.mock('@/lib/ai/gateway', () => ({
  callModel: async (req: { systemPrompt: string; userPrompt: string }) => { calls.push(req); return { ok: true, raw: modelReply, error_message: null } },
}))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => { throw new Error('no db in this test') } } }))

import { draftReply, type Grounding } from './copilot'
import type { InboxMessage } from './types'

const g: Grounding = {
  businessName: 'Sip Café', industry: 'cafe', city: 'Melbourne', phone: '03 9000 0000',
  catalogue: [
    { name: 'Flat White', kind: 'product', priceCents: 450, stock: 12 },
    { name: 'Almond Croissant', kind: 'product', priceCents: 625, stock: 0, allergens: ['tree nuts'] },
  ],
  policy: { showPrices: true, stockVisibility: 'in_out', showOutOfStock: true },
  hours: {}, ownerText: '', faqs: [], services: null, bookingsEnabled: false, maxPerSlot: 1,
}
const msg = (content: string): InboxMessage[] => [{ role: 'user', content, timestamp: '2026-12-21T00:00:00Z' }]

beforeEach(() => { calls.length = 0; modelReply = '' })

describe('copilot grounding', () => {
  it('an allergen question NEVER reaches the model — structured fields only', async () => {
    const d = await draftReply({ businessId: 'b', messages: msg('does the almond croissant have nuts?'), grounding: g })
    expect(calls).toHaveLength(0)
    expect(d.dietary).toBe(true)
    expect(d.text).toMatch(/staff/i)
  })
  it('a price the model invents is scrubbed; the catalogue price is attached by code', async () => {
    modelReply = 'Sure! A flat white is $3.00 and we have heaps.'
    const d = await draftReply({ businessId: 'b', messages: msg('how much is a flat white?'), grounding: g })
    expect(calls).toHaveLength(1)
    expect(d.text).not.toContain('$3.00')
    expect(d.text).toContain('$4.50')
  })
  it('the model is never given a price or stock figure', async () => {
    modelReply = 'Happy to help!'
    await draftReply({ businessId: 'b', messages: msg('is the flat white in stock?'), grounding: g })
    expect(calls[0].systemPrompt + calls[0].userPrompt).not.toMatch(/4\.50|450|\b12\b/)
  })
  it('no customer message → no draft, no model call', async () => {
    const d = await draftReply({ businessId: 'b', messages: [], grounding: g })
    expect(d.ok).toBe(false)
    expect(calls).toHaveLength(0)
  })
})
