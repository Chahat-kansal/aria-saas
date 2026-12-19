// FIX-MOBILE-2 (20 Dec 2026) — one client-side loader for dashboard pages that used to swallow
// errors (RULE 7) and could sit on "Loading…" forever. It times out, treats a non-OK response or an
// `{ error }` body as a failure, and throws an Error whose message is fit to show the owner.

export interface LoadJsonOptions {
  timeoutMs?: number
  /** Words for the thing being loaded, e.g. "your team list" — used in the timeout message. */
  what?: string
  init?: RequestInit
  fetchImpl?: typeof fetch
}

export async function loadJson<T = unknown>(url: string, opts: LoadJsonOptions = {}): Promise<T> {
  const { timeoutMs = 30000, what = 'this', init, fetchImpl = fetch } = opts
  const ctrl = new AbortController()
  const timer = setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    let r: Response
    try {
      r = await fetchImpl(url, { ...init, signal: ctrl.signal })
    } catch (e) {
      if ((e as { name?: string })?.name === 'AbortError') throw new Error(`Loading ${what} took too long.`)
      throw new Error(`Couldn’t reach the server to load ${what}.`)
    }
    const body = await r.json().catch(() => null) as (T & { error?: unknown }) | null
    if (!r.ok) {
      const msg = body && typeof body.error === 'string' ? body.error : `Request failed (${r.status})`
      throw new Error(msg)
    }
    if (body && typeof body === 'object' && typeof (body as { error?: unknown }).error === 'string') {
      throw new Error(String((body as { error: string }).error))
    }
    if (body === null) throw new Error(`The server sent an unreadable reply for ${what}.`)
    return body as T
  } finally {
    clearTimeout(timer)
  }
}
