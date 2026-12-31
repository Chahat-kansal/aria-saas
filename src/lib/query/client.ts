import { QueryCache, QueryClient, type Query } from '@tanstack/react-query'
import { API_ERROR_EVENT } from '@/lib/api/client'
import { loadJson } from '@/lib/ui/load-json'
import { afterTheRest, counted } from './turn'

/**
 * M23 — the one cache behind every screen's reads. Rules, each held by query.test.ts:
 *  - a key always starts with the business id, so one venue's figures can never be shown under another's name;
 *  - switching business or signing out empties it (QueryProvider);
 *  - a read that fails is shown: by the screen when it says so (`quiet`), else as one toast;
 *  - a read may be tried again when the line drops or the server falls over. A write never is: writes do not pass
 *    through here at all (saveFetch sends them once), and a read that costs money is not repeated either.
 */
export interface ReadOptions {
  /** Words for the thing being read, e.g. "your roster". Used in the message when it fails. */
  what?: string
  /** For the few reads that are a POST. Sent as JSON; part of the key. */
  body?: unknown
  /** This read can cost money (a model writes the answer). Asked for on opening, never again on its own: not on coming back to the app, not after a save, not after a failure. Kept for five minutes. */
  costly?: boolean
  /** The screen shows this failure itself, so no toast. 'first': only while it has nothing to show; once it has, a failed second read is still a toast. */
  quiet?: boolean | 'first'
  timeoutMs?: number
  /** The address can answer 200 with an `error` beside data still worth showing; the screen reads both. Without it that is a failure. */
  partial?: boolean
}

/** Two askers inside this time get one answer. After it, the kept answer is shown at once and read again behind it. */
export const FRESH_MS = 10_000

export const readKey = (businessId: string, url: string, body?: unknown) => ['aria', businessId, url, ...(body === undefined ? [] : [body])] as const

export function runRead<T>(url: string, o: ReadOptions = {}): Promise<T> {
  return loadJson<T>(url, {
    what: o.what, timeoutMs: o.timeoutMs, partial: o.partial,
    init: o.body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(o.body) },
  })
}

/** An answer that cost money is kept longer: opening the dashboard twice in five minutes is one briefing, not two. The page's own Refresh still asks. */
export const FRESH_COSTLY_MS = 5 * 60_000

/** What useRead and useReader hand to the cache, in one place so both keep the same rules. */
export const readQuery = <T>(businessId: string, url: string, o: ReadOptions = {}) => ({
  queryKey: readKey(businessId, url, o.body), queryFn: () => (o.costly ? afterTheRest : counted)(() => runRead<T>(url, o)), staleTime: o.costly ? FRESH_COSTLY_MS : FRESH_MS, meta: { costly: !!o.costly, quiet: o.quiet ?? false, what: o.what },
})

const statusOf = (e: unknown) => (e as { status?: number } | null)?.status
const costly = (q: Query) => q.meta?.costly === true
/** The line dropped (0) or the server fell over. A refusal, a missing page or our own timeout will not change by asking again. */
export const worthAnotherTry = (e: unknown) => { const s = statusOf(e); return s === 0 || (s !== undefined && s >= 500) }

export function newQueryClient(o: { onSignedOut?: () => void; retryDelayMs?: number } = {}): QueryClient {
  let toldAt = -Infinity
  const client: QueryClient = new QueryClient({
    queryCache: new QueryCache({
      onError: (e, q) => {
        if (statusOf(e) === 401) { o.onSignedOut?.(); return }
        if (q.meta?.quiet === true || (q.meta?.quiet === 'first' && q.state.data === undefined) || typeof window === 'undefined') return
        // A bad line fails ten widgets at once. One toast says it; ten would hide the page.
        if (Date.now() - toldAt < 5000) return
        toldAt = Date.now()
        const why = e instanceof Error && e.message ? e.message : 'Some of this page could not be read.'
        window.dispatchEvent(new CustomEvent(API_ERROR_EVENT, { detail: { message: q.state.data === undefined ? why : why + ' You are seeing what was read before.' } }))
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: FRESH_MS, gcTime: 5 * 60_000, networkMode: 'always',
        retry: (n, e) => n < 2 && worthAnotherTry(e), retryDelay: n => (o.retryDelayMs ?? 600) * (n * 2 + 1),
        refetchOnReconnect: q => !costly(q), refetchOnWindowFocus: q => !costly(q),
      },
      mutations: { retry: false },
    },
  })
  return client
}

/**
 * After a save: every open screen reads again now, and every other kept answer is read again when it is next opened.
 * A read already on its way may carry the old answer, so it is dropped, not joined. Resolves once everything is marked
 * old, without waiting for the new answers, so a button's "Saving…" is not held up by them.
 */
export async function refreshAll(client: QueryClient): Promise<void> {
  await client.cancelQueries({ predicate: q => !costly(q) && q.state.fetchStatus === 'fetching' })
  void client.invalidateQueries({ predicate: q => !costly(q) })
}
