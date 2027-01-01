import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { getRevenueByDay, getRevenueForWindow } from '@/lib/aria/revenue-snapshot'
import { openWords } from '@/lib/owner-phone/live'
import { daySpan, type HoursRow } from '@/lib/trading-hours'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { addDaysYmd, todayAEST, toAESTStart, toAESTHourStart, toAESTWallClock } from '@/lib/date-au'
import {
  findLateStaff, lateStaffDraft, normaliseAuMobile, shiftsFromHourBlocks, shiftsFromRoster, smsHref, typicalSoFar, vsTypical,
  type ClockIn, type ScheduledShift,
} from '@/lib/phone/device-actions'
import { loadHiring } from '@/lib/staff/hiring-store'
import { timeWords, type HiringDoc } from '@/lib/staff/hiring'

/**
 * PARITY-14+15 P1 — the data behind the phone tile (N3) and the "hand it to your phone" list (N4/N5).
 * Every figure is read from the canonical source; every read's error is checked and thrown (RULE 7) —
 * the route turns a throw into a 503 the tile shows as "couldn't load", never as zeros.
 */

export const TYPICAL_WEEKS = 4

export interface TileData {
  as_of: string
  takings: number
  sales_count: number
  /** Median of the same weekday by the same time over the last 4 weeks; null = not enough history. */
  typical_by_now: number | null
  vs_typical_pct: number | null
  weekday: string
  waiting_decisions: number
  alerts: number
  /** ARIA-PHONE-2 — takings of the last seven days, oldest first, today so far last. Only when asked for. */
  days?: number[]
  /** With `days`: today's takings by the shop's own clock hour, the hour it is now, and its saved opening hours in words (null = none saved). */
  by_hour?: Record<string, number>
  hour?: number
  date?: string
  opens_hour?: number | null
  open?: string | null
}

export async function loadTile(businessId: string, now: Date = new Date(), opts: { days?: boolean } = {}): Promise<TileData> {
  const tz = await resolveBusinessTimezone(businessId)
  const today = todayAEST(tz)
  const dayStart = toAESTStart(today, tz)
  const elapsed = now.getTime() - Date.parse(dayStart)

  const priorDates = Array.from({ length: TYPICAL_WEEKS }, (_, i) => addDaysYmd(today, -7 * (i + 1)))
  const [todayRev, ...prior] = await Promise.all([
    getRevenueForWindow(businessId, dayStart, now.toISOString()),
    ...priorDates.map(d => {
      const s = toAESTStart(d, tz)
      return getRevenueForWindow(businessId, s, new Date(Date.parse(s) + elapsed).toISOString())
    }),
  ])
  const before = opts.days ? await Promise.all([6, 5, 4, 3, 2, 1].map(n => getRevenueForWindow(businessId, toAESTStart(addDaysYmd(today, -n), tz), toAESTStart(addDaysYmd(today, -n + 1), tz)))) : null
  const [hourly, hoursRes] = opts.days ? await Promise.all([
    getRevenueByDay(businessId, today, today, tz),
    supabaseAdmin.from('business_hours').select('day_of_week, open_time, close_time, is_closed').eq('business_id', businessId),
  ]) : [null, null]
  if (hoursRes?.error) throw new Error('opening hours failed: ' + hoursRes.error.message)
  const wall = toAESTWallClock(now.toISOString(), tz), dow = wall.getUTCDay(), rows = (hoursRes?.data ?? []) as HoursRow[], opens = daySpan(rows.find(r => Number(r.day_of_week) === dow))
  const typical = typicalSoFar(prior.map(p => (p.transaction_count > 0 ? p.revenue : null)))

  const [waiting, leaks] = await Promise.all([
    supabaseAdmin.from('aria_autopilot_actions').select('id', { count: 'exact', head: true })
      .eq('business_id', businessId).eq('status', 'pending'),
    supabaseAdmin.from('profit_leaks').select('id', { count: 'exact', head: true })
      .eq('business_id', businessId).eq('status', 'detected'),
  ])
  if (waiting.error) throw new Error('decisions count failed: ' + waiting.error.message)
  if (leaks.error) throw new Error('alerts count failed: ' + leaks.error.message)

  return {
    as_of: now.toISOString(),
    ...(before ? { days: [...before, todayRev].map(r => Math.round(r.revenue * 100) / 100) } : {}),
    ...(hourly ? { by_hour: hourly[0]?.by_hour ?? {}, hour: wall.getUTCHours(), date: today, opens_hour: opens ? Math.floor(opens.open / 60) : null, open: openWords(rows, dow, wall.getUTCHours() * 60 + wall.getUTCMinutes()) } : {}),
    takings: Math.round(todayRev.revenue * 100) / 100,
    sales_count: todayRev.transaction_count,
    typical_by_now: typical === null ? null : Math.round(typical * 100) / 100,
    vs_typical_pct: vsTypical(todayRev.revenue, typical),
    weekday: new Date(today + 'T12:00:00Z').toLocaleDateString('en-AU', { weekday: 'long', timeZone: 'UTC' }),
    waiting_decisions: waiting.count ?? 0,
    alerts: leaks.count ?? 0,
  }
}

