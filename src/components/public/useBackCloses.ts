'use client'
/**
 * EXTERNAL-LINKS — the phone's back button closes the open sheet (item, basket, checkout) instead of leaving the shop
 * and losing the order. Escape does the same on a computer. One history step is added when a sheet opens and taken
 * away when it closes by any other means; moving from one sheet to the next keeps the same step.
 */
import { useEffect, useRef } from 'react'

let leaving: ReturnType<typeof setTimeout> | null = null
const onSheet = () => !!(window.history.state as { sheet?: boolean } | null)?.sheet

export function useBackCloses(open: boolean, close: () => void) {
  const closeRef = useRef(close)
  closeRef.current = close
  useEffect(() => {
    if (!open) return
    if (leaving) { clearTimeout(leaving); leaving = null }
    if (!onSheet()) window.history.pushState({ ...(window.history.state ?? {}), sheet: true }, '')
    const onPop = () => { if (!onSheet()) closeRef.current() }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') closeRef.current() }
    window.addEventListener('popstate', onPop)
    window.addEventListener('keydown', onKey)
    const { overflow } = document.body.style
    document.body.style.overflow = 'hidden' // the page behind must not scroll under the sheet
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      leaving = setTimeout(() => { leaving = null; if (onSheet()) window.history.back() }, 0)
    }
  }, [open])
}
