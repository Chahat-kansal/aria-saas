'use client'
/**
 * TILL DESIGN — how the new till looks on this device. Only `data-design` on the till changes, and only stylesheets read it:
 * same page, same buttons, same requests. (scripts/pos/terminal-replay.mjs --variant=terminal-next --design=<id> proves it.)
 */
import { themeKey } from '@/lib/ui/page-theme'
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

/** What this device picked. null: nothing yet, or the current till, so Terminal opens the current till. */
export const tillChoiceFrom = (stored: string | null): TillDesign | null => TILL_DESIGNS.find(d => d.id === stored)?.id ?? null

/** undefined until it has been read. */
export function useTillChoice(): TillDesign | null | undefined {
  const [choice, show] = useState<TillDesign | null | undefined>(undefined)
  useEffect(() => {
    const read = () => { let v: string | null = null; try { v = localStorage.getItem(TILL_DESIGN_KEY) } catch { /* private window: the current till */ } show(tillChoiceFrom(v)) }
    const here = (e: Event) => show(tillChoiceFrom((e as CustomEvent<string>).detail))
    const elsewhere = (e: StorageEvent) => { if (e.key === TILL_DESIGN_KEY) read() }
    read()
    window.addEventListener(EVENT, here); window.addEventListener('storage', elsewhere)
    return () => { window.removeEventListener(EVENT, here); window.removeEventListener('storage', elsewhere) }
  }, [])
  return choice
}

/** Back to the current till on this device. */
export function leaveNewTill() {
  try { localStorage.removeItem(TILL_DESIGN_KEY) } catch { /* private window */ }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: 'current' }))
}

export type Mode = 'dark' | 'light'
export const modeFrom = (v: string | null): Mode => (v === 'light' ? 'light' : 'dark')
/** Light or dark: the same switch as in the side menu's account menu (html[data-theme] and `pos_theme`), only easier to find. */
export function useMode(): [Mode, (m: Mode) => void] {
  const [mode, show] = useState<Mode>('dark')
  useEffect(() => {
    const root = document.documentElement, read = () => show(modeFrom(root.getAttribute('data-theme')))
    read()
    const o = new MutationObserver(read); o.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return () => o.disconnect()
  }, [])
  return [mode, m => {
    document.documentElement.setAttribute('data-theme', m)
    try { localStorage.setItem(themeKey('pos_theme'), m) } catch { /* private window: until this tab closes */ }
  }]
}

export function useTillDesign(): [TillDesign, (d: TillDesign) => void] {
  const [design, show] = useState<TillDesign>(TILL_DESIGNS[0].id)
  useEffect(() => {
    const read = () => { try { show(tillDesignFrom(localStorage.getItem(TILL_DESIGN_KEY))) } catch { /* private window: the first design */ } }
    const here = (e: Event) => show(tillDesignFrom((e as CustomEvent<string>).detail))
    const elsewhere = (e: StorageEvent) => { if (e.key === TILL_DESIGN_KEY) read(); if (e.key === themeKey('pos_theme') && e.newValue) document.documentElement.setAttribute('data-theme', modeFrom(e.newValue)) } // changed in Settings in another tab: an open till follows without a reload
    read()
    window.addEventListener(EVENT, here); window.addEventListener('storage', elsewhere)
    return () => { window.removeEventListener(EVENT, here); window.removeEventListener('storage', elsewhere) }
  }, [])
  return [design, d => {
    try { localStorage.setItem(TILL_DESIGN_KEY, d) } catch { /* private window: until this tab closes */ }
    window.dispatchEvent(new CustomEvent(EVENT, { detail: d }))
  }]
}
