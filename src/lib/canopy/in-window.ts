'use client'
import { useEffect, useState } from 'react'

/** CANOPY-OS-1 — this page is inside one of Canopy's windows. */
export function inCanopyWindow(): boolean {
  if (typeof window === 'undefined' || window.self === window.top) return false
  try { return window.parent.location.pathname.startsWith('/canopy') } catch { return false }
}
const hidden = () => inCanopyWindow() && document.documentElement.dataset.canopy !== '0'
/** The page's own menu is folded away, so what only the menu shows need not be asked for. False again as soon as the owner opens it. Decides requests only, never what is drawn. */
export function useMenuHidden(): boolean {
  const [v, set] = useState(hidden)
  useEffect(() => {
    if (!inCanopyWindow()) return
    const o = new MutationObserver(() => set(hidden())); o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-canopy'] })
    return () => o.disconnect()
  }, [])
  return v
}
