/** MS-GROW 4 — V8: a booking by chat or phone is looked up, read back, and made only on a plain yes, by the booking page's own rules. */
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { schemaDb, type SchemaDb } from '@/lib/testing/schema-db'
import type { InboxMessage } from '@/lib/inbox/types'
const h = vi.hoisted(() => ({ db: null as unknown as SchemaDb, rpc: [] as Array<Record<string, unknown>>, dep: null as unknown, asked: [] as unknown[], allow: true, lost: false }))
vi.mock('@/lib/supabase-admin', () => ({ supabaseAdmin: { from: (t: string) => h.db.from(t), rpc: async (_n: string, p: Record<string, unknown>) => { h.rpc.push(p); return { data: h.lost ? null : { id: 'bk1', booking_token: 'tok' }, error: null } } } }))
vi.mock('@/lib/security/rate-limit', () => ({ rateLimit: async () => ({ allowed: h.allow }) }))
vi.mock('@/lib/bookings/deposit-pay', () => ({ depositFor: async () => h.dep, askFor: async (...a: unknown[]) => { h.asked.push(a); return { url: 'https://pay/x' } } }))
vi.mock('@/lib/bookings/deposit-store', () => ({ endHolds: async () => {}, holdEnded: () => false }))
vi.mock('@/lib/booking/guest-email', () => ({ sendConfirmationEmail: async () => true }))
import { hear, EMPTY, isYes, readDate, readName, readParty, readPhone, readTime, wantsBooking } from './spoken-booking'
import { takeBooking } from './take-booking'
import { takesTalk, talkTurn } from './talk'

const B = '11111111-1111-4111-8111-111111111111', NOW = new Date('2027-01-05T01:00:00Z') /* Tuesday noon */, shop = { id: B, name: 'Sip', slug: 'sip', booking_link_slug: null, timezone: 'Australia/Melbourne' }
let thread: InboxMessage[]
const say = async (message: string, o: { by?: 'web' | 'phone'; calling?: string } = {}) => {
  const r = await talkTurn({ shop, message, thread, by: o.by ?? 'web', calling: o.calling, who: 'v', now: NOW })
  thread.push({ role: 'user', content: message, timestamp: '', by: 'customer' }, { role: 'assistant', content: r?.reply ?? 'model', timestamp: '', by: 'aria', ...(r ? { booking: r.talk } : {}) })
  return r
}
beforeEach(() => { thread = []; Object.assign(h, { rpc: [], dep: null, asked: [], allow: true, lost: false }); h.db = schemaDb({
  businesses: [{ id: B, name: 'Sip', slug: 'sip', is_active: true, bookings_enabled: true, timezone: 'Australia/Melbourne', booking_table_mode: 'auto' }],
  booking_availability: [0, 1, 2, 3, 4, 5, 6].map(d => ({ business_id: B, day_of_week: d, start_time: '09:00', end_time: '21:00', buffer_minutes: 0, is_available: d !== 1 })),
  pos_tables: [{ id: 't1', business_id: B, name: '1', seats: 4, archived_at: null, element_type: 'table' }], bookings: [], business_hours: [], booking_services: [], activity_log: [],
}) })

