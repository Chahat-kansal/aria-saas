/**
 * STALL-1 (1 Jan 2027) — the sign-in check waits only so long. At 20:47 that night four pages asked Supabase in the same second, one connection
 * hung, and each page waited 25 seconds until Vercel stopped it. A question that only reads is asked twice, 6 seconds each; anything that
 * changes something (a new token) is asked once. `watch.slow` says the answer never came, which is not the same as "nobody is signed in".
 */
export interface Watch { slow: boolean }
export const READ_MS = 6_000, WRITE_MS = 10_000, WHOLE_MS = 18_000

export function patientFetch(watch: Watch, ask: typeof fetch = (...a) => fetch(...a), readMs = READ_MS, writeMs = WRITE_MS): typeof fetch {
  return async (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase(), reads = method === 'GET' || method === 'HEAD'
    const once = (ms: number) => ask(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms) })
    try { const r = await once(reads ? readMs : writeMs); return r } catch (first) {
      if (!reads) { watch.slow = true; throw first }
      try { return await once(readMs) } catch (second) { watch.slow = true; throw second }
    }
  }
}

/**
 * STALL-2 (2 Jan 2027) — for a read the page can do without (the trial label). All such reads on one page share `LABEL_MS`, asked once each, and
 * giving up never marks the check as slow. Anything that changes something (a new token) still goes the patient way, so a token is never lost.
 */
export const LABEL_MS = 2_000
export function briefFetch(watch: Watch, ask: typeof fetch = (...a) => fetch(...a), ms = LABEL_MS): typeof fetch {
  const patient = patientFetch(watch, ask)
  let whole: AbortSignal | undefined
  return async (input, init) => {
    const method = (init?.method ?? 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') return patient(input, init)
    whole ??= AbortSignal.timeout(ms)
    return ask(input, { ...init, signal: init?.signal ? AbortSignal.any([init.signal, whole]) : whole })
  }
}

/** Shown instead of the login page when the check could not be made. It tries again by itself; nobody is let in and nobody is signed out. */
export const ONE_MOMENT = `<!doctype html><html lang="en-AU"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="3"><title>One moment</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf9f5;color:#1c2b22;font:17px/1.5 system-ui,sans-serif;text-align:center}main{padding:24px;max-width:320px}a{display:inline-block;margin-top:16px;padding:12px 20px;border-radius:999px;background:#2d5240;color:#fff;text-decoration:none}</style></head><body><main><p>This is taking longer than it should. You have not been signed out. Trying again in a few seconds.</p><a href="">Try now</a></main></body></html>`
