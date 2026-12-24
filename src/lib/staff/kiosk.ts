/**
 * TEAM-2 — the wall tablet: who is on the list, and checking a PIN.
 *
 * A person's tablet PIN is their own (set in their app, or by the owner) and is kept only as a bcrypt hash in their staff
 * record. It is separate from a till login, so a tablet never holds or learns a till or manager PIN. Five wrong tries
 * lock that person's PIN on the tablet for ten minutes. Server only.
 */
import { allRows } from '@/lib/pos/read-all'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { hashStaffPin, isValidStaffPin, verifyStaffPin } from '@/lib/pos/staff-pin'
import { readOwnFields, saveOwnField } from './own-fields'
import { loadTeamDays } from './rostered'
import { venueToday } from './schedule-week'
import { breaksOf, clockState, LONGEST_SHIFT_HOURS } from './time-clock'

export const MAX_TRIES = 5, LOCK_MINUTES = 10
interface PinField { hash?: string; set_at?: string; fails?: number; locked_until?: string | null }

export async function setKioskPin(businessId: string, staffId: string, pin: string): Promise<string | null> {
  if (!isValidStaffPin(pin)) return 'Use 4 to 6 digits, not all the same and not a run like 1234.'
  return saveOwnField(businessId, staffId, 'kiosk_pin', { hash: await hashStaffPin(pin), set_at: new Date().toISOString(), fails: 0, locked_until: null })
}

export type PinCheck = { ok: true } | { ok: false; error: string; status: number }
export async function checkKioskPin(businessId: string, staffId: string, pin: string, now = new Date()): Promise<PinCheck> {
  const own = await readOwnFields(businessId, staffId), f = (own.kiosk_pin ?? {}) as PinField
  if (!f.hash) return { ok: false, status: 409, error: 'You have no tablet PIN yet. Set one in the My shifts app under More, or ask your manager.' }
  if (f.locked_until && Date.parse(f.locked_until) > now.getTime()) return { ok: false, status: 429, error: `Too many wrong tries. Try again in ${Math.max(1, Math.ceil((Date.parse(f.locked_until) - now.getTime()) / 60_000))} minutes, or ask your manager.` }
  if (await verifyStaffPin(pin, f.hash)) {
    if (f.fails) await saveOwnField(businessId, staffId, 'kiosk_pin', { ...f, fails: 0, locked_until: null })
    return { ok: true }
  }
  const fails = (f.fails ?? 0) + 1, locked = fails >= MAX_TRIES
  const err = await saveOwnField(businessId, staffId, 'kiosk_pin', { ...f, fails: locked ? 0 : fails, locked_until: locked ? new Date(now.getTime() + LOCK_MINUTES * 60_000).toISOString() : null })
  if (err) console.error('[kiosk] wrong-PIN count not saved:', err)
  return { ok: false, status: locked ? 429 : 401, error: locked ? `Too many wrong tries. This PIN is locked for ${LOCK_MINUTES} minutes.` : 'That PIN is not right.' }
}

export interface KioskPerson { id: string; name: string; color: string; has_pin: boolean; state: 'out' | 'working' | 'on_break'; since: string | null; break_minutes: number; today: string | null }
/** First name and last initial only, people rostered today first. No pay, no phone numbers: it is a screen on a wall. */
export async function kioskPeople(businessId: string, now = new Date()): Promise<{ people: KioskPerson[]; timezone: string; venue: string; now: string }> {
  const tz = await resolveBusinessTimezone(businessId), today = venueToday(tz, now), at = now.toISOString()
  const [staffQ, sheetQ, bizQ, days] = await Promise.all([
    supabaseAdmin.from('staff_members').select('id,first_name,last_name,preferred_name,color,custom_fields').eq('business_id', businessId).eq('status', 'active').order('first_name'),
    allRows(supabaseAdmin.from('pos_timesheets').select('staff_member_id,clock_in,clock_out,break_minutes,allowances').eq('business_id', businessId).is('clock_out', null).gte('clock_in', new Date(now.getTime() - LONGEST_SHIFT_HOURS * 3600_000).toISOString()).order('id')),
    supabaseAdmin.from('businesses').select('name').eq('id', businessId).maybeSingle(),
    loadTeamDays(businessId, today, today, tz),
  ])
  if (staffQ.error) throw new Error('staff_members read failed: ' + staffQ.error.message)
  if (sheetQ.error) throw new Error('pos_timesheets read failed: ' + sheetQ.error.message)
  const open = new Map(((sheetQ.data ?? []) as Array<{ staff_member_id: string | null; clock_in: string; clock_out: null; break_minutes: number | null; allowances: unknown }>).filter(s => s.staff_member_id).map(s => [s.staff_member_id!, s]))
  const people = ((staffQ.data ?? []) as Array<{ id: string; first_name: string; last_name: string | null; preferred_name: string | null; color: string | null; custom_fields: unknown }>).map(p => {
    const s = open.get(p.id), st = clockState(s ?? null, at), shift = days.shifts.find(x => x.published && x.staff_member_id === p.id && !x.declined_at)
    return {
      id: p.id, name: `${p.preferred_name || p.first_name}${p.last_name ? ' ' + p.last_name.slice(0, 1) + '.' : ''}`, color: p.color ?? '#2D5240', has_pin: !!((p.custom_fields as { kiosk_pin?: PinField } | null)?.kiosk_pin?.hash),
      state: (st === 'missed_out' ? 'out' : st) as KioskPerson['state'], since: s ? (breaksOf(s.allowances).find(b => !b.end)?.start ?? s.clock_in) : null, break_minutes: Number(s?.break_minutes) || 0,
      today: shift ? `${shift.start_time.slice(11, 16)}–${shift.end_time.slice(11, 16)}` : null,
    }
  })
  people.sort((a, b) => Number(!!b.today) - Number(!!a.today) || a.name.localeCompare(b.name))
  return { people, timezone: tz, venue: String((bizQ.data as { name?: string } | null)?.name ?? ''), now: at }
}
