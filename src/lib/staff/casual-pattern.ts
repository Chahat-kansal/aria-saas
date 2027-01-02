import { supabaseAdmin } from '@/lib/supabase-admin'
import { addDaysYmd } from '@/lib/date-au'
import { resolveBusinessTimezone } from '@/lib/aria/business-timezone'
import { loadDoc, mutateDoc } from '@/lib/inbox/store'
import { loadTeamDays } from './rostered'
import { mondayOf, venueToday } from './schedule-week'

/**
 * MB12 — A CASUAL WHOSE WEEKS LOOK THE SAME. It says so, with the counts. It decides nothing.
 *
 * Read on fairwork.gov.au, 2 Jan 2027 ("Becoming a permanent employee", "Casual employment changes"): a casual may give
 * written notice after 6 months (12 in a small business) if they believe they are no longer casual; the employer answers
 * in writing within 21 days. Whether someone is casual turns on the real arrangement as a whole. A regular pattern is ONE
 * of the things weighed and on its own does not make somebody permanent. So this never says anyone "is" or "should be"
 * permanent, never works out a day somebody "must" be offered anything, and always points at Fair Work or an adviser.
 */
export const WEEKS = 26
export const MIN_WEEKS_WORKED = 20
export const SAME_DAY_SHARE = 0.8
export const FAIR_WORK = 'https://www.fairwork.gov.au/starting-employment/types-of-employees/casual-employees/becoming-a-permanent-employee'
export const SAYS = 'Regular weeks do not by themselves mean someone is not casual. Check with Fair Work or your adviser.'
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']
const DOC = 'casual_checked' as const
const AGAIN_AFTER = 182

export interface Casual { id: string; name: string; start_date: string | null }
export interface Regular { id: string; name: string; weeks: number; of: number; days: Array<{ day: string; weeks: number }>; text: string }

/** Pure. `shifts`: published shifts in the `weeks` whole weeks before `monday`, venue wall times. */
export function regularCasuals(people: Casual[], shifts: Array<{ staff_member_id: string | null; start_time: string }>, monday: string, weeks = WEEKS): Regular[] {
  const from = addDaysYmd(monday, -7 * weeks), out: Regular[] = []
  for (const p of people) {
    // Six months first. No start date on file: the shifts themselves have to cover it, which the count below asks for.
    if (p.start_date && p.start_date.slice(0, 10) > from) continue
    const worked = new Set<string>(), byDay = DAYS.map(() => new Set<string>())
    for (const s of shifts) {
      const d = s.start_time.slice(0, 10)
      if (s.staff_member_id !== p.id || d < from || d >= monday) continue
      const w = mondayOf(d); worked.add(w); byDay[(new Date(d + 'T00:00:00Z').getUTCDay() + 6) % 7].add(w)
    }
    if (worked.size < Math.min(MIN_WEEKS_WORKED, weeks)) continue
    const days = byDay.map((x, i) => ({ day: DAYS[i], weeks: x.size })).filter(x => x.weeks >= worked.size * SAME_DAY_SHARE)
    if (!days.length) continue
    const list = days.map(x => `${x.day} in ${x.weeks}`), said = list.length === 1 ? list[0] : list.slice(0, -1).join(', ') + ' and ' + list[list.length - 1]
    out.push({ id: p.id, name: p.name, weeks: worked.size, of: weeks, days, text: `On the roster in ${worked.size} of the last ${weeks} weeks: ${said}.` })
  }
  return out.sort((a, b) => b.weeks - a.weeks || a.name.localeCompare(b.name))
}

interface Doc { looked: Record<string, string> }
const normalise = (raw: unknown): Doc => { const l = (raw as Doc | null)?.looked; return { looked: l && typeof l === 'object' ? Object.fromEntries(Object.entries(l).filter(([, v]) => typeof v === 'string')) : {} } }

export async function readRegularCasuals(bid: string, now = new Date()): Promise<Regular[]> {
  const tz = await resolveBusinessTimezone(bid), today = venueToday(tz, now), monday = mondayOf(today)
  const { data, error } = await supabaseAdmin.from('staff_members').select('id, first_name, last_name, start_date').eq('business_id', bid).eq('employment_type', 'casual').eq('status', 'active')
  if (error) throw new Error('staff_members read failed: ' + error.message)
  const people = (data ?? []) as Array<{ id: string; first_name: string | null; last_name: string | null; start_date: string | null }>
  if (!people.length) return [] // nobody casual: half a year of rosters is not read for nothing
  const [team, doc] = await Promise.all([loadTeamDays(bid, addDaysYmd(monday, -7 * WEEKS), addDaysYmd(monday, -1), tz), loadDoc(bid, DOC).then(d => normalise(d.config))])
  const found = regularCasuals(people.map(p => ({ id: p.id, name: [p.first_name, p.last_name].filter(Boolean).join(' '), start_date: p.start_date })), team.shifts.filter(s => s.published && !s.declined_at), monday)
  return found.filter(f => !doc.looked[f.id] || doc.looked[f.id] < addDaysYmd(today, -AGAIN_AFTER))
}
/** "I have looked at this": quiet for that person for six months. */
export async function markLooked(bid: string, staffId: string, now = new Date()): Promise<void> {
  const today = venueToday(await resolveBusinessTimezone(bid), now)
  await mutateDoc(bid, DOC, normalise, d => ({ doc: { looked: { ...d.looked, [staffId]: today } } }))
}
