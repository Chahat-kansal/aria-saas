'use client'
/** M222 — a sale refused at the till is written down, with or without a signal. It never touches a sale: it is sent on the side. */
import { saveFetch } from '@/lib/api/save-fetch'
import type { RefusedWhy } from './age'

const KEY = 'aria_till_refusals_v1'
interface Waiting { ref: string; at: string; why: RefusedWhy; items: string[]; business_id: string }
const read = (): Waiting[] => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? '[]'); return Array.isArray(v) ? v : [] } catch { return [] } }
const keep = (w: Waiting[]) => { try { localStorage.setItem(KEY, JSON.stringify(w.slice(-200))) } catch { /* no room: it is still sent now */ } }
let busy = false
export async function sendRefusals(): Promise<void> {
  if (busy) return
  busy = true
  try {
    for (const w of read()) {
      const r = await saveFetch('/api/pos/age-refusals', { method: 'POST', inline: true, alone: true, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(w) })
      if (r.status >= 500 || r.status === 401) break // later
      if (r.status === 409) continue // it belongs to the other shop: sent when that one is open
      keep(read().filter(x => x.ref !== w.ref))
    }
  } finally { busy = false }
}
export function noteRefusal(businessId: string, why: RefusedWhy, items: string[]) {
  const ref = typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)
  keep([...read(), { ref, at: new Date().toISOString(), why, items, business_id: businessId }])
  void sendRefusals()
}
if (typeof window !== 'undefined') { window.addEventListener('online', () => void sendRefusals()); if (read().length) setTimeout(() => void sendRefusals(), 5000) }
