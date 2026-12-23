/**
 * TEAM-2 — ONE way in for every clock tap: a phone or the wall tablet, sent now or kept on the device and sent later.
 *
 * A punch made with no signal carries the device's own time and an id the device made up. Both times are kept (the
 * device's, and when it reached us) and the owner is shown "clocked offline". The same punch sent twice is recorded
 * once: its id is looked for first, and a clock-in uses that id as the row's own id, so two copies arriving together
 * cannot both be saved. Server only; the caller has proved the person (or, for the tablet, the tablet).
 */
import { supabaseAdmin } from '@/lib/supabase-admin'
import { hasAgreed, whereEntry, type ClockActionName, type ClockSettings, type WhereIn } from './clock-checks'
import { readOwnFields } from './own-fields'
import { localWallClock } from './award-pay'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { answerEntry, GO_AHEAD, RULES_OFF, stopFor, type ClockRules, type Stop } from './clock-rules'
import { loadTeamDays, shiftForClockIn } from './rostered'
import { awardRestHours } from './shift-requests-store'
import { breakMinutes, DUPLICATE, openSheet, runClock, type ClockAction, type ClockRow } from './time-clock'

const COLS = 'id,clock_in,clock_out,break_minutes,pay_rate_cents,allowances,notes,staff_member_id'
export const OLDEST_OFFLINE_DAYS = 7
export const CLOCK_AHEAD_MS = 2 * 60_000
export const PHOTO_MAX_BYTES = 400 * 1024
export const photoPath = (businessId: string, staffId: string, name: string) => `clock-photos/${businessId}/${staffId}/${name}.jpg`

export interface PunchIn {
  action: ClockActionName; break_minutes?: number | null; finished_at?: string | null
  /** Whose tap the device says this is. A tap kept on a phone and sent later must not land on whoever is signed in by then. */
  as?: string | null
  /** Made up by the device, once per tap. */
  client_id?: string | null
  /** The device's own time for a tap made offline. Absent = sent as it happened; the server's time is used. */
  device_at?: string | null
  device?: string | null
  source: 'phone' | 'kiosk'
  /** The tablet could not check a PIN (it was offline). */
  pin_checked?: boolean
  where?: WhereIn
  /** A JPEG as a data URL, already made small by the device. */
  photo?: string | null
  /** Yes or no to the venue's questions, by question id. */
  answers?: Record<string, unknown> | null
  /** They were told a rule and are going ahead: why, in their own words. */
  anyway?: string | null
}
export type PunchResult = { ok: true; row: ClockRow; already: boolean; offline: boolean } | { ok: false; error: string; status: number; stop?: { kind: Stop['kind']; go: string } }
type Who = { business_id: string; staff_member_id: string }

async function recorded(who: Who, clientId: string, now: Date): Promise<ClockRow | null> {
  // The json is passed as TEXT on purpose. Given an array, the Supabase client writes a Postgres array literal (`{[object Object]}`), which the
  // database refuses for a json column: every tap that carries an id would then fail. Found in the browser pass, 23 Dec 2026.
  const since = new Date(now.getTime() - (OLDEST_OFFLINE_DAYS + 7) * 86_400_000).toISOString()
  const base = () => supabaseAdmin.from('pos_timesheets').select(COLS).eq('business_id', who.business_id).eq('staff_member_id', who.staff_member_id)
  const [byId, byEntry] = await Promise.all([base().eq('id', clientId).limit(1), base().gte('clock_in', since).contains('allowances', JSON.stringify([{ client_id: clientId }])).limit(1)])
  if (byId.error) throw new Error('pos_timesheets read failed: ' + byId.error.message)
  if (byEntry.error) throw new Error('pos_timesheets read failed: ' + byEntry.error.message)
  return ((byId.data ?? [])[0] ?? (byEntry.data ?? [])[0] ?? null) as ClockRow | null
}

function jpegBytes(dataUrl: string): Uint8Array | null {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl)
  if (!m) return null
  const b = new Uint8Array(Buffer.from(m[1], 'base64'))
  return b.length > 100 && b.length <= PHOTO_MAX_BYTES && b[0] === 0xff && b[1] === 0xd8 ? b : null
}

/** Is this tap against one of the owner's rules? Read only when a rule that could apply is on. */
async function ruleFor(who: Who, action: string, atIso: string, rules: ClockRules): Promise<Stop | null> {
  if (!(action === 'in' && (rules.early_minutes !== null || rules.rest)) && !(action === 'break_end' && rules.full_break)) return null
  const tz = await resolveBusinessTimezone(who.business_id), wall = localWallClock(atIso, tz)
  const open = action === 'break_end' ? await openSheet(who) : null, startWall = open ? localWallClock(open.clock_in, tz) : wall, day = startWall.slice(0, 10)
  const [team, last, rest_hours] = await Promise.all([
    loadTeamDays(who.business_id, addDaysYmd(day, -1), addDaysYmd(day, 1), tz),
    action === 'in' && rules.rest ? supabaseAdmin.from('pos_timesheets').select('clock_in,clock_out').eq('business_id', who.business_id).eq('staff_member_id', who.staff_member_id).not('clock_out', 'is', null).order('clock_out', { ascending: false }).limit(1) : null,
    action === 'in' && rules.rest ? awardRestHours(who.business_id) : null,
  ])
  if (last?.error) throw new Error('pos_timesheets read failed: ' + last.error.message)
  const before = ((last?.data ?? []) as Array<{ clock_in: string; clock_out: string }>)[0]
  return stopFor(rules, { action, wall, planned: shiftForClockIn(team.shifts.filter(s => s.published && !s.declined_at), who.staff_member_id, startWall), last: before ? { start: localWallClock(before.clock_in, tz), end: localWallClock(before.clock_out, tz) } : null, rest_hours, break_minutes: open ? breakMinutes(open.allowances, atIso) : 0 })
}

