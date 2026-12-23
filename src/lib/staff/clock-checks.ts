/**
 * TEAM-2 — what is checked when someone clocks, what the owner is shown about it, and the questions worth asking.
 *
 * OFF BY DEFAULT. The owner may switch on a location check (how far the phone is from the venue at the moment of the
 * tap) and a photo. A staff member reads a plain notice and agrees once before either is taken. What is kept:
 *   - the DISTANCE from the venue and how sure the phone was. The coordinates are thrown away, so there is no map of
 *     where anyone was, and nothing is read between clocks;
 *   - the photo, in a private bucket only the owner can open. Nothing compares faces.
 * A person who has not agreed, or whose phone refuses, can still clock: hours must be recordable. The owner sees
 * "no location" on that timesheet instead.
 *
 * BUDDY CLOCK, without biometrics: three plain rules over the clock records (two people seconds apart on one personal
 * phone, a clock far from the venue, a run of clock-ins on the exact rostered minute). Each is put to the owner as a
 * question with the facts. None of them says anyone did anything wrong.
 *
 * Pure and client-safe.
 */
import { localWallClock } from './award-pay'
import type { Issue } from './timesheet-check'

export interface ClockSettings { location: boolean; radius_m: number; lat: number | null; lng: number | null; photo: boolean; version: number }
export const CLOCK_DEFAULTS: ClockSettings = { location: false, radius_m: 150, lat: null, lng: null, photo: false, version: 1 }
export const RADIUS_MIN = 50, RADIUS_MAX = 2000
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

export function normaliseClock(raw: unknown): ClockSettings {
  const c = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const lat = num(c.lat), lng = num(c.lng), r = num(c.radius_m)
  const point = lat !== null && lng !== null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180
  return {
    location: c.location === true && point, photo: c.photo === true,
    radius_m: r === null ? CLOCK_DEFAULTS.radius_m : Math.min(RADIUS_MAX, Math.max(RADIUS_MIN, Math.round(r))),
    lat: point ? lat : null, lng: point ? lng : null, version: Math.max(1, Math.round(num(c.version) ?? 1)),
  }
}
export const checksOn = (s: ClockSettings) => s.location || s.photo

/** The notice a staff member reads and agrees to once. Shown to the owner too, word for word. */
export function noticeWords(s: ClockSettings): { title: string; lines: string[] } {
  const what = s.location && s.photo ? 'a location check and a photo' : s.location ? 'a location check' : 'a photo'
  return {
    title: `Your manager has switched on ${what} when you clock`,
    lines: [
      ...(s.location ? [`When you tap clock in, break or clock out, your phone is asked where it is, once. Only how far that is from work is kept (for example "about 40 m"). The location itself is not kept, and nothing is read between taps.`] : []),
      ...(s.photo ? ['When you clock in or out you take one photo. Only your manager can open it. Nothing compares faces.'] : []),
      'Your manager sees this on your timesheet. It is not shared with anyone else.',
      'If you would rather not, you can still clock. Your timesheet will say there was no location or photo, and your manager may ask you about it.',
    ],
  }
}

export interface Consent { version: number; agreed_at: string; location: boolean; photo: boolean }
/** Agreed to this version of the notice, covering everything that is switched on now. */
export function hasAgreed(consent: unknown, s: ClockSettings): boolean {
  const c = consent as Partial<Consent> | null | undefined
  return !!c && c.version === s.version && typeof c.agreed_at === 'string' && (!s.location || c.location === true) && (!s.photo || c.photo === true)
}

export function metres(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const rad = (d: number) => (d * Math.PI) / 180, R = 6_371_000
  const h = Math.sin(rad(bLat - aLat) / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(rad(bLng - aLng) / 2) ** 2
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)))
}

export type WhereIn = { lat: number; lng: number; accuracy: number } | 'refused' | 'unavailable' | null | undefined
export type ClockActionName = 'in' | 'break_start' | 'break_end' | 'out' | 'missed_out'
export interface WhereEntry { type: 'where'; action: ClockActionName; at: string; distance_m?: number; accuracy_m?: number; inside?: boolean; missing?: 'not_agreed' | 'refused' | 'unavailable' | 'poor_fix' | 'offline' }
export const POOR_FIX_M = 500

/** What is stored about where a tap was made: a distance, never a place. null when the check is off. */
export function whereEntry(s: ClockSettings, action: ClockActionName, at: string, where: WhereIn, agreed: boolean): WhereEntry | null {
  if (!s.location || s.lat === null || s.lng === null) return null
  const base = { type: 'where' as const, action, at }
  if (!agreed) return { ...base, missing: 'not_agreed' }
  if (!where || typeof where === 'string') return { ...base, missing: where === 'refused' ? 'refused' : 'unavailable' }
  if (![where.lat, where.lng, where.accuracy].every(Number.isFinite) || Math.abs(where.lat) > 90 || Math.abs(where.lng) > 180) return { ...base, missing: 'unavailable' }
  if (where.accuracy > POOR_FIX_M) return { ...base, missing: 'poor_fix', accuracy_m: Math.round(where.accuracy) }
  const d = metres(s.lat, s.lng, where.lat, where.lng)
  // The phone's own doubt is given to the person: inside if it could be inside.
  return { ...base, distance_m: Math.round(d / 10) * 10, accuracy_m: Math.round(where.accuracy), inside: d - where.accuracy <= s.radius_m }
}

