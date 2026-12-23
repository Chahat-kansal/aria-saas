/**
 * CLOCK-MIN-1 (24 Dec 2026, founder's phone: "how's that 307 dollars for 0.1 hours??").
 *
 * A casual is paid at least the award's shortest shift each time they are brought in. It was added to every clock
 * record, so five taps of a minute or two each became five full minimum shifts, on the Staff page and in a pay run.
 *
 * Records of one person less than an hour apart are ONE coming to work: the minimum is measured against their total
 * and any top-up is paid once, on the last. A visit of under ten minutes in all is almost always someone trying the
 * clock: it is paid for the time on it, and the owner is asked, because a person sent straight home IS owed the minimum.
 */
export const SAME_VISIT_MIN = 60
export const JUST_A_TAP_MIN = 10

export interface Visit { /** Paid hours of the visit already counted on its earlier records. */ already: number; /** The minimum is looked at on the visit's last record only. */ last: boolean; /** Under ten minutes in all. */ tap: boolean }
interface Rec { staff_member_id: string | null; clock_in: string; clock_out: string | null; hours_worked?: number | null; break_minutes?: number | null; break_type?: string | null }

const paidHours = (r: Rec) => r.hours_worked != null && Number(r.hours_worked) > 0 ? Number(r.hours_worked) : Math.max(0, (Date.parse(r.clock_out!) - Date.parse(r.clock_in)) / 3600_000 - (r.break_type === 'paid' ? 0 : Number(r.break_minutes) || 0) / 60)

export function visits<T extends Rec>(records: T[]): Map<T, Visit> {
  const out = new Map<T, Visit>(), people = new Map<string, T[]>()
  for (const r of records) if (r.staff_member_id && r.clock_out) people.set(r.staff_member_id, [...(people.get(r.staff_member_id) ?? []), r])
  const close = (g: T[]) => {
    let sum = 0
    const tap = g.reduce((t, r) => t + (Date.parse(r.clock_out!) - Date.parse(r.clock_in)), 0) < JUST_A_TAP_MIN * 60_000
    g.forEach((r, i) => { out.set(r, { already: sum, last: i === g.length - 1, tap }); sum += paidHours(r) })
  }
  for (const rows of people.values()) {
    let g: T[] = []
    for (const r of [...rows].sort((a, b) => Date.parse(a.clock_in) - Date.parse(b.clock_in))) {
      if (g.length && Date.parse(r.clock_in) - Date.parse(g[g.length - 1].clock_out!) >= SAME_VISIT_MIN * 60_000) { close(g); g = [] }
      g.push(r)
    }
    if (g.length) close(g)
  }
  return out
}

/** The minimum still to be met on this record; null when none is. No visit given = the record stands alone, as before. */
export function minimumLeft(min: number | null, v: Visit | undefined): number | null {
  if (min === null || !v) return min
  return v.tap || !v.last ? null : Math.max(0, min - v.already)
}
