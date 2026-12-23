'use client'
/**
 * NEW LOOK — one switch per device. Off (today's look) unless the owner turns it on with ?look=next; ?look=now turns it off.
 * The pages are the same pages in both looks: only the menu, the top bar, the top of Home and the colours differ.
 */
import { useEffect, useState } from 'react'

export type Look = 'now' | 'next'
export const LOOK_KEY = 'aria_look'

/** The address wins over what is stored; anything unknown means today's look. */
export function lookFrom(search: string, stored: string | null): Look {
  const asked = new URLSearchParams(search).get('look')
  if (asked === 'next' || asked === 'now') return asked
  return stored === 'next' ? 'next' : 'now'
}

export function setLook(look: Look) {
  try { localStorage.setItem(LOOK_KEY, look) } catch { /* private window: this visit only */ }
  window.dispatchEvent(new CustomEvent('aria:look', { detail: look }))
}

export function useLook(): Look {
  const [look, set] = useState<Look>('now')
  useEffect(() => {
    let stored: string | null = null
    try { stored = localStorage.getItem(LOOK_KEY) } catch { /* private window */ }
    const first = lookFrom(window.location.search, stored)
    set(first)
    if (first !== (stored ?? 'now')) { try { localStorage.setItem(LOOK_KEY, first) } catch { /* private window */ } }
    const on = (e: Event) => set((e as CustomEvent<Look>).detail)
    window.addEventListener('aria:look', on)
    return () => window.removeEventListener('aria:look', on)
  }, [])
  return look
}