export const far = (m: number) => (m < 1000 ? `about ${Math.max(50, Math.round(m / 50) * 50)} m` : `about ${(m / 1000).toFixed(1)} km`)
const DID: Record<string, string> = { in: 'Clocked in', break_start: 'Started a break', break_end: 'Came back from a break', out: 'Clocked out', missed_out: 'Finish time added' }
const MISSING: Record<string, string> = { not_agreed: 'they have not agreed to the location check', refused: 'the phone would not share it', unavailable: 'the phone could not get one', poor_fix: 'the phone was not sure enough of where it was', offline: 'it was offline' }
type Entry = Record<string, unknown>
const list = (raw: unknown): Entry[] => (Array.isArray(raw) ? raw.filter((e): e is Entry => !!e && typeof e === 'object') : [])

/** The lines an owner reads on a timesheet about how it was clocked. One line per kind. */
export function clockIssues(allowances: unknown, tz: string): Issue[] {
  const all = list(allowances), out: Issue[] = []
  const hm = (iso: unknown) => localWallClock(String(iso), tz).slice(11, 16)
  const off = all.filter(e => e.type === 'offline')
  if (off.length) {
    const tablet = all.some(e => e.type === 'source' && e.value === 'kiosk')
    out.push({ kind: 'offline', text: 'Clocked offline. ' + off.map(e => `${DID[String(e.action)] ?? 'Clocked'}: the ${tablet ? 'tablet' : 'phone'} said ${hm(e.device_at)}, it reached us at ${hm(e.received_at)}${e.clock_ahead ? " (its clock was ahead, so the arrival time was used)" : ''}${e.pin_checked === false ? ', PIN not checked' : ''}.`).join(' ') })
  }
  const where = all.filter(e => e.type === 'where') as unknown as WhereEntry[]
  const away = where.filter(w => w.inside === false)
  if (away.length) out.push({ kind: 'far_away', text: away.map(w => `${DID[w.action] ?? 'Clocked'} ${far(w.distance_m ?? 0)} from the venue.`).join(' ') + ' Was that expected?' })
  const none = where.filter(w => w.missing)
  if (none.length) out.push({ kind: 'no_location', text: none.map(w => `${DID[w.action] ?? 'Clocked'} with no location: ${MISSING[w.missing!] ?? 'none was given'}.`).join(' ') })
  const noPhoto = all.filter(e => e.type === 'photo' && e.missing)
  if (noPhoto.length) out.push({ kind: 'no_photo', text: noPhoto.map(e => `${DID[String(e.action)] ?? 'Clocked'} with no photo.`).join(' ') })
  return out
}
export const photosOf = (allowances: unknown): Array<{ action: string; at: string; path: string }> => list(allowances).filter(e => e.type === 'photo' && typeof e.path === 'string').map(e => ({ action: String(e.action), at: String(e.at), path: String(e.path) }))

// ── Buddy clock: plain rules, asked as questions ────────────────────────────────────────────────────────────────────────
export interface PunchFact {
  sheet_id: string; staff_member_id: string; name: string; action: 'in' | 'out'
  /** The instant, ISO. */
  at: string
  /** Venue wall clock 'YYYY-MM-DDTHH:MM'. */
  wall: string
  source: 'phone' | 'kiosk' | 'till'; device: string | null
  /** The rostered minute this punch belongs to ('HH:MM'), when there was a published shift. */
  planned: string | null
}
export interface Signal { kind: 'same_phone' | 'exact'; sheet_ids: string[]; staff_ids: string[]; question: string }
export const SAME_PHONE_SECONDS = 120
export const EXACT_RUN = 5
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'], MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const dayOf = (wall: string) => { const d = new Date(wall.slice(0, 10) + 'T12:00:00Z'); return `${WD[d.getUTCDay()]} ${d.getUTCDate()} ${MON[d.getUTCMonth()]}` }

export function buddySignals(punches: PunchFact[]): Signal[] {
  const out: Signal[] = [], seen = new Set<string>()
  // 1. Two people, one personal phone, moments apart. A shared tablet is expected to do this, so it is left out.
  const phone = punches.filter(p => p.source === 'phone' && p.device).sort((a, b) => a.at.localeCompare(b.at))
  for (let i = 0; i < phone.length; i++) for (let j = i + 1; j < phone.length; j++) {
    const a = phone[i], b = phone[j], gap = (Date.parse(b.at) - Date.parse(a.at)) / 1000
    if (gap > SAME_PHONE_SECONDS) break
    if (a.device !== b.device || a.staff_member_id === b.staff_member_id || a.action !== b.action) continue
    const k = [a.sheet_id, b.sheet_id].sort().join('|') + a.action
    if (seen.has(k)) continue
    seen.add(k)
    out.push({ kind: 'same_phone', sheet_ids: [a.sheet_id, b.sheet_id], staff_ids: [a.staff_member_id, b.staff_member_id], question: `${a.name} and ${b.name} clocked ${a.action} from the same phone ${gap < 60 ? Math.max(1, Math.round(gap)) + ' seconds' : 'about ' + Math.round(gap / 60) + ' minutes'} apart on ${dayOf(a.wall)}. Were both there?` })
  }
  // 2. A run of clock-ins on the exact rostered minute. People usually arrive a little early or late.
  const by = new Map<string, PunchFact[]>()
  for (const p of punches) if (p.action === 'in' && p.planned) by.set(p.staff_member_id, [...(by.get(p.staff_member_id) ?? []), p])
  for (const [, mine] of by) {
    const last = mine.sort((a, b) => a.at.localeCompare(b.at)).slice(-EXACT_RUN)
    if (last.length < EXACT_RUN || !last.every(p => p.wall.slice(11, 16) === p.planned)) continue
    out.push({ kind: 'exact', sheet_ids: last.map(p => p.sheet_id), staff_ids: [last[0].staff_member_id], question: `${last[0].name}'s last ${EXACT_RUN} clock-ins were each on the exact rostered minute. Most people are a few minutes either side. Is the clock being used at the door?` })
  }
  return out
}
