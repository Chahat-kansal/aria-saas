/**
 * M23 — nothing in the app calls this any more: useRead / useReader (lib/query) share a running request, and more. Use those.
 * Kept because a branch in flight may still import it.
 *
 * SPEED-1 — one request for one question.
 *
 * The dashboard shell mounts the sidebar twice (desktop, and the phone drawer), and two widgets on the
 * staff page ask for the same day's timesheets. Each copy sent its own request, and the browser holds
 * the second identical GET back until the first has finished (production log, 22 Dec 2026: every
 * duplicate starts just after its twin ends) — so the second copy, the one a phone shows, took twice
 * as long as it needed to.
 *
 * Callers that ask while the same request is still running share its answer. NOTHING IS KEPT once it
 * has finished: the next ask always goes to the server, so no figure is ever older than before.
 */
const running = new Map<string, Promise<unknown>>()

export function shareRequest<T>(key: string, load: () => Promise<T>): Promise<T> {
  const current = running.get(key)
  if (current) return current as Promise<T>
  const p: Promise<T> = load().finally(() => { if (running.get(key) === p) running.delete(key) })
  running.set(key, p)
  return p
}

/**
 * Call after a write, before reading again: a request that started BEFORE the write may carry the old
 * answer, so the next ask must not join it. (Its earlier callers still get their reply.)
 */
export function forgetRunning(keyPrefix: string): void {
  for (const k of [...running.keys()]) if (k.startsWith(keyPrefix)) running.delete(k)
}
