/** V8 — one turn of booking by talking: the reads and the booking itself. What is known so far is kept on the shop's own stored thread, never taken from the browser. Server only. */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { rateLimit } from '@/lib/security/rate-limit'
import { businessToday } from '@/lib/date-au'
import { depositFor } from '@/lib/bookings/deposit-pay'
import { amount } from '@/lib/bookings/deposit-rules'
import { askTable } from '@/lib/public/answers-store'
import { PUBLIC_ORIGIN } from '@/lib/public/site-url'
import type { InboxMessage } from '@/lib/inbox/types'
import { bookingWords, EMPTY, hear, isNo, isStop, isYes, needs, question, readBack, readPhone, readTime, wantsBooking, type Around, type Talk } from './spoken-booking'
import { takeBooking } from './take-booking'

export interface TalkShop { id: string; name: string; slug: string; booking_link_slug: string | null; timezone: string | null }
export interface Turn { reply: string; /** Kept for the next turn. null = over. */ talk: Talk | null; booked?: { id: string; name: string; phone: string; date: string; time: string; party: number; paid: boolean } }

/** Has the owner set the booking page up? If not, this stays out of the way. */
export async function takesTalk(businessId: string): Promise<boolean> {
  const { data, error } = await supabaseAdmin.from('booking_availability').select('day_of_week').eq('business_id', businessId).eq('is_available', true).limit(1)
  if (error) console.error('[booking talk] booking hours not read:', error.message)
  return !!data?.length
}
/** The last three things Aria said are looked through, so a question in the middle does not lose the booking. A yes counts only straight after the read-back. */
export function talkSoFar(thread: InboxMessage[]): { talk: Talk | null; fresh: boolean } {
  const said = thread.filter(m => m.role === 'assistant'), last = said.slice(-3).reverse(), i = last.findIndex(m => m.booking !== undefined)
  return { talk: i < 0 ? null : last[i].booking ?? null, fresh: i === 0 && last[0].by === 'aria' }
}

export async function talkTurn(o: { shop: TalkShop; message: string; thread: InboxMessage[]; by: 'web' | 'phone'; calling?: string | null; who: string; now?: Date }): Promise<Turn | null> {
  const said = o.message.slice(0, 500), now = o.now ?? new Date(), { talk: had, fresh } = talkSoFar(o.thread)
  if (!had && !wantsBooking(said)) return null
  if (had && isStop(said)) return { reply: 'Okay, nothing is booked.', talk: null }
  const svc = await supabaseAdmin.from('booking_services').select('id, name').eq('business_id', o.shop.id).eq('is_active', true).order('name').limit(20)
  if (svc.error) { console.error('[booking talk] services not read:', svc.error.message); return { reply: 'I could not check bookings just now, so nothing is booked. Please try again soon, or ask the shop.', talk: null } }
  const a: Around = { today: businessToday(o.shop.timezone, now), services: (svc.data ?? []) as Around['services'], calling: o.by === 'phone' ? readPhone(o.calling ?? '') : null }
  const h = hear(had ?? { ...EMPTY }, said, a); let t = h.talk
  if (a.services.length === 1) t.service = a.services[0].id

  if (had?.asked === 'yes' && fresh && !h.changed) {
    if (isYes(said)) return book(o, had, a)
    if (isNo(said)) return { reply: 'Nothing is booked yet. What should I change?', talk: { ...had, asked: null } }
  }
  if (had && !h.changed && !wantsBooking(said)) {
    // Something else was asked in the middle: let it be answered.
    if (!fresh || said.includes('?')) return null
    const q = had.asked === 'yes' ? 'yes' : needs(had, a)
    return { reply: 'Sorry, I did not get that. ' + (q === 'yes' ? 'Say yes to book, or tell me what to change.' : q ? question(q, a) : ''), talk: had }
  }
  const unit = a.services.length ? 'time' : 'table'
  if (t.date && t.party && !(a.services.length > 1 && !t.service)) {
    if (t.date < a.today) return { reply: 'That day has passed. What day would you like?', talk: { ...t, date: null, asked: 'date' } }
    const look = (time: string | null) => askTable(o.shop.id, { date: t.date!, time, party: t.party!, serviceId: t.service, what: unit }, now)
    let free = await look(t.time)
    // "At 9" was taken as the evening. If only the morning is free, it was the morning; the read-back says so.
    if (free.state === 'taken' && t.time && t.time >= '13:00' && readTime(said, had?.asked === 'time') && !/pm|p\.m|night|evening|arvo|afternoon|\d:\d/i.test(said)) { const early = String(Number(t.time.slice(0, 2)) - 12).padStart(2, '0') + t.time.slice(2), b = await look(early); if (b.state === 'free') { t = { ...t, time: early }; free = b } }
    if (free.state === 'ask') return { reply: free.says + ' Nothing is booked.', talk: null }
    if (free.state === 'shut' || (free.state === 'taken' && !free.near.length)) return { reply: free.says, talk: { ...t, date: null, asked: 'date' } }
    if (free.state === 'taken') return { reply: free.says, talk: { ...t, time: null, asked: 'time' } }
    if (!t.time) return { reply: free.says, talk: { ...t, asked: 'time' } }
  }
  const n = needs(t, a)
  if (n) return { reply: question(n, a), talk: { ...t, asked: n } }
  const dep = await depositFor(o.shop.id, t.party!, o.shop.name)
  if (dep && o.by === 'phone') return { reply: `That booking needs a deposit of ${amount(dep.cents)}, which I cannot take over the phone, so nothing is booked. You can book it on our booking page, or ask the shop.`, talk: null }
  return { reply: readBack(t, a, dep ? `It needs a deposit of ${amount(dep.cents)}. ${dep.rule}` : undefined), talk: { ...t, asked: 'yes', deposit: dep?.cents ?? null } }
}

