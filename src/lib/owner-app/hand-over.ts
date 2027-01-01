/**
 * M276 — the owner cannot come in: one page for the person who looks after the shop today. Who is on, bookings, deliveries, bills due, what is
 * open, who to call, and what that person may approve, which is only what the owner had already allowed. Nothing is switched on by this.
 * Left out on purpose: why the owner or anybody else is away, pay, bank details, and the notes on bookings (they can hold health details).
 * A part that cannot be read says so. Server only; the route has checked the owner.
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd, businessToday } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { allRows } from '@/lib/pos/read-all'
import { billsDueBy } from '@/lib/money/load'
import { PERMISSION_WORDS, readHr } from '@/lib/staff/person-hr'
import { loadTeamDays } from '@/lib/staff/rostered'
import { clock12 } from '@/lib/staff/whos-in'
import { loadPhoneActions } from './phone-data'

export interface HandPerson { id: string; name: string; position: string | null; /** Has the staff app, so it can be sent there. */ app: boolean; may: string[] }
export interface HandOver { today: string; shop: string; body: string; people: HandPerson[] }
type Row = Record<string, unknown>
const rows = (r: { data: unknown; error: { message: string } | null }): Row[] => { if (r.error) throw new Error(r.error.message); return (r.data ?? []) as Row[] }
const BILLS_AHEAD = 7
const dayWords = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const short = (ymd: string) => new Date(ymd + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const hm12 = (t: unknown) => clock12(`2000-01-01T${String(t ?? '').slice(0, 5)}`)

/** What they may already do, in the owner's own words for it. This is read from the person's record each time and never written. */
export function mayWords(name: string, may: string[]): string {
  return `WHAT YOU MAY APPROVE\n${may.length ? may.map(m => `- ${m}`).join('\n') + '\nAsk before anything else.' : '- Nothing has been switched on for you. Ask before you approve anything.'}\nOn the till you can do what your own till login lets you do. Nothing new was switched on for today, ${name.split(' ')[0]}.`
}
/** Stops the two things that must never be in it, whoever typed them. null = fine. */
export function privateIn(text: string): string | null {
  if (/(?<![\d-])\d{3}-\d{3}(?![\d-])/.test(text) || /\b(bsb|account (number|no\b)|acct)/i.test(text)) return 'There are bank details in this. Take them out first.'
  if (/\b(tfn|tax file|pay rate|hourly rate|salary|salaries|payslip)\b/i.test(text)) return 'There are pay details in this. Take them out first.'
  return null
}

export async function loadPeople(businessId: string, ownerUserId: string): Promise<HandPerson[]> {
  const people = rows(await supabaseAdmin.from('staff_members').select('id, first_name, last_name, preferred_name, position, portal_enabled, user_id, custom_fields').eq('business_id', businessId).eq('status', 'active').order('first_name'))
  return people.filter(p => p.user_id !== ownerUserId).map(p => ({ id: String(p.id), name: `${p.preferred_name || p.first_name || ''} ${p.last_name ?? ''}`.trim() || 'Someone', position: (p.position as string | null) || null, app: !!p.portal_enabled && !!p.user_id, may: readHr(p.custom_fields).permissions.map(k => PERMISSION_WORDS[k]) }))
}

export async function makeHandOver(businessId: string, ownerUserId: string, now = new Date()): Promise<HandOver> {
  const tz = await resolveBusinessTimezone(businessId), today = businessToday(tz, now)
  const biz = await supabaseAdmin.from('businesses').select('name, owner_name, owner_phone, phone').eq('id', businessId).maybeSingle()
  if (biz.error) throw new Error(biz.error.message)
  const shop = String(biz.data?.name ?? 'the shop'), calls: string[] = []
  const part = async (title: string, read: () => Promise<string[]>, none: string): Promise<string> => {
    try { const l = await read(); return `${title}\n${(l.length ? l : [none]).map(x => `- ${x}`).join('\n')}` } catch (e) { console.error('[hand-over]', title, 'not read:', (e as Error).message); return `${title}\n- This could not be read. Check it in Aria.` }
  }
  const team = loadTeamDays(businessId, today, today, tz); team.catch(() => undefined)
  const parts = await Promise.all([
    part('ON TODAY', async () => (await team).shifts.filter(s => s.published && !s.absent && !s.declined_at).map(s => `${s.staff_name}, ${clock12(s.start_time)} to ${clock12(s.end_time)}${s.role ? `, ${s.role}` : ''}`), 'Nobody is on a published roster today.'),
    part('BOOKINGS', async () => rows(await allRows(supabaseAdmin.from('bookings').select('id, booking_time, customer_name, visitor_name, party_size, service, status').eq('business_id', businessId).eq('booking_date', today).in('status', ['pending', 'confirmed']).order('booking_time').order('id'))).map(b => `${b.booking_time ? hm12(b.booking_time) : 'No time'}, ${b.customer_name || b.visitor_name || 'no name'}${b.party_size ? `, ${b.party_size} ${Number(b.party_size) === 1 ? 'person' : 'people'}` : ''}${b.service ? `, ${b.service}` : ''}${b.status === 'pending' ? ' (not confirmed yet)' : ''}`), 'None today.'),
    part('DELIVERIES', async () => {
      const due = rows(await supabaseAdmin.from('pos_purchase_orders').select('id, order_number, supplier_id, status').eq('business_id', businessId).eq('expected_date', today).limit(50)).filter(p => !['draft', 'received', 'cancelled', 'void'].includes(String(p.status ?? '').toLowerCase())), ids = [...new Set(due.map(p => p.supplier_id).filter(Boolean).map(String))]
      const who = ids.length ? rows(await supabaseAdmin.from('pos_suppliers').select('id, name, phone').eq('business_id', businessId).in('id', ids)) : []
      for (const w of who) if (w.phone) calls.push(`${w.name} (delivery today): ${w.phone}`)
      return due.map(p => `${who.find(w => w.id === p.supplier_id)?.name ?? 'Supplier not named'}${p.order_number ? `, order ${p.order_number}` : ''}`)
    }, 'None expected today.'),
    part('BILLS DUE IN THE NEXT 7 DAYS', async () => (await billsDueBy(businessId, today, addDaysYmd(today, BILLS_AHEAD))).map(b => `${b.supplier}, A$${b.amount.toFixed(2)}, ${b.late ? `late, was due ${short(b.due!)}` : `due ${short(b.due!)}`}`), 'None that Aria knows of.'),
    part('STILL OPEN', async () => {
      const t = await team, [phone, waiting, orders] = await Promise.all([loadPhoneActions(businessId, shop, now), supabaseAdmin.from('aria_autopilot_actions').select('id', { count: 'exact', head: true }).eq('business_id', businessId).eq('status', 'pending'), supabaseAdmin.from('pos_online_orders').select('id', { count: 'exact', head: true }).eq('business_id', businessId).in('status', ['pending', 'accepted', 'confirmed', 'preparing', 'ready'])])
      if (waiting.error ?? orders.error) throw new Error((waiting.error ?? orders.error)!.message)
      return [
        ...phone.late_staff.map(l => `${l.name} has not clocked in (start was ${l.shift_start_local})`), ...t.shifts.filter(s => s.published && (s.declined_at || s.absent)).map(s => `${s.staff_name} cannot do ${clock12(s.start_time)} to ${clock12(s.end_time)}`), ...t.open.filter(o => !o.unseen).map(o => `Nobody has the ${clock12(o.start_time)} to ${clock12(o.end_time)} shift${o.role ? `, ${o.role}` : ''}`),
        ...(orders.count ? [`${orders.count} online ${orders.count === 1 ? 'order' : 'orders'} not finished`] : []), ...(waiting.count ? [`${waiting.count} ${waiting.count === 1 ? 'decision waits' : 'decisions wait'} for the owner. Leave ${waiting.count === 1 ? 'it' : 'them'}.`] : []),
      ]
    }, 'Nothing that Aria knows of.'),
  ])
  const owner = String(biz.data?.owner_name ?? '').trim() || 'The owner'
  const call = `WHO TO CALL\n${[biz.data?.owner_phone ? `${owner}: ${biz.data.owner_phone}` : `${owner}: no number on file`, ...calls].map(x => `- ${x}`).join('\n')}`
  return { today, shop, body: [`${shop}, ${dayWords(today)}`, `${owner} is not in today and has asked you to look after the shop.`, ...parts, call].join('\n\n'), people: await loadPeople(businessId, ownerUserId) }
}
