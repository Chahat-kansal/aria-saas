import { supabaseAdmin } from '@/lib/supabase-admin'
import { allRows } from '@/lib/pos/read-all'
import { addDaysYmd, businessNow } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { getRevenueForRange } from '@/lib/aria/revenue-snapshot'
import { loadTeamDays } from '@/lib/staff/rostered'
import { isDietarySafetyQuestion } from '@/lib/aria/public-chat-guard'

/**
 * M248 — WHEN TODAY'S AI LIMIT IS REACHED, THE RECORDS STILL ANSWER.
 *
 * No model is called here. Code picks the subject and the days out of the question, reads the shop's own records
 * with the readers the rest of Aria uses, and writes the figures down. What it cannot make out it does not guess:
 * it says which questions it can take, and gives today. A record that cannot be read is said, never shown as none.
 */
export type Topic = 'sales' | 'stock' | 'roster' | 'bookings'
export interface Days { from: string; to: string; says: string }
const TOPICS: Array<[Topic, RegExp]> = [
  ['bookings', /\b(bookings?|reservations?|booked|tables? (for|at)|appointments?|guests? (coming|due))\b/i],
  ['roster', /\b(roster(ed)?|shifts?|who('?s| is| are)? (on|in|working)|working (today|tomorrow|tonight)|staff(ed)? (on|today|tomorrow))\b/i],
  ['stock', /\b(stock|inventory|running (low|out)|low on|reorder|how (many|much) .{1,40} (left|do (we|i) have|have (we|i) got)|left in|on hand)\b/i],
  ['sales', /\b(sales?|sold|takings?|revenue|turnover|take|took|taken|made|earn(ed|t)?|busy|how (did|are|is) (we|i|it|today|business))\b/i],
]
export const topicsOf = (q: string): Topic[] => TOPICS.filter(([, re]) => re.test(q)).map(([t]) => t)

const dm = (d: string) => `${Number(d.slice(8))}/${Number(d.slice(5, 7))}`
/** The days a question is about. Pure: today and the Monday of its week are handed in. */
export function daysAsked(q: string, today: string, monday: string, ahead: boolean): Days {
  const one = (d: string, w: string): Days => ({ from: d, to: d, says: `${w}, ${dm(d)}` }), span = (from: string, to: string, w: string): Days => ({ from, to, says: `${w}, ${dm(from)} to ${dm(to)}` })
  if (/\byesterday\b/i.test(q)) return one(addDaysYmd(today, -1), 'yesterday')
  if (/\btomorrow\b/i.test(q)) return one(addDaysYmd(today, 1), 'tomorrow')
  if (/\blast week\b/i.test(q)) return span(addDaysYmd(monday, -7), addDaysYmd(monday, -1), 'last week')
  if (/\bnext week\b/i.test(q)) return span(addDaysYmd(monday, 7), addDaysYmd(monday, 13), 'next week')
  if (/\bthis week\b/i.test(q)) return ahead ? span(today, addDaysYmd(monday, 6), 'the rest of this week') : span(monday, today, 'this week so far')
  if (/\bthis month\b/i.test(q) && !ahead) return span(today.slice(0, 7) + '-01', today, 'this month so far')
  return one(today, 'today')
}
const clock = (t: string) => { const h = Number(t.slice(0, 2)), m = t.slice(3, 5); return `${h % 12 || 12}${m === '00' ? '' : ':' + m} ${h < 12 ? 'am' : 'pm'}` }
const money = (n: number) => '$' + (Number(n) || 0).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const more = (all: number, shown: number) => (all > shown ? [`- and ${all - shown} more`] : [])
const SHOW = 12

async function sales(bid: string, d: Days, tz: string): Promise<string> {
  const r = await getRevenueForRange(bid, d.from, d.to, tz)
  return r.transaction_count ? `**Sales ${d.says}:** ${money(r.revenue)} from ${r.transaction_count} ${r.transaction_count === 1 ? 'sale' : 'sales'}. That is ${money(r.revenue / r.transaction_count)} a sale.` : `**Sales ${d.says}:** no completed sales recorded.`
}
async function stock(bid: string, q: string): Promise<string> {
  const { data, error } = await allRows<{ id: string; name: string | null; stock_quantity: number | null; reorder_point: number | null }>(supabaseAdmin.from('pos_products').select('id, name, stock_quantity, reorder_point')
    .eq('business_id', bid).eq('is_active', true).eq('track_stock', true).not('track_inventory', 'is', false).is('deleted_at', null).order('id'))
  if (error) throw new Error(error.message)
  const rows = data ?? [], asked = ' ' + q.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ') + ' '
  const named = rows.filter(r => { const n = String(r.name ?? '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim(); return n.length > 2 && (asked.includes(' ' + n + ' ') || asked.includes(' ' + n + 's ')) })
  const line = (r: (typeof rows)[number]) => `- ${r.name}: ${r.stock_quantity === null ? 'not counted' : r.stock_quantity + ' on hand'}${r.reorder_point ? `, reorder at ${r.reorder_point}` : ''}`
  if (named.length) return ['**Stock:**', ...named.slice(0, SHOW).map(line), ...more(named.length, SHOW)].join('\n')
  const low = rows.filter(r => r.stock_quantity !== null && Number(r.stock_quantity) <= Number(r.reorder_point ?? 0)).sort((a, b) => Number(a.stock_quantity) - Number(b.stock_quantity))
  if (!rows.length) return '**Stock:** no items are being counted.'
  return low.length ? [`**Stock at or under its reorder point, ${low.length}:**`, ...low.slice(0, SHOW).map(line), ...more(low.length, SHOW)].join('\n') : `**Stock:** none of your ${rows.length} counted items is at or under its reorder point.`
}
async function roster(bid: string, d: Days, tz: string): Promise<string> {
  const t = await loadTeamDays(bid, d.from, d.to, tz), on = t.shifts.filter(s => s.published && !s.declined_at).sort((a, b) => a.start_time.localeCompare(b.start_time))
  if (!on.length) return `**Roster ${d.says}:** no published shifts.`
  const day = (iso: string) => (d.from === d.to ? '' : dm(iso.slice(0, 10)) + ' ')
  return [`**Roster ${d.says}, ${on.length} ${on.length === 1 ? 'shift' : 'shifts'}:**`, ...on.slice(0, 20).map(s => `- ${day(s.start_time)}${s.staff_name}, ${clock(s.start_time.slice(11, 16))} to ${clock(s.end_time.slice(11, 16))}${s.role ? ', ' + s.role : ''}`), ...more(on.length, 20)].join('\n')
}
async function bookings(bid: string, d: Days): Promise<string> {
  const { data, error } = await supabaseAdmin.from('bookings').select('id, customer_name, visitor_name, booking_date, booking_time, party_size, service, status').eq('business_id', bid).gte('booking_date', d.from).lte('booking_date', d.to).in('status', ['pending', 'confirmed', 'completed']).order('booking_date').order('booking_time').limit(200)
  if (error) throw new Error(error.message)
  const rows = (data ?? []) as Array<{ customer_name: string | null; visitor_name: string | null; booking_date: string; booking_time: string | null; party_size: number | null; service: string | null; status: string }>
  if (!rows.length) return `**Bookings ${d.says}:** none.`
  return [`**Bookings ${d.says}, ${rows.length}${rows.length === 200 ? ' or more' : ''}:**`, ...rows.slice(0, SHOW).map(b => `- ${d.from === d.to ? '' : dm(b.booking_date) + ' '}${b.booking_time ? clock(b.booking_time) : 'no time set'}, ${b.customer_name || b.visitor_name || 'no name'}${b.party_size ? `, ${b.party_size} ${b.party_size === 1 ? 'person' : 'people'}` : ''}${b.service ? ', ' + b.service : ''}${b.status === 'pending' ? ', not confirmed' : ''}`), ...more(rows.length, SHOW)].join('\n')
}
const NAME: Record<Topic, string> = { sales: 'Sales', stock: 'Stock', roster: 'The roster', bookings: 'Bookings' }

/** The answer, or null when nothing at all could be read (the limit message then stands on its own). */
export async function answerFromRecords(bid: string, question: string, now = new Date()): Promise<string | null> {
  if (isDietarySafetyQuestion(question) && !topicsOf(question).length) return 'For allergies and diets, check the product’s own label and your allergen records. Aria never answers that from memory.'
  try {
    const tz = await resolveBusinessTimezone(bid), today = businessNow(tz, now).date, monday = addDaysYmd(today, -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7))
    const asked = topicsOf(question), topics: Topic[] = asked.length ? asked : ['sales', 'bookings', 'roster', 'stock']
    const parts = await Promise.all(topics.map(async t => {
      const d = daysAsked(asked.length ? question : '', today, monday, t === 'roster' || t === 'bookings')
      try { return { ok: true, text: t === 'sales' ? await sales(bid, d, tz) : t === 'stock' ? await stock(bid, question) : t === 'roster' ? await roster(bid, d, tz) : await bookings(bid, d) } }
      catch (e) { console.error('[limit-answer]', t, 'not read:', (e as Error).message); return { ok: false, text: `**${NAME[t]}** could not be read just now.` } }
    }))
    if (!parts.some(p => p.ok)) return null
    return (asked.length ? '' : 'Here is today, straight from your records.\n\n') + parts.map(p => p.text).join('\n\n')
  } catch (e) { console.error('[limit-answer] no answer:', (e as Error).message); return null }
}
/** Said with every one of these, so it is never taken for Aria's own thinking. */
export const withLimitNote = (answer: string | null, why: string): string =>
  answer ? `${answer}\n\n---\nToday’s AI limit is reached, so this came straight from your records, with no AI. You can still ask about sales, stock, the roster and bookings. ${why}` : why
