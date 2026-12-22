/**
 * STEAL-1 P1 — who signed this member up. PURE: the reads live in join-credit-store.ts.
 *
 * The rule is one sentence: name a person only when the record names them. A signed-in till user is
 * that record. With nobody signed in, one single person clocked in at the venue is too, and the basis
 * says so. Two people on shift, the owner's own login, or nobody clocked in all stay unnamed.
 */
import { businessToday } from '@/lib/date-au'

export type StaffRef = { kind: 'staff_member' | 'pos_user'; id: string }
export type CreditBasis = 'till_login' | 'only_person_on_shift' | 'owner_login' | 'unknown'
export interface JoinCredit { v: 1; channel: 'till' | 'kiosk'; basis: CreditBasis; staff: StaffRef | null; at: string }

export interface ShiftRow { staff_member_id: string | null; staff_id: string | null; clock_in: string }

/** A clock-in older than this is a forgotten clock-out, not a person on shift. */
export const MAX_SHIFT_HOURS = 16

export function decideCredit(input: {
  channel: 'till' | 'kiosk'
  /** The till's signed-in user, already checked against this venue's active POS users. */
  tillUser: { id: string; staff_member_id: string | null } | null
  /** What the till said about itself: 'owner', an id, or null when nobody is signed in. */
  tillClaim: string | null
  openShifts: ShiftRow[]
  now: Date
}): JoinCredit {
  const at = input.now.toISOString()
  const base = { v: 1 as const, channel: input.channel, at }
  if (input.channel === 'till' && input.tillClaim) {
    if (input.tillClaim === 'owner') return { ...base, basis: 'owner_login', staff: null }
    // An id that did not check out is not an invitation to look for somebody else.
    if (!input.tillUser) return { ...base, basis: 'unknown', staff: null }
    const staff: StaffRef = input.tillUser.staff_member_id
      ? { kind: 'staff_member', id: input.tillUser.staff_member_id }
      : { kind: 'pos_user', id: input.tillUser.id }
    return { ...base, basis: 'till_login', staff }
  }
  const oldest = input.now.getTime() - MAX_SHIFT_HOURS * 3_600_000
  const open = input.openShifts.filter(s => {
    const t = new Date(s.clock_in).getTime()
    return t <= input.now.getTime() && t >= oldest
  })
  // Every open shift counts as a person, including one whose staff record is missing: "one named
  // person plus one unnamed" is two people.
  const people = new Set(open.map(s => s.staff_member_id ?? 'legacy:' + (s.staff_id ?? '?')))
  const only = people.size === 1 ? open[0].staff_member_id : null
  return only
    ? { ...base, basis: 'only_person_on_shift', staff: { kind: 'staff_member', id: only } }
    : { ...base, basis: 'unknown', staff: null }
}

export function readCredit(customFields: unknown): JoinCredit | null {
  const c = customFields && typeof customFields === 'object' ? (customFields as Record<string, unknown>).join_credit : null
  if (!c || typeof c !== 'object') return null
  const r = c as Record<string, unknown>
  if (r.v !== 1 || (r.channel !== 'till' && r.channel !== 'kiosk')) return null
  const s = r.staff as Record<string, unknown> | null | undefined
  const staff = s && (s.kind === 'staff_member' || s.kind === 'pos_user') && typeof s.id === 'string'
    ? { kind: s.kind, id: s.id } as StaffRef : null
  const basis = (['till_login', 'only_person_on_shift', 'owner_login', 'unknown'] as const).find(b => b === r.basis) ?? 'unknown'
  return { v: 1, channel: r.channel, basis, staff, at: String(r.at ?? '') }
}

export interface MemberRow { id: string; created_at: string; source: string | null; custom_fields: unknown }
export interface JoinCounts { joined: number; came_back: number; later_purchases: number }
export interface StaffJoinRow extends JoinCounts { key: string; name: string; from_shift: number }
export interface JoinReport {
  /** Alphabetical on purpose. This is a record of who signed people up, not a ranking. */
  staff: StaffJoinRow[]
  owner: JoinCounts
  not_named: JoinCounts
  on_their_own: JoinCounts
  /** Added before this was recorded, while it was off, or by an import. */
  no_record: JoinCounts
}

const SELF_SOURCES = new Set(['loyalty_enrol', 'loyalty_network', 'online_order'])
const zero = (): JoinCounts => ({ joined: 0, came_back: 0, later_purchases: 0 })

/**
 * "Came back" = a completed purchase on a LATER venue day than the day they joined. The purchase they
 * joined during is not a return visit, so it is never counted as one.
 */
export function buildJoinReport(
  members: MemberRow[], sales: Array<{ customer_id: string; created_at: string }>,
  names: Map<string, string>, tz?: string | null,
): JoinReport {
  const day = (iso: string) => businessToday(tz, new Date(iso))
  const byCustomer = new Map<string, string[]>()
  for (const s of sales) {
    const list = byCustomer.get(s.customer_id)
    if (list) list.push(day(s.created_at)); else byCustomer.set(s.customer_id, [day(s.created_at)])
  }
  const staff = new Map<string, StaffJoinRow>()
  const out: JoinReport = { staff: [], owner: zero(), not_named: zero(), on_their_own: zero(), no_record: zero() }
  for (const m of members) {
    const credit = readCredit(m.custom_fields)
    let bucket: JoinCounts
    const key = credit?.staff ? credit.staff.kind + ':' + credit.staff.id : null
    const name = key ? names.get(key) : undefined
    if (credit && key && name) {
      let row = staff.get(key)
      if (!row) { row = { key, name, from_shift: 0, ...zero() }; staff.set(key, row) }
      if (credit.basis === 'only_person_on_shift') row.from_shift++
      bucket = row
    } else if (credit?.basis === 'owner_login') bucket = out.owner
    else if (credit) bucket = out.not_named
    else if (SELF_SOURCES.has(m.source ?? '')) bucket = out.on_their_own
    else bucket = out.no_record
    const joinedOn = day(m.created_at)
    const later = (byCustomer.get(m.id) ?? []).filter(d => d > joinedOn).length
    bucket.joined++
    bucket.later_purchases += later
    if (later > 0) bucket.came_back++
  }
  out.staff = Array.from(staff.values()).sort((a, b) => a.name.localeCompare(b.name))
  return out
}