async function book(o: Parameters<typeof talkTurn>[0], t: Talk, a: Around): Promise<Turn> {
  // The same limit as the booking page: five in fifteen minutes.
  const rl = await rateLimit(`public-booking:${o.who}:${o.shop.id}`, 5, 900, { failClosed: false })
  if (!rl.allowed) return { reply: 'That is a lot of bookings in a short time, so this one is not booked. Please ask the shop.', talk: null }
  const r = await takeBooking({ business_id: o.shop.id, service_id: t.service, customer_name: t.name, customer_phone: t.phone, booking_date: t.date, booking_time: t.time, party_size: t.party, deposit_cents: t.deposit, notes: o.by === 'phone' ? 'Booked by phone with Aria' : 'Booked in the website chat' }, o.by === 'phone' ? 'phone' : 'website')
  if (!r.ok) {
    if (r.deposit && o.by === 'web') return { reply: readBack(t, a, `It now needs a deposit of ${amount(r.deposit.cents)}. ${r.deposit.rule}`), talk: { ...t, asked: 'yes', deposit: r.deposit.cents } }
    if (r.status >= 500) { console.error('[booking talk] not booked:', r.error); return { reply: 'I could not save that, so nothing is booked. Please try again soon, or ask the shop.', talk: null } }
    return { reply: `${r.error} Nothing is booked yet. What time would you like instead?`, talk: { ...t, time: null, asked: 'time' } }
  }
  const words = bookingWords(t, a), booked = { id: String(r.booking.id), name: t.name!, phone: t.phone!, date: t.date!, time: t.time!, party: t.party!, paid: !r.pay_url }
  if (r.pay_url) return { reply: `Held for you: ${words}. It is booked once the deposit is paid here: ${r.pay_url}`, talk: null, booked }
  const token = r.booking.booking_token ? String(r.booking.booking_token) : null
  return { reply: `Booked: ${words}, under ${t.name}.${o.by === 'web' && token ? ` To change or cancel it: ${PUBLIC_ORIGIN}/book/${o.shop.booking_link_slug ?? o.shop.slug}/manage?token=${token}` : ' To change it, ring the shop.'}`, talk: null, booked }
}
