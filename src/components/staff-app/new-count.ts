/** TEAM-8 — the number on the Inbox tab. Whoever knows it says it here (Home's answer, the inbox after something is opened), and the tab shows that, so the two never differ. */
import { LoadError, loadJson } from '@/lib/ui/load-json'

const EVENT = 'aria-staff-new'
export const saysNew = (total: number) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENT, { detail: total })) }
export const onNew = (f: (total: number) => void) => { const h = (e: Event) => f(Number((e as CustomEvent<number>).detail) || 0); window.addEventListener(EVENT, h); return () => window.removeEventListener(EVENT, h) }
/** Ask the server and say it. false = it could not be read: the last number known stays, and the shell says so. */
export async function askNew(): Promise<boolean> {
  try {
    const j = await loadJson<{ chat: number; notices: number }>('/api/staff/portal/inbox?count=1', { timeoutMs: 12_000 }); saysNew(j.chat + j.notices); return true
  } catch (e) { return e instanceof LoadError && (e.status === 401 || e.status === 403) }
}
