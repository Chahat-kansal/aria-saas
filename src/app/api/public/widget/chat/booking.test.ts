import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, texts: [] as string[], decisions: 0, reply: '' }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/rate-limit', () => ({ limit: async () => ({ ok: true, retryAfter: 0 }) }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (_: string, m: string) => { h.texts.push(m); return { ok: true } } }))
vi.mock('@/lib/decisions/createDecision', () => ({ createDecision: async () => { h.decisions++; return {} } }))
vi.mock('@anthropic-ai/sdk', () => ({ default: class { messages = { create: async () => ({ content: [{ type: 'text', text: h.reply }], usage: { input_tokens: 1, output_tokens: 1 } }) } } }))

const ask = async () => {
  const { POST } = await import('./route')
  const res = await POST(new Request('http://x/api/public/widget/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_token: 't', message: 'Friday at 10 please, Mia, 0400 000 000', visitor_id: 'v1' }) }))
  return res.json() as Promise<{ reply: string; booking_created: boolean }>
}

// A day still to come, whenever this runs: a fixed date failed for good once it had passed (25 Dec 2026, 10 am).
const ahead = () => new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)
beforeEach(() => {
  h.texts = []; h.decisions = 0
  h.reply = `You are booked for Friday at 10!\n\`\`\`json\n{"booking_confirmed": true, "visitor_name": "Mia", "visitor_phone": "0400000000", "booking_date": "${ahead()}", "booking_time": "10:00"}\n\`\`\``
  h.db = schemaDb({
    widget_configs: [{ id: 'w', business_id: 'A', chat_token: 't', enabled: true, appointments_enabled: true, faqs: [] }],
    businesses: [{ id: 'A', name: 'Sip', user_id: 'u', slug: 'sip', phone: '03 9111 1111' }],
  })
})

describe('B10 — a booking made in website chat exists', () => {
  it('is saved under the name the Bookings screen shows, then the owner is told', async () => {
    const out = await ask()
    expect(out.booking_created).toBe(true)
    expect(h.db.tables.bookings[0]).toMatchObject({ business_id: 'A', customer_name: 'Mia', customer_phone: '0400000000', status: 'confirmed', source: 'website' })
    expect(h.texts).toHaveLength(1)
    expect(h.decisions).toBe(1)
  })

  it('refused by the database: the owner is NOT texted and the visitor is not told they are booked', async () => {
    h.db.fail['bookings:insert'] = 'refused'
    const out = await ask()
    expect(out).toMatchObject({ booking_created: false })
    expect(out.reply).toMatch(/could not save that booking/)
    expect(out.reply).not.toMatch(/you are booked/i)
    expect(h.texts).toEqual([])
    expect(h.decisions).toBe(0)
  })
})
