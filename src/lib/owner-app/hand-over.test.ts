/** M276 — the hand-over for a day the owner cannot come in. MUTATION CHECKS: docs/aria/RUN-MS-FOOD.md. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { memoryDb, type MemoryDb } from '@/lib/aria/test-fakes/memory-db'

const u = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const h = vi.hoisted(() => ({ db: null as unknown as MemoryDb, user: '' as string, days: null as unknown, pushed: [] as unknown[] }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.client.from(t), rpc: (f: string, a: Record<string, unknown>) => h.db.client.rpc(f, a) } }))
vi.mock('@/lib/supabase-server', () => ({ createServerSupabaseClient: () => ({ auth: { getUser: async () => ({ data: { user: h.user ? { id: h.user } : null } }) } }) }))
vi.mock('@/lib/aria/business-timezone', () => ({ resolveBusinessTimezone: async () => 'Australia/Melbourne' }))
vi.mock('@/lib/staff/rostered', () => ({ loadTeamDays: async () => { if (!h.days) throw new Error('down'); return h.days } }))
vi.mock('./phone-data', () => ({ loadPhoneActions: async () => ({ late_staff: [], deliveries: [], meetings: [], rostered_today: 0 }) }))
vi.mock('@/lib/staff/staff-push', () => ({ pushToStaff: async (...a: unknown[]) => { h.pushed.push(a); return 1 } }))
import { GET, POST } from '@/app/api/owner/hand-over/route'
import { makeHandOver, privateIn } from './hand-over'

const NOW = new Date('2027-03-09T22:00:00Z') // 10 March, 9 am in Melbourne
const shift = (o: object) => ({ published: true, staff_name: 'Ana Ruiz', start_time: '2027-03-10T07:00:00', end_time: '2027-03-10T15:00:00', role: 'Barista', ...o })
const B1 = u(1), OWNER = u(2), SAM = u(3), KIM = u(4)
beforeEach(() => {
  h.user = OWNER; h.pushed = []
  h.days = { shifts: [shift({}), shift({ staff_name: 'Lee Wu', absent: { reason: 'migraine' } }), shift({ staff_name: 'Not Out', published: false })], open: [], removed: [], publishedWeeks: new Set() }
  h.db = memoryDb({
    businesses: [{ id: B1, user_id: OWNER, name: 'Sip', owner_name: 'Jo Bell', owner_phone: '0400 000 001', phone: null }],
    staff_members: [{ id: u(9), business_id: B1, user_id: OWNER, first_name: 'Jo', last_name: 'Bell', status: 'active' }, { id: SAM, business_id: B1, user_id: u(30), first_name: 'Sam', last_name: 'Lee', status: 'active', portal_enabled: true, hourly_rate: 31.5, bank_bsb: '063-000', custom_fields: { hr: { permissions: ['approve_leave'] } } }, { id: KIM, business_id: B1, user_id: null, first_name: 'Kim', last_name: 'Oh', status: 'active', portal_enabled: false }],
    bookings: [{ id: u(40), business_id: B1, booking_date: '2027-03-10', booking_time: '12:30:00', customer_name: 'Pat', party_size: 4, status: 'confirmed', notes: 'severe nut allergy' }, { id: u(41), business_id: B1, booking_date: '2027-03-10', booking_time: '13:00:00', customer_name: 'Gone', status: 'cancelled' }],
    pos_purchase_orders: [{ id: u(50), business_id: B1, supplier_id: u(51), order_number: 'PO-7', expected_date: '2027-03-10', status: 'sent' }, { id: u(52), business_id: B1, supplier_id: u(51), expected_date: '2027-03-10', status: 'received' }], pos_suppliers: [{ id: u(51), business_id: B1, name: 'Milk Co', phone: '03 9000 0000' }],
    supplier_invoices: [{ id: u(60), business_id: B1, supplier_name: 'Bean Co', total: 120, due_date: '2027-03-12', status: 'open' }, { id: u(61), business_id: B1, supplier_name: 'Far Off', total: 9, due_date: '2027-04-30', status: 'open' }], aria_autopilot_actions: [{ id: u(70), business_id: B1, status: 'pending', title: 'Raise Sam’s pay' }], pos_online_orders: [], staff_messages: [],
  })
})
describe('what is in it', () => {
  it('who is on, bookings, deliveries, bills and who to call', async () => {
    const { body, people } = await makeHandOver(B1, OWNER, NOW)
    for (const w of ['Wednesday 10 March', 'Ana Ruiz, 7 am to 3 pm, Barista', '12:30 pm, Pat, 4 people', 'Milk Co, order PO-7', 'Bean Co, A$120.00, due Fri', 'Lee Wu cannot do', '1 decision waits', 'Jo Bell: 0400 000 001', 'Milk Co (delivery today): 03 9000 0000']) expect(body).toContain(w)
    expect(people.map(p => [p.name, p.app, p.may])).toEqual([['Kim Oh', false, []], ['Sam Lee', true, ['Approve leave']]])
  })
  it('no reason for being away, no pay, no bank, no booking notes, nothing not published', async () => { const { body } = await makeHandOver(B1, OWNER, NOW); expect(body).not.toMatch(/sick|migraine|allergy|31\.5|063|Raise|Not Out|Gone|Far Off/i); expect(privateIn(body)).toBeNull() })
  it('a part that cannot be read says so, and the rest is still there', async () => { h.days = null; vi.spyOn(console, 'error').mockImplementation(() => {}); const { body } = await makeHandOver(B1, OWNER, NOW); expect(body).toContain('ON TODAY\n- This could not be read'); expect(body).toContain('Milk Co') })
})
describe('sending', () => {
  const get = () => GET(new Request('http://x/?business_id=' + B1)), send = (o: object) => POST(new Request('http://x', { method: 'POST', body: JSON.stringify({ business_id: B1, id: u(99), to: SAM, body: 'Look after it.', ...o }) }))
  const may = async (i = 1) => ((await (await get()).json()) as { people: Array<{ may_text: string }> }).people[i].may_text
  it('looking sends nothing; sending is exactly what was on screen, to one person, once', async () => {
    const m = await may(); expect(h.db.tables.staff_messages).toEqual([])
    expect((await send({ may: m })).status).toBe(201); expect((await (await send({ may: m })).json()).already).toBe(true)
    expect(h.db.tables.staff_messages.map(x => [x.recipient_id, x.is_broadcast, x.body])).toEqual([[SAM, false, 'Look after it.\n\n' + m]]); expect(h.pushed).toHaveLength(1)
  })
  it('gives no permission, and will not say one that is not there', async () => {
    const before = JSON.stringify(h.db.tables.staff_members), m = await may(); expect(m).toContain('Approve leave'); expect((await send({ may: m.replace('Approve leave', 'Run pay') })).status).toBe(409); await send({ may: m }); expect(JSON.stringify(h.db.tables.staff_members)).toBe(before)
  })
  it('bank or pay details typed in are stopped; a phone number is not', async () => { const m = await may(); expect((await send({ may: m, body: 'Pay Bean Co BSB 063-000' })).status).toBe(400); expect(privateIn('063-000 12345678')).toContain('bank'); expect(privateIn('call 0400-000-001 or 03 9000 0000')).toBeNull(); expect(h.db.tables.staff_messages).toEqual([]) })
  it('only the owner; and only to somebody with the staff app', async () => { const m = await may(0); expect((await send({ to: KIM, may: m })).status).toBe(400); h.user = u(30); expect([(await get()).status, (await send({ may: m })).status]).toEqual([403, 403]); h.user = ''; expect((await get()).status).toBe(401) })
})
