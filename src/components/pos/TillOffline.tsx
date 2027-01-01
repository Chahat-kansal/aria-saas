'use client'
import { useEffect, useState } from 'react'
import { onSavedList, savedListSince } from '@/lib/pos/till-memory'

/** POS-1 — keeps the till ready to open without internet, and says so when it did. */
export default function TillOffline() {
  // Plain state for the same reason as UnsavedSalesBar: it must not render ahead of a sale.
  const [since, setSince] = useState<number | null>(savedListSince)
  useEffect(() => { setSince(savedListSince()); return onSavedList(() => setSince(savedListSince())) }, [])

  useEffect(() => {
    if (process.env.NODE_ENV === 'test' || typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return
    const t = setTimeout(() => { void (async () => {
      try {
        // Screens a sale can need, which otherwise load on first use.
        await Promise.all([import('@/components/pos/ModifierModal'), import('@/components/pos/ModifierPickerModal'), import('@/components/pos/OrderTypeSelector'), import('@/components/pos/Receipt'), import('@/components/pos/SplitModal'), import('@/components/pos/DiscountBar')])
        await navigator.serviceWorker.register('/till-sw.js', { scope: '/pos/terminal' })
        const reg = await navigator.serviceWorker.ready
        const urls = Array.from(new Set([
          ...performance.getEntriesByType('resource').map(r => r.name),
          ...Array.from(document.querySelectorAll('script[src],link[rel=stylesheet]')).map(el => (el as HTMLScriptElement).src || (el as HTMLLinkElement).href),
        ].map(u => { try { const x = new URL(u); return x.origin === location.origin ? x.pathname + x.search : '' } catch { return '' } }).filter(u => u.startsWith('/_next/static/'))))
        reg.active?.postMessage({ type: 'keep-till', urls, page: location.pathname })
      } catch (e) { console.warn('[till] not ready for offline yet:', (e as Error).message) }
    })() }, 4_000)
    return () => clearTimeout(t)
  }, [])

  // The internet is back: get the real list. The sales themselves are sent by unsaved-sales.
  useEffect(() => {
    if (since === null) return
    const back = () => window.dispatchEvent(new Event('aria-till-refresh'))
    window.addEventListener('online', back)
    return () => window.removeEventListener('online', back)
  }, [since])

  if (since === null) return null
  const at = new Date(since), today = at.toDateString() === new Date().toDateString()
  return (
    <div role="status" data-added="pos-1-offline" style={{ padding: '10px 14px', background: '#7C5A12', color: '#fff', fontSize: 14, lineHeight: 1.4 }}>
      No internet. Items and prices are from {today ? '' : at.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) + ', '}{at.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}. You can sell; sales are kept on this device and sent when it is back. Gift cards, store credit and refunds need internet.
    </div>
  )
}
