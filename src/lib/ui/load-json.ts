// FIX-MOBILE-2 (20 Dec 2026) — one client-side loader for dashboard pages that used to swallow
// errors (RULE 7) and could sit on "Loading…" forever. It times out, treats a non-OK response or an
// `{ error }` body as a failure, and throws an Error whose message is fit to show the owner.

export interface LoadJsonOptions {
  timeoutMs?: number
  /** Words for the thing being loaded, e.g. "your team list" — used in the timeout message. */
  what?: string
  init?: RequestInit
  fetchImpl?: typeof fetch
  /** M23 — this address can answer 200 with an `error` beside data still worth showing. The screen reads both. */
  partial?: boolean
}

/** `status`: 0 when the server was not reached, 408 for our own timeout, else the server's answer. M23 — what the cache decides on. */
export class LoadError extends Error {
  constructor(message: string, readonly status: number) { super(message); this.name = 'LoadError' }
}

export async function loadJson<T = unknown>(url: string, opts: LoadJsonOptions = {}): Promise<T> {
  const { timeoutMs = 30000, what = 'this', init, fetchImpl = fetch, partial = false } = opts
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    let r: Response
    try {
      r = await fetchImpl(url, { ...init, signal: ctrl.signal })
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') throw new LoadError(`Loading ${what} took too long.`, 408)
      throw new LoadError(`Couldn’t reach the server to load ${what}.`, 0)
    }
    const body = await r.json().catch(() => null) as (T & { error?: unknown }) | null
    if (!r.ok) {
      const msg = body && typeof body.error === 'string' ? body.error : `Request failed (${r.status})`
      throw new LoadError(msg, r.status)
    }
    if (!partial && body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string') {
      throw new LoadError(String((body as { error: string }).error), r.status)
    }
    if (body === null) throw new LoadError(`The server sent an unreadable reply for ${what}.`, r.status)
    return body as T
  } finally {
    clearTimeout(timer)
  }
}