describe('what was said', () => {
  it('days', () => {
    const t = '2027-01-05'; for (const [s, d] of [['tonight', t], ['tomorrow at 7', '2027-01-06'], ['this Friday', '2027-01-08'], ['next tuesday', '2027-01-12'], ['tuesday', t], ['the 8th of January', '2027-01-08'], ['January 8th', '2027-01-08'], ['8/1', '2027-01-08'], ['3 jan', '2028-01-03'], ['on the 3rd', '2027-02-03'], ['2027-02-30', null], ['a table for 4', null], ['7 pm', null]] as const) expect(readDate(s, t), s).toBe(d)
  })
  it('times', () => { for (const [s, d] of [['7pm', '19:00'], ['7.30 pm', '19:30'], ['at 7', '19:00'], ['half past seven', '19:30'], ['quarter to one', '12:45'], ['19:15', '19:15'], ['9 a.m.', '09:00'], ['12 am', '00:00'], ['midday', '12:00'], ["six o'clock", '18:00'], ['for 4 people', null], ['25:00', null], ['seven thirty pm', '19:30']] as const) expect(readTime(s), s).toBe(d); expect(readTime('7', true)).toBe('19:00') })
  it('people, and a time is never taken for a number of people', () => { for (const [s, n] of [['table for two', 2], ['party of 12', 12], ['there are 5 of us', 5], ['for 7pm', null], ['for 7:30', null], ['for 30 minutes', null], ['just me', 1], ['for 8 january', null], ['for 99', null]] as const) expect(readParty(s), s).toBe(n); expect(readParty('4', true)).toBe(4) })
  it('a name and a phone', () => { expect(readName('my name is ana lopez and my number')).toBe('Ana Lopez'); expect(readName('Ana, 0412 345 678', true)).toBe('Ana'); expect(readName("I'm looking for a table")).toBeNull(); expect(readName('yes', true)).toBeNull(); expect(readPhone('0412 345 678')).toBe('0412345678'); expect(readPhone('for 4 at 7')).toBeNull() })
  it('a phone number is not read as a time or a day', () => expect(hear({ ...EMPTY, asked: 'phone' }, '03 9123 4567', { today: '2027-01-05', services: [], calling: null }).talk).toMatchObject({ phone: '0391234567', date: null, time: null, party: null }))
  it('a day written in numbers is not a phone number, also beside one', () => { const a = { today: '2027-01-05', services: [], calling: null }; expect(hear(EMPTY, 'a table for 2 on 2027-01-08 at 6 pm', a).talk).toMatchObject({ date: '2027-01-08', time: '18:00', party: 2, phone: null }); expect(hear(EMPTY, '2027-01-08 at 6 pm, 0412 345 678', a).talk).toMatchObject({ date: '2027-01-08', time: '18:00', phone: '0412345678' }) })
  it('only a plain yes is a yes', () => { for (const s of ['yes', 'Yep, book it', 'ok', "that's right"]) expect(isYes(s), s).toBe(true); for (const s of ['yes but make it 8', 'ok wait', 'yes?', 'no', 'is that okay', 'okay if it is outside', 'yesterday']) expect(isYes(s), s).toBe(false) })
  it('wants a booking; not to cancel one, and not a book', () => { for (const s of ['book a table', 'is there a table free tonight', 'can I make a reservation']) expect(wantsBooking(s), s).toBe(true); for (const s of ['cancel my booking', 'do you sell tables', 'what time do you open', 'is the book in stock']) expect(wantsBooking(s), s).toBe(false) })
})
describe('the conversation', () => {
  it('asks for what is missing, reads it all back, and books on yes through the booking engine', async () => {
    expect((await say('Can I book a table for 4 on Friday at 7?'))?.reply).toBe('What name should I put it under?'); expect((await say('Ana'))?.reply).toMatch(/phone number/); expect(h.rpc).toEqual([])
    expect((await say('0412 345 678'))?.reply).toBe('To check: a table for 4 on Friday 8 January at 7:00 pm. Name: Ana. Phone: 0412 345 678. Shall I book it? Say yes to book, or tell me what to change.'); expect(h.rpc).toEqual([])
    const r = await say('Yes please'); expect(r).toMatchObject({ talk: null, booked: { id: 'bk1', name: 'Ana', paid: true } }); expect(r!.reply).toContain('Booked: a table for 4 on Friday 8 January at 7:00 pm, under Ana. To change or cancel it: https://www.ariaos.site/book/sip/manage?token=tok')
    expect(h.rpc).toMatchObject([{ p_business_id: B, p_party_size: 4, p_booking_date: '2027-01-08', p_booking_time: '19:00', p_customer_name: 'Ana', p_customer_phone: '0412345678', p_source: 'website' }])
  })
  const ready = async () => { await say('book a table for 4 on friday at 7pm, my name is Ana, 0412 345 678') }
  it('a change after the read-back is read back again, not booked', async () => { await ready(); expect((await say('yes but make it 8 pm'))?.reply).toMatch(/^To check: .*8:00 pm/); expect(h.rpc).toEqual([]); expect((await say('no'))?.reply).toMatch(/Nothing is booked yet/); expect(await say('yes')).not.toHaveProperty('booked'); expect(h.rpc).toEqual([]) })
  it('a yes to something else in between books nothing', async () => { await ready(); expect(await say('is there parking?')).toBeNull(); const r = await say('yes'); expect(r?.booked).toBeUndefined(); expect(h.rpc).toEqual([]) })
  it('never mind ends it', async () => { await ready(); expect(await say('never mind')).toEqual({ reply: 'Okay, nothing is booked.', talk: null }); expect(await say('yes')).toBeNull(); expect(h.rpc).toEqual([]) })
  it('taken: offers what is free; a day with no bookings: asks for another', async () => {
    h.db.tables.bookings = [{ id: 'x1', customer_name: 'Zed', business_id: B, booking_date: '2027-01-08', booking_time: '19:00', duration_minutes: 60, table_id: 't1', status: 'confirmed' }]
    expect((await say('a table for 4 on friday at 7pm'))?.reply).toMatch(/no table for 4 at 7:00 pm on Friday 8 January\. There is .*6:00 pm/); expect((await say('6pm'))?.reply).toMatch(/What name/)
    thread = []; expect((await say('table for 2 on monday 11 january'))?.reply).toMatch(/not taking bookings on Monday 11 January/); thread = []; expect((await say('table for 9 tomorrow'))?.reply).toMatch(/no table for 9 left/)
  })
  it('"at 9" in a place that shuts at 9 pm is the morning, and the read-back says so', async () => { await say('book a table for 2 on friday at 9'); expect(thread.at(-1)!.booking).toMatchObject({ time: '09:00' }) })
  it('someone took it in the meantime, or too many tries: says nothing is booked', async () => { await ready(); h.lost = true; expect((await say('yes'))?.reply).toMatch(/just taken.*Nothing is booked/); h.lost = false; thread = []; h.rpc = []; await ready(); h.allow = false; expect((await say('yes'))?.reply).toMatch(/not booked/); expect(h.rpc).toEqual([]) })
  it('a deposit: agreed to by its amount, held until it is paid; never over the phone', async () => {
    h.dep = { cents: 2000, rule: 'It goes back if you cancel a day ahead.', refund_hours: 24 }; await ready(); expect(thread.at(-1)!.content).toContain('It needs a deposit of A$20.00. It goes back if you cancel a day ahead.')
    expect(await say('yes')).toMatchObject({ reply: expect.stringMatching(/booked once the deposit is paid here: https:\/\/pay\/x/), booked: { paid: false } }); thread = []; h.rpc = []
    expect((await say('book a table for 4 on friday at 7pm, my name is Ana, 0412 345 678', { by: 'phone' }))?.reply).toMatch(/cannot take over the phone, so nothing is booked/); expect(h.rpc).toEqual([])
  })
  it('a deposit that changed after the read-back is read again before anything is booked', async () => { await ready(); h.dep = { cents: 3000, rule: 'R.', refund_hours: 24 }; expect((await say('yes'))?.reply).toMatch(/now needs a deposit of A\$30\.00/); expect(h.rpc).toEqual([]) })
  it('on the phone it can use the number they ring from, and says so without reading it out', async () => {
    const p = { by: 'phone' as const, calling: '+61412345678' }; await say('book a table for 2 tomorrow at 6 pm under Ben', p); expect(thread.at(-1)!.content).toMatch(/number you are calling from/); expect((await say('yes', p))?.reply).toMatch(/Phone: the number you are calling from/); expect((await say('yes', p))?.reply).toMatch(/^Booked/); expect(h.rpc).toMatchObject([{ p_source: 'phone', p_customer_phone: '+61412345678' }])
  })
  it('what was agreed comes only from the stored thread; a person’s reply is not a read-back', async () => { await ready(); thread.push({ role: 'assistant', content: 'Hi, Sam here', timestamp: '', by: 'staff' as never }); expect((await say('yes'))?.booked).toBeUndefined(); expect(h.rpc).toEqual([]) })
  it('a shop with services asks which one, unless they asked for a table', async () => {
    h.db.tables.booking_services = ['Haircut', 'Colour'].map((name, i) => ({ id: 'sv' + i, business_id: B, name, duration_minutes: 30, is_active: true })); expect((await say('I want to make a booking for friday at 3pm'))?.reply).toBe('What would you like to book: Colour or Haircut?'.replace('Colour or Haircut', 'Haircut or Colour')); expect((await say('a haircut'))?.reply).toBe('How many people?')
    await say('just me, my name is Ana'); await say('0412 345 678'); expect(thread.at(-1)!.content).toMatch(/^To check: Haircut for 1 on/); await say('yes'); expect(h.rpc).toMatchObject([{ p_service_id: 'sv0', p_duration_minutes: 30 }]); thread = []; expect((await say('a table for 2 on friday at 7pm'))?.reply).toMatch(/What name/)
  })
  it('the booking step itself refuses a time that is taken, shut or past, whoever asks', async () => {
    vi.useFakeTimers({ now: NOW, toFake: ['Date'] }); h.db.tables.bookings = [{ id: 'x1', customer_name: 'Zed', business_id: B, booking_date: '2027-01-08', booking_time: '19:00', duration_minutes: 60, table_id: 't1', status: 'confirmed' }]
    const t = (booking_date: string, booking_time: string) => takeBooking({ business_id: B, customer_name: 'Ana', booking_date, booking_time, party_size: 2 }, 'phone'); for (const [d, x] of [['2027-01-08', '19:00'], ['2027-01-11', '12:00'], ['2027-01-04', '12:00'], ['2027-01-08', '23:00']]) expect(await t(d, x), d + x).toMatchObject({ ok: false, status: 409 }); expect(h.rpc).toEqual([]); expect((await t('2027-01-08', '12:00')).ok).toBe(true); vi.useRealTimers()
  })
  it('a shop with no booking hours is left to its old way', async () => { expect(await takesTalk(B)).toBe(true); h.db.tables.booking_availability = []; expect(await takesTalk(B)).toBe(false) })
})
