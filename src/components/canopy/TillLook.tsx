'use client'
import { useEffect, useState } from 'react'
import DesignPicker from '@/components/pos/till-next/DesignPicker'
import { modeFrom } from '@/lib/pos/till-design'

/** The Till's own design setting (the one in POS settings), where it is easy to find. An open Till changes at once and keeps its order. */
export default function TillLook() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    const root = document.documentElement, before = root.getAttribute('data-theme')
    // The picker reads light or dark from the page it is on, and this page is the desktop: show the Till's saved answer.
    try { root.setAttribute('data-theme', modeFrom(localStorage.getItem('pos_theme'))) } catch { /* private window: dark */ }
    setReady(true)
    const o = new MutationObserver(() => { for (const f of document.querySelectorAll('iframe')) { const w = f.contentWindow; try { if (w?.location.pathname.startsWith('/pos')) w.document.documentElement.setAttribute('data-theme', modeFrom(root.getAttribute('data-theme'))) } catch { /* a page from somewhere else */ } } })
    o.observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    return () => { o.disconnect(); if (before) root.setAttribute('data-theme', before) }
  }, [])
  return <div className="cn-pad"><p style={{ margin: '0 0 14px', color: 'var(--c-soft)' }}>Pick how the Till looks on this device. It changes straight away, and an order you’ve started stays.</p>{ready && <DesignPicker />}</div>
}
