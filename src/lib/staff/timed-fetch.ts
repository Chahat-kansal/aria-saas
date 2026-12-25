/**
 * TEAM-8 — fetch for the staff app, where the signal goes in the cool room. It always answers: within 12 seconds for a save, 25 for a read, so a
 * button never says "Sending…" for good and a page never waits without a word. A save that got no answer may still have arrived, and the
 * sentence says so. Longer waits are only for what is slow when the signal is good: a photo or file, an answer a model writes, and the owner's inbox,
 * which shares the button. Everything stops at once when the phone itself says it is offline.
 */
export const SAVE_MS = 12_000, READ_MS = 25_000, FILE_MS = 60_000, MODEL_MS = 35_000
/** How long this one may take. */
export function patience(url: string, init: RequestInit): number {
  if ((init.method ?? 'GET').toUpperCase() === 'GET') return READ_MS
  if (typeof FormData !== 'undefined' && init.body instanceof FormData) return FILE_MS
  if (!url.startsWith('/api/staff')) return FILE_MS
  return url.startsWith('/api/staff/portal/ask') || (typeof init.body === 'string' && init.body.startsWith('{"do":"translate"')) ? MODEL_MS : SAVE_MS
}
export const NO_SIGNAL = 'No connection. Check your signal and try again.'
export const NO_ANSWER = 'No answer yet, so this may or may not have gone through. Check before you send it again.'

export async function timedFetch(url: string, init: RequestInit = {}, ms?: number): Promise<Response> {
  const save = (init.method ?? 'GET').toUpperCase() !== 'GET'
  const stop = new AbortController(); let late = false
  const timer = setTimeout(() => { late = true; stop.abort() }, ms ?? patience(url, init)), off = () => stop.abort()
  if (typeof window !== 'undefined') window.addEventListener('offline', off)
  try {
    const r = await fetch(url, { ...init, signal: stop.signal })
    // The words can stall after the first line has arrived, so they are waited for inside the same time.
    const words = await r.arrayBuffer()
    return new Response([204, 205, 304].includes(r.status) ? null : words, { status: r.status, statusText: r.statusText, headers: r.headers })
  } catch {
    const error = late && save ? NO_ANSWER : NO_SIGNAL
    return new Response(JSON.stringify({ error, no_answer: true }), { status: 408, headers: { 'Content-Type': 'application/json' } })
  } finally {
    clearTimeout(timer)
    if (typeof window !== 'undefined') window.removeEventListener('offline', off)
  }
}
/** A read that either has its answer or does not. null = could not load; never an empty answer in its place. */
export async function readOr<T>(url: string): Promise<T | null> {
  const r = await timedFetch(url)
  return r.ok ? await r.json().catch(() => null) as T | null : null
}