export interface LateStaffItem {
  staff_member_id: string
  name: string
  shift_start: string
  shift_start_local: string
  minutes_late: number
  /** null when there is no usable mobile on file — the UI says so instead of a dead button. */
  sms_href: string | null
  message: string
}

export interface DeliveryItem {
  purchase_order_id: string
  order_number: string | null
  supplier: string
  expected_date: string
  total: number | null
}

export interface PhoneActions { late_staff: LateStaffItem[]; deliveries: DeliveryItem[]; meetings: MeetingItem[]; rostered_today: number }

function localHourMinute(iso: string, tz: string): string {
  return new Date(iso).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', timeZone: tz })
}

export async function loadPhoneActions(businessId: string, venueName: string, now: Date = new Date(), opts: { hiring?: boolean } = {}): Promise<PhoneActions> {
  const tz = await resolveBusinessTimezone(businessId)
  const today = todayAEST(tz)
  const dayStart = toAESTStart(today, tz)
  const dayEnd = toAESTStart(addDaysYmd(today, 1), tz)

  const [shiftsRes, rostersRes, clockRes, poRes] = await Promise.all([
    allRows(supabaseAdmin.from('staff_shifts').select('staff_member_id, staff_name, start_time, end_time, status')
      .eq('business_id', businessId).gte('start_time', dayStart).lt('start_time', dayEnd).order('id')),
    supabaseAdmin.from('pos_rosters').select('shifts, week_start')
      .eq('business_id', businessId).eq('published', true).lte('week_start', today).gte('week_start', addDaysYmd(today, -6)).limit(5),
    allRows(supabaseAdmin.from('pos_timesheets').select('staff_member_id, clock_in')
      .eq('business_id', businessId).gte('clock_in', new Date(Date.parse(dayStart) - 2 * 3_600_000).toISOString()).order('id')),
    supabaseAdmin.from('pos_purchase_orders').select('id, order_number, supplier_id, expected_date, total, status')
      .eq('business_id', businessId).gte('expected_date', today).lte('expected_date', addDaysYmd(today, 14))
      .order('expected_date', { ascending: true }).limit(50),
  ])
  for (const [label, r] of [['staff_shifts', shiftsRes], ['pos_rosters', rostersRes], ['pos_timesheets', clockRes], ['pos_purchase_orders', poRes]] as const) {
    if (r.error) throw new Error(label + ' read failed: ' + r.error.message)
  }

  const shifts: ScheduledShift[] = []
  for (const s of (shiftsRes.data ?? []) as Array<Record<string, unknown>>) {
    if (String(s.status ?? '').toLowerCase() === 'cancelled' || !s.staff_member_id) continue
    shifts.push({ staffMemberId: String(s.staff_member_id), name: String(s.staff_name ?? ''), startIso: String(s.start_time), endIso: s.end_time ? String(s.end_time) : null })
  }
  for (const r of (rostersRes.data ?? []) as Array<{ shifts: unknown }>) {
    if (Array.isArray(r.shifts)) shifts.push(...shiftsFromRoster(r.shifts, today, tz), ...shiftsFromHourBlocks(r.shifts as Array<Record<string, unknown>>, today, (d, h) => toAESTHourStart(d, h, tz)))
  }
  const clockIns: ClockIn[] = ((clockRes.data ?? []) as Array<{ staff_member_id: string | null; clock_in: string }>)
    .map(c => ({ staffMemberId: c.staff_member_id, clockInIso: c.clock_in }))
  const late = findLateStaff(shifts, clockIns, now)

  // Names and mobiles from the staff record (the roster's copy of a name can be stale).
  const ids = late.map(l => l.staffMemberId)
  const people = new Map<string, { first: string; full: string; mobile: string | null }>()
  if (ids.length) {
    const { data, error } = await supabaseAdmin.from('staff_members').select('id, first_name, last_name, preferred_name, mobile')
      .eq('business_id', businessId).in('id', ids)
    if (error) throw new Error('staff_members read failed: ' + error.message)
    for (const p of (data ?? []) as Array<Record<string, string | null>>) {
      const first = (p.preferred_name || p.first_name || '').trim()
      people.set(String(p.id), { first, full: [p.first_name, p.last_name].filter(Boolean).join(' ').trim(), mobile: p.mobile })
    }
  }

  const late_staff: LateStaffItem[] = late.map(l => {
    const p = people.get(l.staffMemberId)
    const local = localHourMinute(l.startIso, tz)
    const message = lateStaffDraft(p?.first || l.name.split(' ')[0], local, venueName)
    const phone = normaliseAuMobile(p?.mobile)
    return {
      staff_member_id: l.staffMemberId, name: p?.full || l.name, shift_start: l.startIso, shift_start_local: local,
      minutes_late: l.minutesLate, sms_href: phone ? smsHref(phone, message) : null, message,
    }
  })

  const pos = ((poRes.data ?? []) as Array<Record<string, unknown>>)
    .filter(p => !['received', 'cancelled', 'void'].includes(String(p.status ?? '').toLowerCase()))
  const supplierIds = [...new Set(pos.map(p => p.supplier_id).filter(Boolean).map(String))]
  const suppliers = new Map<string, string>()
  if (supplierIds.length) {
    const { data, error } = await supabaseAdmin.from('pos_suppliers').select('id, name').eq('business_id', businessId).in('id', supplierIds)
    if (error) throw new Error('pos_suppliers read failed: ' + error.message)
    for (const s of (data ?? []) as Array<{ id: string; name: string | null }>) suppliers.set(s.id, s.name ?? 'Supplier')
  }
  const deliveries: DeliveryItem[] = pos.map(p => ({
    purchase_order_id: String(p.id), order_number: p.order_number ? String(p.order_number) : null,
    supplier: suppliers.get(String(p.supplier_id)) ?? 'Supplier', expected_date: String(p.expected_date),
    total: p.total === null || p.total === undefined ? null : Number(p.total),
  }))

  // FEAT-186 (N4) — interviews and paid trials with an agreed time. A failed read hides them (logged): it must not
  // cost the owner the late staff and deliveries above. Only for an owner or manager: applicants are not staff business.
  const meetings = !opts.hiring ? [] : await loadHiring(businessId).then(d => agreedMeetings(d, tz, now)).catch((e: Error) => { console.error('[phone-data] hiring read failed:', e.message); return [] as MeetingItem[] })

  return { late_staff, deliveries, meetings, rostered_today: new Set(shifts.map(s => s.staffMemberId)).size }
}

