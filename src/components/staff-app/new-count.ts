/** TEAM-8 — the number on the Inbox tab. Whoever knows it says it here (Home's answer, the inbox after something is opened), and the tab shows that, so the two never differ. */
import { loadJson } from '@/lib/ui/load-json'

const EVENT = 'aria-staff-new'
export const saysNew = (total: number) => { if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(EVENT, { detail: total })) }
export const onNew = (f: (total: number) => void) => { const h = (e: Event) => f(Number((e as CustomEvent<number>).detail) || 0); window.addEventListener(EVENT, h); return () => window.removeEventListener(EVENT, h) }
/** Ask the server and say it. A failed ask changes nothing: the last number known stays. */
export async function askNew(): Promise<void> { try { saysNew((await loadJson<{ count: { total: number } }>('/api/staff/portal/notices?count=1')).count.total) } catch { /* the last number stays */ } }
