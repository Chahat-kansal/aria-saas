import { describe, it, expect, vi, beforeEach } from 'vitest'
import { shiftSmsText, shiftNoticeParts } from './roster-notify'

/**
 * REPAIR-6 P7 — roster-published SMS/email shift times on the venue's clock. Before, the route printed
 * the UTC hours of a zoned instant and the server-zone day: a Melbourne Mon 07:00–15:00 shift went out
 * as "Sun 20 Dec 20:00-04:00" from a UTC server.
 */
// Mon 21 Dec 2026 07:00–15:00 in Melbourne (AEDT, UTC+11).
const ZONED = { start_time: '2026-12-20T20:00:00+00:00', end_time: '2026-12-21T04:00:00+00:00' }

describe('REPAIR-6 P7 — shift notice formatting', () => {
  it('a zoned instant prints in the venue zone (day and times)', () => {
    expect(shiftSmsText(ZONED, 'Australia/Melbourne')).toBe('Mon, 21 Dec 07:00-15:00')
    expect(shiftNoticeParts(ZONED, 'Australia/Melbourne', 'long')).toEqual({ day: 'Monday 21 Dec', start: '07:00', end: '15:00' })
  })

  it('Perth reads the same instant on its own clock', () => {
    expect(shiftSmsText(ZONED, 'Australia/Perth')).toBe('Mon, 21 Dec 04:00-12:00')
  })

  it('a naive local string is already local — unchanged from the old output', () => {
    expect(shiftSmsText({ start_time: '2026-12-21T07:00:00', end_time: '2026-12-21T15:00:00' }, 'Australia/Melbourne')).toBe('Mon, 21 Dec 07:00-15:00')
  })
})

// ── the route actually uses it ─────────────────────────────────────────────────────────────────
const h = vi.hoisted(() => ({ sms: [] as string[], emails: [] as string[] }))
function chain(table: string) {
  const self: Record<string, unknown> = {}
  for (const m of ['select', 'eq', 'in', 'order', 'limit']) self[m] = () => self
  for (const m of ['insert', 'update']) self[m] = () => self
  self.maybeSingle = async () => ({ data: table === 'businesses' ? { name: 'Sip Café' } : null, error: null })
  self.single = self.maybeSingle // ROSTER-ONE — the route now reads back the row it saved
  self.then = (f: (v: unknown) => unknown) => Promise.resolve(table === 'staff_members'
    ? { data: [{ id: 'st1', first_name: 'Ana', preferred_name: null, mobile: '+61400000000', personal_email: null, work_email: 'ana@example.com' }], error: null }
    : { data: null, error: null }).then(f)
  return self
}
const client = { auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) }, from: chain }
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => client }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: chain } }))
vi.mock('@/lib/auth/get-bid', () => ({ getBid: async () => 'biz-1' }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async (_to: string, msg: string) => { h.sms.push(msg); return { ok: true } } }))

beforeEach(() => { h.sms = []; h.emails = [] })

describe('REPAIR-6 P7 — /api/staff/roster/publish sends venue-zone times', () => {
  it('SMS and email both carry the Melbourne day and times', async () => {
    process.env.RESEND_API_KEY = 'test'
    vi.stubGlobal('fetch', async (_u: string, init: { body: string }) => { h.emails.push(JSON.parse(init.body).html); return new Response('{}', { status: 200 }) })
    const { POST } = await import('@/app/api/staff/roster/publish/route')
    const shift = { id: 'sh1', staff_member_id: 'st1', staff_name: 'Ana', staff_color: '#000', outlet_id: null, area_id: null, area_name: null, role: null, ...ZONED, break_minutes: 30, hours: 7.5, cost_cents: 0, notes: null, ai_generated: false, confirmed_by_staff: false, status: 'scheduled' }
    const r = await (POST as unknown as (q: Request) => Promise<Response>)(new Request('http://x', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ week_start: '2026-12-21', shifts: [shift] }),
    }))
    expect(r.status).toBe(200)
    expect(h.sms[0]).toContain('Mon, 21 Dec 07:00-15:00')
    expect(h.emails[0]).toContain('Monday 21 Dec: 07:00–15:00')
    vi.unstubAllGlobals()
    delete process.env.RESEND_API_KEY
  })
})
