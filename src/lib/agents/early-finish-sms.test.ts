import { describe, it, expect, vi } from 'vitest'

vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: () => ({}) } }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({ ok: true }) }))

// FIX-MONEY-1 P11 — the early-finish SMS appended "pm" to 24-hour venue-local hours: "Friday 17pm".
// Format fix only — the sentence is otherwise byte-identical.
// MUTATION CHECK: put `startHour + 'pm'` back → red.
describe('early-finish SMS times', () => {
  it('reads as a clock time, never "17pm"', async () => {
    const { earlyFinishMessage } = await import('./labour-optimisation-agent')
    const msg = earlyFinishMessage('Sam', '2027-01-08', 17, 19, 'Sip Cafe')
    expect(msg).toBe("Hi Sam! Friday 5pm is looking quiet at Sip Cafe. Would you like to finish at 5pm instead of 7pm? Your weekly pay won't be affected — we'll schedule you extra hours next week 💚")
    expect(msg).not.toMatch(/\b(1[3-9]|2[0-4])(am|pm)\b/)
  })
  it('morning and midday hours', async () => {
    const { formatLocalHour } = await import('@/lib/date-au')
    expect([0, 6, 11, 12, 13, 22, 24].map(formatLocalHour)).toEqual(['12am', '6am', '11am', '12pm', '1pm', '10pm', '12am'])
  })
})
