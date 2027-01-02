/**
 * TEAM-2 — the clock with no signal: taps kept on this device and sent when the connection is back.
 *
 * The queue lives in IndexedDB ("aria-staff" / "clock"), the same store public/staff-sw.js reads, so a tap can be sent
 * by the page or, on browsers with Background Sync, by the service worker after the app has been closed. Each tap has an
 * id made here, and the server records an id once, so sending twice is safe. Browser only.
 */
import { isNewer, QUEUE_VERSION } from '@/lib/offline-version'

export type TapAction = 'in' | 'break_start' | 'break_end' | 'out'
export interface Tap {
  id: string
  url: string
  headers?: Record<string, string>
  body: Record<string, unknown>
  action: TapAction
  device_at: string
  /** Whose tap, for a shared tablet's list. */
  who?: string
  /** M78 — the shape it was kept in. public/staff-sw.js checks the same number. */
  v?: number
  done?: boolean; ok?: boolean; said?: string; settled_at?: string
}
export type ClockNow = 'out' | 'working' | 'on_break' | 'missed_out'

/** What the screen should show while taps are still waiting to be sent. A tap that does not fit is ignored, as the server would refuse it. */
export function stateAfter(server: ClockNow, waiting: Array<{ action: TapAction }>): ClockNow {
  let s = server
  for (const t of waiting) {
    if (t.action === 'in' && s === 'out') s = 'working'
    else if (t.action === 'break_start' && s === 'working') s = 'on_break'
    else if (t.action === 'break_end' && s === 'on_break') s = 'working'
    else if (t.action === 'out' && (s === 'working' || s === 'on_break')) s = 'out'
  }
  return s
}
/** Would this tap be refused given what is already waiting? Stops a second "Clock in" being queued. */
export const fits = (now: ClockNow, action: TapAction) => stateAfter(now, [{ action }]) !== now

export const newId = (): string => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID()
  : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, c => (Number(c) ^ (Math.random() * 16 >> Number(c) / 4)).toString(16)))

/** A name for this phone, made once and kept on it. It lets the owner be asked when two people clock from one phone. Not tied to a person. */
export function deviceId(): string {
  try { const k = 'aria-staff-device'; let v = localStorage.getItem(k); if (!v) { v = newId(); localStorage.setItem(k, v) } return v } catch { return '' }
}

function db(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('aria-staff', 1)
    open.onupgradeneeded = () => { if (!open.result.objectStoreNames.contains('clock')) open.result.createObjectStore('clock', { keyPath: 'id' }) }
    open.onsuccess = () => resolve(open.result)
    open.onerror = () => reject(open.error)
  })
}
const tx = async <T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> => {
  const d = await db()
  return new Promise((resolve, reject) => { const t = d.transaction('clock', mode), r = run(t.objectStore('clock')); t.oncomplete = () => resolve(r.result); t.onerror = () => reject(t.error) })
}
export const allTaps = async (): Promise<Tap[]> => { try { return ((await tx('readonly', s => s.getAll())) as Tap[]).sort((a, b) => String(a.device_at ?? '').localeCompare(String(b.device_at ?? ''))) } catch { return [] } }
export const waitingTaps = async (): Promise<Tap[]> => (await allTaps()).filter(t => !t.done)
export const forget = async (id: string): Promise<void> => { try { await tx('readwrite', s => s.delete(id)) } catch { /* nothing kept */ } }

/**
 * Ask the browser to send the queue even if this page is closed (Android). Never waited on: where there is no service worker
 * (blocked, not supported, not yet installed) `serviceWorker.ready` never answers, and a clock button must not hang on it.
 */
function askBrowserToSend(): void {
  try {
    void navigator.serviceWorker?.getRegistration('/staff/').then(reg => (reg as (ServiceWorkerRegistration & { sync?: { register: (tag: string) => Promise<void> } }) | undefined)?.sync?.register('staff-clock')).catch(() => undefined)
  } catch { /* the page sends it when it is next open */ }
}

/** Keep a tap on the device. Returns false when the device cannot keep it (private mode with storage off). */
export async function keepTap(t: Tap): Promise<boolean> {
  try { await tx('readwrite', s => s.put({ ...t, v: QUEUE_VERSION.clock })) } catch { return false }
  askBrowserToSend()
  return true
}

/**
 * A clock tap sent now, given 10 seconds. A phone with bars but no real connection would otherwise sit on "Saving…" for a minute;
 * null means "could not reach the server", and the caller keeps the tap on the device. Safe to send again: the server records an id once.
 */
export async function postTap(url: string, body: unknown, headers: Record<string, string> = {}, ms = 10_000): Promise<Response | null> {
  const stop = new AbortController(), timer = setTimeout(() => stop.abort(), ms)
  try { return await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body), signal: stop.signal }) } catch { return null } finally { clearTimeout(timer) }
}

/** M78 — kept by a newer version of the app. It stays here, and the screen says to open the app again. */
export const tooNew = (t: Tap): boolean => isNewer('clock', t)

let sending: Promise<number> | null = null
/**
 * Send what is waiting, oldest first. Stops at the first one that cannot reach the server. Returns how many were settled.
 * `mine` picks whose taps this screen may send: a phone sends only the signed-in person's, the wall tablet only its own.
 */
export function sendWaiting(mine: (t: Tap) => boolean = () => true): Promise<number> {
  if (sending) return sending
  sending = (async () => {
    let n = 0
    for (const t of (await waitingTaps()).filter(mine)) {
      if (tooNew(t)) break // in order: nothing after it goes before it
      let r: Response
      try { r = await fetch(t.url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(t.headers ?? {}) }, body: JSON.stringify(t.body) }) } catch { break }
      if (r.status >= 500 || r.status === 401) break
      const j = await r.json().catch(() => ({})) as { error?: string }
      try { await tx('readwrite', s => s.put({ ...t, done: true, ok: r.ok, said: r.ok ? '' : j.error ?? 'This was not accepted.', settled_at: new Date().toISOString() })) } catch { break }
      n++
    }
    return n
  })().finally(() => { sending = null })
  return sending
}
