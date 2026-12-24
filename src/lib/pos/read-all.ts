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

/** Far past any real list: a read that gets here is asking the wrong question, and must not run until the server stops it. */
const MAX_ROWS = 500_000
type Answer<T> = { data: T[] | null; error: { message: string; code?: string } | null; count?: number | null }
type Query<T> = { range: (from: number, to: number) => PromiseLike<Answer<T>> }
/**
 * COLUMN-TRUTH — the same reading, for a query that is already written: `await allRows(db.from(…).select(…)….order('id'))`
 * answers `{ data, error }` like the query did, so the code around it does not change. All the rows or none: a page that
 * cannot be read gives `data: null` and the error (which is logged, because many callers do not look), never a short list.
 */
export async function allRows<T>(query: Query<T>): Promise<Answer<T>> {
  const out: T[] = []
  let count: number | null = null
  for (let at = 0; ; at += PAGE) {
    if (at >= MAX_ROWS) {
      console.error('[read-all] stopped: more than', MAX_ROWS, 'rows')
      return { data: null, error: { message: `more than ${MAX_ROWS} rows` }, count: null }
    }
    const res = await query.range(at, at + PAGE - 1)
    if (res.error) {
      console.error('[read-all] stopped at row', at, res.error.message)
      return { data: null, error: res.error, count: null }
    }
    if (at === 0) count = res.count ?? null
    out.push(...(res.data ?? []))
    if ((res.data ?? []).length < PAGE) return { data: out, error: null, count }
  }
}
/** For "rows belonging to these ids", 100 ids to a request: a long list does not fit in one address, and fails. */
export async function allRowsFor<T>(ids: readonly unknown[], query: (some: string[]) => Query<T>): Promise<Answer<T>> {
  const list = [...new Set(ids)].filter(id => id != null) as string[]
  const out: T[] = []
  for (let i = 0; i < list.length; i += 100) {
    const res = await allRows(query(list.slice(i, i + 100)))
    if (res.error) return res
    out.push(...(res.data ?? []))
  }
  return { data: out, error: null, count: out.length }
}
/** `await orStop(allRows(…))` for money: a figure that goes to a bank, an accountant, the ATO or Xero stops here instead of becoming $0. */
export async function orStop<T>(read: Promise<Answer<T>>): Promise<Answer<T>> {
  const res = await read
  if (res.error) throw new Error('not everything could be read, so no figure was made: ' + res.error.message)
  return res
}
