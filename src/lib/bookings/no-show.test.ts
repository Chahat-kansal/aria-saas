import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
import { bookingStatus, noShowUpdate } from './no-show'

const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t) } }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({ ok: false }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async (id: string) => (id === 'P' ? 'Australia/Perth' : 'Australia/Melbourne') }))
import { GET } from '@/app/api/cron/booking-reminders/route'

const b = (id: string, date: string, time: string, more = {}) => ({ id, business_id: 'M', booking_date: date, booking_time: time, duration_minutes: 60, status: 'confirmed', source: 'website', ...more })
const run = async () => (await GET(new Request('http://x'))).json()
const shown = () => Object.fromEntries(h.db.tables.bookings.map(r => [r.id, bookingStatus(r)]))

afterEach(() => vi.useRealTimers())
beforeEach(() => {
  vi.useFakeTimers({ now: new Date('2026-12-23T03:00:00Z'), toFake: ['Date'] }) // 2:00 pm Melbourne, 11:00 am Perth
  h.db = schemaDb({ bookings: [
    b('done', '2026-12-23', '11:00:00'), b('later', '2026-12-23', '18:00:00'), b('justEnded', '2026-12-23', '12:45:00'),
    b('lastNight', '2026-12-22', '19:00:00'), b('tomorrow', '2026-12-24', '08:00:00'),
    b('perth', '2026-12-23', '10:00:00', { business_id: 'P' }),
    b('came', '2026-12-23', '09:00:00', { status: 'completed' }),
  ] })
})

describe('B19 — no-shows are saved, and only when the visit is over at the venue', () => {
  it('marks the ones that ended 30+ minutes ago on the venue\'s own clock', async () => {
    // MS-OFF-SWITCH: 'lastNight' used to be marked too. Nobody was marked as arrived on the 22nd, so that day says nothing about who came.
    expect((await run()).noShows).toBe(1)
    expect(shown()).toEqual({ done: 'no_show', lastNight: 'confirmed', later: 'confirmed', justEnded: 'confirmed', tomorrow: 'confirmed', perth: 'confirmed', came: 'completed' })
  })

  it('counts nothing when the database refuses the change', async () => {
    h.db.fail['bookings:update'] = 'refused'
    expect((await run()).noShows).toBe(0)
  })

  it('a real cancellation still reads as cancelled', () => {
    expect(bookingStatus({ status: 'cancelled', cancellation_reason: 'sick' })).toBe('cancelled')
    expect(bookingStatus(noShowUpdate())).toBe('no_show')
  })
})
