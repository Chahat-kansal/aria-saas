import { describe, it, expect, vi, beforeEach } from 'vitest'

// FIX-AUTHZ-SWEEP-1 — two bookings routes trusted a caller-supplied business_id on the ADMIN client:
//   availability-settings GET  ?business_id= → read any business's availability rows
//   remind POST {booking_id, business_id}    → SMS any business's customer
// The admin mock returns a row for ANY id (as the service role would); only the ownership check
// can stop it.
//
// MUTATION CHECK: delete the `userCanUseBusiness` block from either route → its "foreign" case goes
// red (availability: 200; remind: 200 and sendSMS called).

const OWN = '11111111-1111-4111-8111-111111111111'
const FOREIGN = '22222222-2222-4222-8222-222222222222'
let adminTables: string[] = []
const sms = vi.fn(async () => ({ ok: true }))

function chain(table: string) {
  const row = table === 'bookings'
    ? { id: 'bk1', customer_phone: '0400000000', customer_name: 'Pat', booking_date: '2026-12-21', booking_time: '10:00', party_size: 2, businesses: { name: 'X' } }
    : { id: 'any' }
  const handler: ProxyHandler<object> = {
    get(_t, prop) {
      if (prop === 'then') return (res: (v: unknown) => unknown) => res({ data: [row], error: null })
      if (prop === 'maybeSingle' || prop === 'single') return async () => ({ data: row, error: null })
      return () => proxy
    },
  }
  const proxy: object = new Proxy({}, handler)
  return proxy
}

vi.mock('@/lib/supabase-server', () => ({
  createServerSupabaseClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: 'u1' } }, error: null }) },
    from: (t: string) => chain(t),
  }),
}))
vi.mock('@/lib/supabase-admin', () => ({
  supabaseAdmin: { from: (t: string) => { adminTables.push(t); return chain(t) } },
}))
vi.mock('@/lib/auth/get-bid', () => ({ userCanUseBusiness: async (_u: string, b: string) => b === OWN }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, fn: unknown) => fn }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: (...a: unknown[]) => sms(...(a as [])) }))

beforeEach(() => { adminTables = []; sms.mockClear() })

type H = (r: Request) => Promise<Response>

describe('bookings/availability-settings GET', () => {
  it('foreign business_id → 404, no admin read', async () => {
    const { GET } = await import('./availability-settings/route')
    const res = await (GET as H)(new Request(`http://t/api/bookings/availability-settings?business_id=${FOREIGN}`))
    expect(res.status).toBe(404)
    expect(adminTables).toEqual([])
  })
  it('own business_id → 200', async () => {
    const { GET } = await import('./availability-settings/route')
    const res = await (GET as H)(new Request(`http://t/api/bookings/availability-settings?business_id=${OWN}`))
    expect(res.status).toBe(200)
    expect(adminTables).toEqual(['booking_availability'])
  })
})

describe('bookings/remind POST', () => {
  const post = (business_id: string) => new Request('http://t/api/bookings/remind', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ booking_id: 'bk1', business_id }),
  })
  it('foreign business_id → 404, no booking read, no SMS', async () => {
    const { POST } = await import('./remind/route')
    const res = await (POST as H)(post(FOREIGN))
    expect(res.status).toBe(404)
    expect(adminTables).toEqual([])
    expect(sms).not.toHaveBeenCalled()
  })
  it('own business_id → reminder sent', async () => {
    const { POST } = await import('./remind/route')
    const res = await (POST as H)(post(OWN))
    expect(res.status).toBe(200)
    expect(sms).toHaveBeenCalledTimes(1)
  })
})