/** One delivery as a calendar event (all-day on its expected date; the owner taps Add). */
export async function deliveryIcsEvent(businessId: string, purchaseOrderId: string) {
  const { data, error } = await supabaseAdmin.from('pos_purchase_orders').select('id, order_number, supplier_id, expected_date, total')
    .eq('business_id', businessId).eq('id', purchaseOrderId).maybeSingle()
  if (error) throw new Error('purchase order read failed: ' + error.message)
  if (!data || !data.expected_date) return null
  let supplier = 'Supplier'
  if (data.supplier_id) {
    const { data: s, error: sErr } = await supabaseAdmin.from('pos_suppliers').select('name, phone').eq('business_id', businessId).eq('id', data.supplier_id).maybeSingle()
    if (sErr) throw new Error('supplier read failed: ' + sErr.message)
    if (s?.name) supplier = String(s.name)
  }
  const total = data.total === null || data.total === undefined ? null : Number(data.total)
  return {
    uid: 'po-' + data.id,
    title: 'Delivery: ' + supplier + (data.order_number ? ' (' + data.order_number + ')' : ''),
    date: String(data.expected_date),
    description: 'Expected delivery from ' + supplier + (data.order_number ? ', order ' + data.order_number : '')
      + (total !== null ? ', order total $' + total.toFixed(2) : '') + '. Added from Aria.',
    alarmMin: null,
  }
}

