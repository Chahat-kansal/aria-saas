import { beforeEach, describe, expect, it, vi } from 'vitest'
/** FEAT-186 (N4) — interviews and paid trials go to the phone's calendar at the venue's time, once both sides agree. */
const h = vi.hoisted(() => ({ doc: {} as unknown }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: {} }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/staff/hiring-store', () => ({ loadHiring: async () => h.doc }))
import { agreedMeetings, meetingIcsEvent } from './phone-data'
import { buildIcs } from '@/lib/phone/device-actions'

const app = (id: string, o: object) => ({ id, name: 'Priya Shah', job_id: 'j', phone: '0400 000 000', email: 'p@example.com', stage: 'interview', interview: { times: [], place: 'At the café', chosen: '2027-01-05T14:30' }, trial: null, notes: [{ at: '', text: 'private' }], ...o })
const doc = (...apps: Array<{ id: string }>) => ({ settings: {}, jobs: { j: { title: 'Barista' } }, apps: Object.fromEntries(apps.map(a => [a.id, a])) }) as never
const now = new Date('2026-12-24T00:00:00Z')
beforeEach(() => { h.doc = doc(app('app_one', {})) })

describe('agreed meetings', () => {
  it('2:30 pm in Melbourne in January is 03:30 UTC; a trial keeps its own length', () => {
    const [m] = agreedMeetings(doc(app('a', {})), 'Australia/Melbourne', now)
    expect(m).toMatchObject({ kind: 'interview', start: '2027-01-05T03:30:00.000Z', duration_min: 30, place: 'At the café', job: 'Barista' })
    const [t] = agreedMeetings(doc(app('b', { stage: 'trial', trial: { start: '2027-07-05T09:00', end: '2027-07-05T12:15', answer: 'yes', place: 'Kitchen' } })), 'Australia/Melbourne', now)
    expect(t).toMatchObject({ kind: 'trial', start: '2027-07-04T23:00:00.000Z', duration_min: 195 }) // winter: ten hours ahead, not eleven
  })
  it('no time picked, a trial not accepted, one already past, and one turned down are left out', () => {
    expect(agreedMeetings(doc(
      app('a', { interview: { times: ['2027-01-05T14:30'], place: '', chosen: null } }), app('b', { stage: 'trial', trial: { start: '2027-01-05T09:00', end: '2027-01-05T12:00', answer: null } }),
      app('c', { interview: { times: [], place: '', chosen: '2026-12-01T10:00' } }), app('d', { stage: 'not_going_ahead' }),
    ), 'Australia/Melbourne', now)).toEqual([])
  })
  it('the calendar entry says who, when and where, and carries no contact details or notes', async () => {
    const ics = buildIcs([(await meetingIcsEvent('b', 'app_one', now))!], now)
    expect(ics).toContain('SUMMARY:Interview: Priya Shah'); expect(ics).toContain('DTSTART:20270105T033000Z'); expect(ics).toContain('LOCATION:At the café')
    expect(ics).not.toMatch(/0400 000|example\.com|private/)
    expect(await meetingIcsEvent('b', 'someone_else', now)).toBeNull()
  })
})

const g = vi.hoisted(() => ({ role: null as unknown }))
vi.mock('@/lib/access/membership', () => ({ resolveMembership: async () => g.role }))
vi.mock('@/lib/owner-app/owner-route', () => ({ ownerRouteContext: async (id: string) => ({ ok: true, userId: 'u', businessId: id }) }))
vi.mock('@/lib/api/with-error-capture', () => ({ withErrorCapture: (_n: string, f: unknown) => f }))
describe('who may read an applicant’s time', () => {
  it('a cashier’s login is refused; an owner or manager gets the calendar file', async () => {
    const { GET } = await import('@/app/api/owner/calendar/route')
    const call = () => (GET as (r: Request) => Promise<Response>)(new Request('http://x/api/owner/calendar?business_id=b&app=app_one'))
    g.role = null; expect((await call()).status).toBe(403)
    g.role = { role: 'manager' }; const r = await call(); expect(r.status).toBe(200); expect(await r.text()).toContain('Interview: Priya Shah')
  })
})
