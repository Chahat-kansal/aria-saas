/** M150 — "3 years here today". From the start date on the person's own record, for a week from the day. A person can switch theirs off. No points, no ranking. PURE. */
import { addDaysYmd } from '@/lib/date-au'
export interface Years { id: string; name: string; years: number; on: string }
export interface YearsPerson { id: string; name: string; start_date: string | null; end_date?: string | null; status?: string | null; custom_fields?: unknown }

export const yearsOff = (customFields: unknown): boolean => (customFields as { years?: { off?: boolean } } | null)?.years?.off === true
export function yearsNow(people: YearsPerson[], today: string): Years[] {
  return people.flatMap(p => {
    const s = p.start_date?.slice(0, 10) ?? ''
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || (p.status && p.status !== 'active') || (p.end_date && p.end_date.slice(0, 10) < today) || yearsOff(p.custom_fields)) return []
    // The one that started it: this year's day, or last year's when the week runs over New Year. 29 February is kept on the 28th.
    for (const y of [Number(today.slice(0, 4)), Number(today.slice(0, 4)) - 1]) {
      const md = s.slice(5) === '02-29' && new Date(Date.UTC(y, 1, 29)).getUTCMonth() !== 1 ? '02-28' : s.slice(5), on = `${y}-${md}`, years = y - Number(s.slice(0, 4))
      if (years >= 1 && on <= today && today <= addDaysYmd(on, 6)) return [{ id: p.id, name: p.name, years, on }]
    }
    return []
  }).sort((a, b) => b.on.localeCompare(a.on) || a.name.localeCompare(b.name))
}