export async function punch(who: Who, p: PunchIn, settings: ClockSettings, now = new Date(), rules: ClockRules = RULES_OFF): Promise<PunchResult> {
  const nowIso = now.toISOString(), offline = !!p.device_at
  if (p.as && p.as !== who.staff_member_id) return { ok: false, status: 401, error: 'This was clocked under another login on this phone. It is sent when that person signs in.' }
  const id = p.client_id && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(p.client_id) ? p.client_id : null
  if (offline && !id) return { ok: false, error: 'That clock record is missing its id.', status: 400 }
  if (id) { const was = await recorded(who, id, now); if (was) return { ok: true, row: was, already: true, offline } }

  let at = now, ahead = false
  if (offline) {
    const t = Date.parse(String(p.device_at))
    if (Number.isNaN(t)) return { ok: false, error: 'The time on that clock record could not be read.', status: 400 }
    if (now.getTime() - t > OLDEST_OFFLINE_DAYS * 86_400_000) return { ok: false, error: `That was more than ${OLDEST_OFFLINE_DAYS} days ago. Tell your manager the times and they will add them.`, status: 409 }
    // A device clock that runs ahead cannot put a punch in the future: the time it reached us is used, and said.
    if (t - now.getTime() > CLOCK_AHEAD_MS) ahead = true; else at = new Date(t)
  }
  const atIso = at.toISOString(), extra: Array<Record<string, unknown>> = []
  if (offline) extra.push({ type: 'offline', action: p.action, device_at: new Date(Date.parse(String(p.device_at))).toISOString(), received_at: nowIso, client_id: id, ...(ahead ? { clock_ahead: true } : {}), ...(p.source === 'kiosk' && p.pin_checked === false ? { pin_checked: false } : {}) })
  else if (id && p.action !== 'in') extra.push({ type: 'tap', action: p.action, client_id: id })

  // Never for a tap made with no signal: that work has already happened. A rule that cannot be read does not hold anyone up either.
  if (!offline) {
    const stop = await ruleFor(who, p.action, atIso, rules).catch((e: unknown) => { console.error('[clock-punch] rules not checked:', (e as Error).message); return null })
    const why = String(p.anyway ?? '').trim().slice(0, 200)
    if (stop && !why) return { ok: false, status: 409, error: stop.says, stop: { kind: stop.kind, go: GO_AHEAD[stop.kind] } }
    if (stop) extra.push({ type: 'rule', kind: stop.kind, action: p.action, at: atIso, owner: stop.owner, why })
  }
  const answered = answerEntry(rules, p.action, atIso, p.answers)
  if (answered) extra.push(answered)

  if (settings.location || settings.photo) {
    // The tablet is the venue: nothing is asked of it. A phone is asked only once its owner has agreed.
    const agreed = p.source === 'phone' && hasAgreed((await readOwnFields(who.business_id, who.staff_member_id)).clock_consent, settings)
    if (p.source === 'phone') {
      const w = whereEntry(settings, p.action, atIso, offline && !p.where ? 'unavailable' : p.where, agreed)
      if (w) extra.push({ ...w })
      if (settings.photo && (p.action === 'in' || p.action === 'out')) {
        const bytes = agreed && p.photo ? jpegBytes(p.photo) : null
        if (bytes) {
          const path = photoPath(who.business_id, who.staff_member_id, `${atIso.replace(/[:.]/g, '-')}-${p.action}`)
          const { error } = await supabaseAdmin.storage.from('aria-files').upload(path, bytes, { contentType: 'image/jpeg', upsert: false })
          extra.push(error ? { type: 'photo', action: p.action, at: atIso, missing: 'not_saved' } : { type: 'photo', action: p.action, at: atIso, path })
        } else extra.push({ type: 'photo', action: p.action, at: atIso, missing: agreed ? 'none' : 'not_agreed' })
      }
    }
  }

  const act: ClockAction = p.action === 'missed_out' ? { action: 'missed_out', finished_at: String(p.finished_at ?? ''), break_minutes: Number(p.break_minutes) || 0 }
    : p.action === 'out' ? { action: 'out', break_minutes: Number(p.break_minutes) || 0 } : { action: p.action }
  const r = await runClock(who, act, at, { source: p.source, device: p.device?.slice(0, 64) || null, id: p.action === 'in' && id ? id : undefined, extra })
  if (r.ok) return { ok: true, row: r.row, already: false, offline }
  if (r.error === DUPLICATE && id) {
    // The other copy of this tap got there first.
    const was = await recorded(who, id, now)
    return was ? { ok: true, row: was, already: true, offline } : { ok: false, error: 'That clock record could not be saved. Please try again.', status: 409 }
  }
  return r
}
