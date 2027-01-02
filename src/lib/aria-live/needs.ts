'use client'
/** ARIA-LIVE-1 — one count of what needs the owner, for every place that shows it. What Aria found, less what was put off today. Nobody else counts. */
import { useSyncExternalStore } from 'react'
import type { Find } from './find-types'

export interface Needs { /** null until the shop has been read: "not known" is not "nothing". */ count: number | null; top: Find[]; /** The same list, one line for each part of the shop, the most pressing first. */ areas: NeedArea[] }
/** `app` is the Canopy app it belongs to. */
export interface NeedArea { app: string; word: string; n: number; first: Find }
const NONE: Needs = { count: null, top: [], areas: [] }
const AREA: Record<string, [string, string]> = { clock: ['team', 'team'], sheet: ['team', 'team'], late: ['team', 'team'], leave: ['team', 'team'], paper: ['team', 'team'], built: ['team', 'team'], shift: ['team', 'team'], order: ['orders', 'orders'], booking: ['bookings', 'bookings'], low: ['stock', 'stock'], price: ['stock', 'stock'],
  cost: ['money', 'money'], inv: ['money', 'money'], bill: ['money', 'money'], drawer: ['money', 'money'], review: ['reviews', 'reviews'], msg: ['inbox', 'messages'], decisions: ['aria', 'decisions'] }
/** One entry for each part of the shop. The list comes most pressing first, so the first of each part is the one to show. */
export function byArea(finds: Find[]): NeedArea[] {
  const m = new Map<string, NeedArea>()
  for (const f of finds) { const [app, word] = AREA[f.id.split(':')[0]] ?? ['aria', 'more'], a = m.get(app); if (a) a.n++; else m.set(app, { app, word, n: 1, first: f }) }
  return [...m.values()]
}
let now = NONE; const ears = new Set<() => void>()
/** Called by whoever has just read the list, or has just had something put off or fixed. */
export function setNeeds(finds: Find[], later: Set<string>) {
  const open = finds.filter(f => !later.has(f.id)), areas = byArea(open), key = (n: Needs) => JSON.stringify([n.count, n.top.map(f => [f.id, f.title, f.why]), n.areas.map(a => [a.app, a.n, a.first.id, a.first.title, a.first.why])]), next: Needs = { count: open.length, top: open.slice(0, 3), areas }
  if (key(now) === key(next)) return
  now = next; ears.forEach(f => f())
}
export const useNeeds = (): Needs => useSyncExternalStore(f => { ears.add(f); return () => { ears.delete(f) } }, () => now, () => NONE)
/** Ask Aria to bring one of them: she shows it with its fix. */
export const BRING = 'aria:bring'
export const bring = (id: string) => window.dispatchEvent(new CustomEvent(BRING, { detail: id }))
