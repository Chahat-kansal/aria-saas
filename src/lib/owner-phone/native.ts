/**
 * ARIA-PHONE-1 — talking to the Android app (android/ in this repo).
 *
 * Inside the Android app the page gets `window.AriaPhone`, a message port Android gives ONLY to Aria's
 * own address. In a normal browser it is absent and every call here answers null, so the web version
 * never depends on it.
 */
export interface InstalledApp { pkg: string; label: string; icon: string }
interface Port { postMessage(m: string): void; onmessage: ((e: MessageEvent) => void) | null }
declare global { interface Window { AriaPhone?: Port } }

export const isNative = () => typeof window !== 'undefined' && !!window.AriaPhone

let next = 1
const waiting = new Map<number, (v: unknown) => void>()

export function native<T = unknown>(cmd: string, arg?: unknown, timeoutMs = 8000): Promise<T | null> {
  const port = typeof window === 'undefined' ? undefined : window.AriaPhone
  if (!port) return Promise.resolve(null)
  port.onmessage = e => {
    try {
      const m = JSON.parse(String(e.data)) as { id: number; result: unknown }
      waiting.get(m.id)?.(m.result)
      waiting.delete(m.id)
    } catch { /* not one of ours */ }
  }
  const id = next++
  return new Promise(resolve => {
    const t = setTimeout(() => { waiting.delete(id); resolve(null) }, timeoutMs)
    waiting.set(id, v => { clearTimeout(t); resolve((v ?? null) as T | null) })
    port.postMessage(JSON.stringify({ id, cmd, arg: arg ?? null }))
  })
}
