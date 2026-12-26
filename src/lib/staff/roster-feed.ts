/**
 * TEAM-2 — a person's own shifts in their phone's calendar. The link is a long secret address that only reads: this person's published
 * shifts, when and where. No pay, no other names, no way in to anything else. It is kept as a hash, so it can be replaced but not read back,
 * and it stops when they turn it off, when they leave, or when their login is switched off. Server only.
 */
import { createHash, randomBytes, timingSafeEqual } from 'crypto'
import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { buildIcs } from '@/lib/phone/device-actions'
import { readOwnFields, saveOwnField } from './own-fields'
import { ownShifts } from './portal'
import { loadTeamDays } from './rostered'
import { shiftInstant } from './roster-shape'
import { venueMonday } from './schedule-week'

const hashOf = (k: string) => createHash('sha256').update(k).digest('hex')
const WEEKS_BACK = 2, WEEKS_AHEAD = 8

export async function feedOn(businessId: string, staffId: string): Promise<{ on: boolean; made_at: string | null }> {
  const f = (await readOwnFields(businessId, staffId)).calendar as { hash?: string; made_at?: string } | null | undefined
  return { on: !!f?.hash, made_at: f?.made_at ?? null }
}
/** A new address. The one before it stops working. */
export async function makeFeed(businessId: string, staffId: string, now = new Date()): Promise<{ token: string } | { error: string }> {
  const secret = randomBytes(24).toString('hex'), token = `${businessId}.${staffId}.${secret}`
  const err = await saveOwnField(businessId, staffId, 'calendar', { hash: hashOf(token), made_at: now.toISOString() })
  return err ? { error: err } : { token }
}
export const stopFeed = (businessId: string, staffId: string): Promise<string | null> => saveOwnField(businessId, staffId, 'calendar', null)

/** The calendar file, or null when the address is not (or no longer) anyone's. Throws when the roster cannot be read: an empty file would wipe the phone's copy. */
export async function feedFor(token: string, now = new Date()): Promise<string | null> {
  const [bid, sid, secret] = token.split('.')
  if (!/^[0-9a-f-]{36}$/.test(bid ?? '') || !/^[0-9a-f-]{36}$/.test(sid ?? '') || !/^[0-9a-f]{48}$/.test(secret ?? '')) return null
  const { data, error } = await supabaseAdmin.from('staff_members').select('custom_fields,portal_enabled,status').eq('id', sid).eq('business_id', bid).in('status', ['active', 'probation']).maybeSingle()
  if (error) throw new Error('staff_members read failed: ' + error.message)
  const m = data as { custom_fields: { calendar?: { hash?: string } | null } | null; portal_enabled: boolean | null } | null, kept = m?.custom_fields?.calendar?.hash
  if (!m?.portal_enabled || !kept) return null
  const a = Buffer.from(kept), b = Buffer.from(hashOf(token))
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null
  const tz = await resolveBusinessTimezone(bid), monday = venueMonday(tz, now)
  const [team, biz] = await Promise.all([loadTeamDays(bid, addDaysYmd(monday, -7 * WEEKS_BACK), addDaysYmd(monday, 7 * WEEKS_AHEAD), tz), supabaseAdmin.from('businesses').select('name').eq('id', bid).maybeSingle()])
  if (biz.error) throw new Error('businesses read failed: ' + biz.error.message)
  const venue = String((biz.data as { name?: string } | null)?.name ?? '').trim() || 'work'
  return buildIcs(ownShifts(team, sid).filter(s => !s.declined_at && !s.marked_off).map(s => {
    const start = shiftInstant(s.start_time, tz)
    return { uid: `shift-${s.shift_id}`, title: `Shift at ${venue}`, start: start.toISOString(), durationMin: Math.round((shiftInstant(s.end_time, tz).getTime() - start.getTime()) / 60_000), location: venue, description: [s.role, s.break_minutes ? `${s.break_minutes} min break${s.break_at ? ` at ${s.break_at}` : ''}` : null, 'Check the My shifts app for changes on the day.'].filter(Boolean).join('. '), alarmMin: null }
  }), now)
}
