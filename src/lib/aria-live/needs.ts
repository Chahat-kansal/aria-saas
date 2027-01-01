'use client'
/** ARIA-LIVE-1 — one count of what needs the owner, for every place that shows it. What Aria found, less what was put off today. Nobody else counts. */
import { useSyncExternalStore } from 'react'
import type { Find } from './find-types'

export interface Needs { /** null until the shop has been read: "not known" is not "nothing". */ count: number | null; top: Find[] }
const NONE: Needs = { count: null, top: [] }
let now = NONE; const ears = new Set<() => void>()
/** Called by whoever has just read the list, or has just had something put off or fixed. */
export function setNeeds(finds: Find[], later: Set<string>) {
  const open = finds.filter(f => !later.has(f.id)), same = now.count === open.length && now.top.every((t, i) => t.id === open[i]?.id)
  if (same && now.top.length === Math.min(3, open.length)) return
  now = { count: open.length, top: open.slice(0, 3) }; ears.forEach(f => f())
}
export const useNeeds = (): Needs => useSyncExternalStore(f => { ears.add(f); return () => { ears.delete(f) } }, () => now, () => NONE)
/** Ask Aria to bring one of them: she shows it with its fix. */
export const BRING = 'aria:bring'
export const bring = (id: string) => window.dispatchEvent(new CustomEvent(BRING, { detail: id }))