/** FEAT-186 (N4) — a time both sides have agreed with someone who applied. */
export interface MeetingItem { application_id: string; kind: 'interview' | 'trial'; name: string; job: string; start: string; duration_min: number; place: string; when: string }
const WALL = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/
/** Stored as the venue's own clock with no zone; the phone needs the instant. */
function wallToInstant(wall: string, tz: string): string | null {
  const m = WALL.exec(wall)
  return m ? new Date(Date.parse(toAESTHourStart(m[1], Number(m[2]), tz)) + Number(m[3]) * 60_000).toISOString() : null
}
/** Only what is agreed and still to come: a time the person picked, or a trial shift they said yes to. Soonest first. Pure. */
export function agreedMeetings(doc: HiringDoc, tz: string, now: Date): MeetingItem[] {
  const out: MeetingItem[] = []
  for (const a of Object.values(doc.apps)) {
    const wall = a.stage === 'interview' ? a.interview?.chosen ?? null : a.stage === 'trial' && a.trial?.answer === 'yes' ? a.trial.start : null
    const start = wall ? wallToInstant(wall, tz) : null
    if (!wall || !start || Date.parse(start) < now.getTime()) continue
    const end = a.stage === 'trial' && a.trial ? wallToInstant(a.trial.end, tz) : null
    out.push({
      application_id: a.id, kind: a.stage === 'trial' ? 'trial' : 'interview', name: a.name, job: doc.jobs[a.job_id]?.title ?? 'a job', start,
      duration_min: end ? Math.max(15, Math.round((Date.parse(end) - Date.parse(start)) / 60_000)) : 30,
      place: (a.stage === 'trial' ? a.trial?.place : a.interview?.place) ?? '', when: timeWords(wall),
    })
  }
  return out.sort((x, y) => x.start.localeCompare(y.start)).slice(0, 20)
}
/** One interview or trial for the phone's calendar. No phone number, email or notes: calendars are shared. */
export async function meetingIcsEvent(businessId: string, applicationId: string, now = new Date()) {
  const m = agreedMeetings(await loadHiring(businessId), await resolveBusinessTimezone(businessId), now).find(x => x.application_id === applicationId)
  if (!m) return null
  return { uid: m.kind + '-' + m.application_id, title: (m.kind === 'trial' ? 'Paid trial: ' : 'Interview: ') + m.name, start: m.start, durationMin: m.duration_min, location: m.place || undefined, description: 'For ' + m.job + '. Added from Aria.' }
}
