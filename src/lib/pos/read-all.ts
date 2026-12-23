import { businessNow } from '@/lib/date-au'
/**
 * POS-1 — the database hands back at most 1,000 rows however many are asked for, and says nothing about the rest.
 * The sales, cashier, commission, closures and register reports each added up the first 500 or 1,000 sales and called
 * it the total. These read every page. The query must have a fixed order (`.order('id')`).
 */
type Page<T> = PromiseLike<{ data: T[] | null; error: { message: string } | null }>
const PAGE = 1000

/** Throws when a page cannot be read: a total with a piece missing is worse than no total. */
export async function readAll<T>(page: (from: number, to: number) => Page<unknown>): Promise<T[]> {
  const out: T[] = []
  for (let at = 0; ; at += PAGE) {
    const { data, error } = await page(at, at + PAGE - 1)
    if (error) throw new Error(error.message)
    out.push(...((data ?? []) as T[]))
    if ((data ?? []).length < PAGE) return out
  }
}
/** The same for "rows belonging to these ids": a long list of ids does not fit in one address either. */
export async function readAllFor<T>(ids: string[], page: (some: string[], from: number, to: number) => Page<unknown>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < ids.length; i += 100) out.push(...await readAll<T>((a, b) => page(ids.slice(i, i + 100), a, b)))
  return out
}
/** The shop's own hour, "8 am". The register report printed the hour in London. */
export function venueHour(iso: string, tz?: string | null): string {
  return businessNow(tz, new Date(iso)).time.replace(/:\d\d/, '')
}
