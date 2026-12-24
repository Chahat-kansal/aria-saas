/**
 * COLUMN-TRUTH (24 Dec 2026) — A REFUSED DATABASE CALL LEAVES A LINE IN THE LOG.
 *
 * supabase-js hands a refusal back as a value, and thousands of calls in this repo never look at it: a missing column
 * or a value the database rejects showed up as "nothing found" for months. Every server client shares the one fetch in
 * lib/supabase-fresh.ts; one call to this from there sees all of them. It changes no answer. It logs the table, the code
 * and the reason, never the filter values or the row (those can hold a customer's details), once per ten minutes.
 */
const lastLogged = new Map<string, number>()
const QUIET_MS = 10 * 60 * 1000

export async function logRefused(input: Parameters<typeof fetch>[0], init: RequestInit | undefined, res: Response): Promise<void> {
  if (res.ok) return
  try {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url)
    const at = url.pathname.match(/\/rest\/v1\/(.+)$/)
    if (!at) return // sign-in and files answer for themselves
    const body = await res.clone().json().catch(() => null) as { code?: string; message?: string } | null
    const code = body?.code ?? String(res.status)
    if (code === 'PGRST116') return // .single() found no row: a normal answer
    // `invalid input syntax for type uuid: "…"` quotes what was sent.
    const reason = String(body?.message ?? 'no reason given').replace(/(: )".*"$/, '$1(value hidden)').slice(0, 300)
    const key = `${init?.method ?? 'GET'} ${at[1]} ${code} ${reason}`
    const now = Date.now()
    if (now - (lastLogged.get(key) ?? 0) < QUIET_MS) return
    if (lastLogged.size > 500) lastLogged.clear()
    lastLogged.set(key, now)
    console.error(`[db refused] ${key.replace(` ${code} `, ` ${code}: `)}`)
  } catch { /* a log line must never break the answer */ }
}
