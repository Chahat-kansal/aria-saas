'use client'
/**
 * TILL DESIGN — how the new till looks on this device. Only `data-design` on the till changes, and only stylesheets read it:
 * same page, same buttons, same requests. (scripts/pos/terminal-replay.mjs --variant=terminal-next --design=<id> proves it.)
 */
import { useEffect, useState } from 'react'

export const TILL_DESIGNS = [
  { id: 'docket', name: 'Docket', about: 'The order prints onto a paper docket beside the menu. Categories run down the side.' },
  { id: 'counter', name: 'Counter', about: 'The order stands along the counter at the bottom. The menu gets the full width.' },
  { id: 'tiles', name: 'Tiles', about: 'Every item in its own box, with the order in a plain column.' },
] as const
export type TillDesign = (typeof TILL_DESIGNS)[number]['id']
export const TILL_DESIGN_KEY = 'aria_till_design'
const EVENT = 'aria:till-design'

/** Anything unknown is the first design. */
export const tillDesignFrom = (stored: string | null): TillDesign => TILL_DESIGNS.find(d => d.id === stored)?.id ?? TILL_DESIGNS[0].id

export function useTillDesign(): [TillDesign, (d: TillDesign) => void] {
  const [design, show] = useState<TillDesign>(TILL_DESIGNS[0].id)
  useEffect(() => {
    const read = () => { try { show(tillDesignFrom(localStorage.getItem(TILL_DESIGN_KEY))) } catch { /* private window: the first design */ } }
    const here = (e: Event) => show((e as CustomEvent<TillDesign>).detail)
    const elsewhere = (e: StorageEvent) => { if (e.key === TILL_DESIGN_KEY) read() } // changed in Settings in another tab: an open till follows without a reload
    read()
    window.addEventListener(EVENT, here); window.addEventListener('storage', elsewhere)
    return () => { window.removeEventListener(EVENT, here); window.removeEventListener('storage', elsewhere) }
  }, [])
  return [design, d => {
    try { localStorage.setItem(TILL_DESIGN_KEY, d) } catch { /* private window: until this tab closes */ }
    window.dispatchEvent(new CustomEvent(EVENT, { detail: d }))
  }]
}
