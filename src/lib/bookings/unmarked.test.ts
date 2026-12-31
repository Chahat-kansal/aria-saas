import { beforeEach, describe, expect, it, vi } from 'vitest'
/** MS-OFF-SWITCH — a guest is only written down as a no-show by Aria on a day the shop marked arrivals. Otherwise the owner is asked, one line, one tap. */
vi.mock('@/lib/supabase-admin', async () => ({ supabaseAdmin: (await import('@/lib/staff/team3-fake-db')).fakeDb }))
vi.mock('@/lib/supabase-server', async () => { const { fakeDb } = await import('@/lib/staff/team3-fake-db'); return { createServerSupabaseClient: () => fakeDb } })
vi.mock('@/lib/auth/get-bid', async () => { const { state } = await import('@/lib/staff/team3-fake-db'); return { getBid: async () => (state.user?.id === 'u-owner' ? 'b1' : null) } })
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
vi.mock('@/lib/auth/cron', () => ({ verifyCronAuth: () => null }))
vi.mock('@/lib/clicksend', () => ({ sendSMS: async () => ({ ok: false }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
import { reset, rowsOf, state } from '@/lib/staff/team3-fake-db'
import { GET as nightly } from '@/app/api/cron/booking-reminders/route'
import { POST } from '@/app/api/bookings/unmarked/route'
import { loadUnmarked } from './unmarked'
import { latestUnmarked } from './no-show'

const uid = (n: number) => `00000000-0000-4000-8000-0000000000${String(n).padStart(2, '0')}`, T = '2027-02-10'
const b = (n: number, booking_date: string, status = 'confirmed', x: object = {}) => ({ id: uid(n), business_id: 'b1', booking_date, booking_time: '19:00:00', duration_minutes: 60, customer_name: 'Guest ' + n, status, cancellation_reason: null, ...x })
const night = async () => { await nightly(new Request('http://t')) }, status = () => rowsOf('bookings').map(r => r.cancellation_reason === 'no_show' ? 'no_show' : r.status)
const answer = async (x: object) => { const r = await (POST as unknown as (r: Request) => Promise<Response>)(new Request('http://t', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(x) })); return { status: r.status, j: await r.json() as Record<string, unknown> } }
beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-02-10T01:00:00Z') }); vi.spyOn(console, 'error').mockImplementation(() => {}); reset({ bookings: [], businesses: [{ id: 'b1', user_id: 'u-owner', is_active: true }] }) })

describe('the nightly job', () => {
  it('marks nobody on a day with no arrival recorded, and marks the rest on a day with one', async () => {
    rowsOf('bookings').push(b(1, '2027-02-09'), b(2, '2027-02-09')); await night(); expect(status()).toEqual(['confirmed', 'confirmed'])
    rowsOf('bookings').push(b(3, '2027-02-09', 'completed')); await night(); expect(status()).toEqual(['no_show', 'no_show', 'completed'])
  })
  it('one shop’s arrival, or another day’s, says nothing about this one; a cancelled booking is not an arrival', async () => {
    rowsOf('bookings').push(b(1, '2027-02-09'), b(2, '2027-02-09', 'completed', { business_id: 'b2' }), b(3, '2027-02-08', 'completed'), b(4, '2027-02-09', 'cancelled')); await night(); expect(status()[0]).toBe('confirmed')
  })
  it('rewrites no past no-show', async () => { const old = b(1, '2027-02-09', 'cancelled', { cancellation_reason: 'no_show', cancelled_at: 'then' }); rowsOf('bookings').push(old); const was = JSON.stringify(old); await night(); expect(JSON.stringify(rowsOf('bookings')[0])).toBe(was) })
})
describe('the question', () => {
  it('is the latest unanswered day, never today, and not older than a week', async () => {
    rowsOf('bookings').push(b(1, '2027-02-09'), b(2, '2027-02-09'), b(3, '2027-02-07'), b(4, T), b(5, '2027-01-20')); expect(await loadUnmarked('b1', T)).toEqual({ day: '2027-02-09', bookings: [{ id: uid(1), name: 'Guest 1', time: '19:00' }, { id: uid(2), name: 'Guest 2', time: '19:00' }] })
    expect((await answer({ day: '2027-02-09', ids: [uid(1), uid(2)], came: true })).j).toEqual({ ok: true, changed: 2 }); expect((await loadUnmarked('b1', T))!.day).toBe('2027-02-07')
    expect((await answer({ day: '2027-02-07', ids: [uid(3)], came: false })).j).toMatchObject({ changed: 1 }); expect(status()).toEqual(['completed', 'completed', 'no_show', 'confirmed', 'confirmed']); expect(await loadUnmarked('b1', T)).toBeNull()
  })
  it('is not asked about a day the job looks after', () => { expect(latestUnmarked([b(1, '2027-02-09'), b(2, '2027-02-09', 'completed')], T)).toBeNull(); expect(latestUnmarked([b(1, T), b(2, '2027-02-11')], T)).toBeNull() })
  it('changes only what is still unmarked, on that day, at that shop, for its owner', async () => {
    rowsOf('bookings').push(b(1, '2027-02-09', 'cancelled'), b(2, '2027-02-08'), b(3, '2027-02-09', 'confirmed', { business_id: 'b2' })); const was = JSON.stringify(rowsOf('bookings'))
    expect((await answer({ day: '2027-02-09', ids: [uid(1), uid(2), uid(3)], came: true })).j).toMatchObject({ changed: 0 }); expect(JSON.stringify(rowsOf('bookings'))).toBe(was)
    state.user = { id: 'u-else' }; expect((await answer({ day: '2027-02-08', ids: [uid(2)], came: true })).status).toBeGreaterThanOrEqual(400); expect(JSON.stringify(rowsOf('bookings'))).toBe(was); expect((await answer({ day: 'x', ids: [], came: true })).status).toBeGreaterThanOrEqual(400)
  })
  it('a failed read is not "nothing to answer", and a failed save says so', async () => {
    rowsOf('bookings').push(b(1, '2027-02-09')); state.fail = (t, op) => (t === 'bookings' && op === 'select' ? 'down' : null); await expect(loadUnmarked('b1', T)).rejects.toThrow(/down/); state.fail = (t, op) => (t === 'bookings' && op === 'update' ? 'down' : null); expect((await answer({ day: '2027-02-09', ids: [uid(1)], came: true })).status).toBe(500); state.fail = null
  })
})
