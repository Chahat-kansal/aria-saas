'use client'
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react'
import { ensureMotionStyles } from './motion-css'
import { pillBox, prefersReducedMotion } from './motion-core'

/**
 * MICRO-10 · 04 TAB PILL GLIDE — the active tab's highlight slides between tabs instead of blinking.
 *
 *   const pill = useTabPill(active)           // re-measures whenever `active` changes
 *   <nav ref={pill}> …tabs with .on / aria-pressed / aria-selected / aria-current="page"… </nav>
 *
 * It does not restyle the tabs: it copies the ACTIVE tab's own background (or, for `underline`, its
 * bottom border) onto one gliding element, and only hides the per-tab copy while the glider is
 * there. If the active tab has no background, the glider is a soft tint of the tab's own text colour. Works in scrolling
 * rows (scroll offset included) and re-measures on resize. Reduced motion: it jumps.
 */
const ACTIVE = ':scope > :is(.on,[aria-pressed="true"],[aria-selected="true"],[aria-current="page"])'
const useIso = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export function useTabPill<T extends HTMLElement = HTMLElement>(active: unknown, variant: 'pill' | 'underline' = 'pill') {
  const host = useRef<T | null>(null)
  const pill = useRef<HTMLSpanElement | null>(null)
  const placed = useRef(false)

  const measure = useCallback(() => {
    const h = host.current
    if (!h) return
    let p = pill.current
    if (!p || p.parentElement !== h) {
      p = document.createElement('span')
      p.className = 'mx-pill'
      p.setAttribute('aria-hidden', 'true')
      h.insertBefore(p, h.firstChild)
      pill.current = p
      placed.current = false
    }
    const tab = h.querySelector<HTMLElement>(ACTIVE)
    if (!tab) { p.style.opacity = '0'; h.removeAttribute('data-mx-pill'); return }
    // Read the tab's own look with the glider OFF, so the hide-rule is not what we measure.
    h.removeAttribute('data-mx-pill')
    const cs = getComputedStyle(tab)
    const box = pillBox(tab.getBoundingClientRect(), h.getBoundingClientRect(), h.scrollLeft, h.scrollTop)
    const instant = !placed.current || prefersReducedMotion()
    if (instant) p.style.transition = 'none'
    if (variant === 'underline') {
      const bw = parseFloat(cs.borderBottomWidth) || 2
      const color = cs.borderBottomColor && bw > 0 ? cs.borderBottomColor : '#2D5240'
      Object.assign(p.style, { left: box.left + 'px', top: box.top + box.height - bw + 'px', width: box.width + 'px', height: bw + 'px', borderRadius: '2px', background: color, opacity: '1' })
      h.setAttribute('data-mx-pill', 'under')
    } else {
      const bg = cs.backgroundColor
      const clear = !bg || bg === 'transparent' || /rgba\(\s*0,\s*0,\s*0,\s*0\s*\)/.test(bg)
      Object.assign(p.style, { left: box.left + 'px', top: box.top + 'px', width: box.width + 'px', height: box.height + 'px', borderRadius: cs.borderTopLeftRadius || '999px', background: clear ? `color-mix(in srgb, ${cs.color || '#7FB897'} 12%, transparent)` : bg, opacity: '1' })
      h.setAttribute('data-mx-pill', 'on')
    }
    if (instant) { void p.offsetWidth; p.style.transition = '' }
    placed.current = true
  }, [variant])

  useEffect(() => { ensureMotionStyles() }, [])
  useIso(() => { measure() }, [active, measure])
  useEffect(() => {
    const h = host.current
    if (!h || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measure())
    ro.observe(h)
    return () => ro.disconnect()
  }, [measure])

  return useCallback((el: T | null) => {
    host.current = el
    if (el) {
      el.classList.add('mx-pill-host')
      // The glider is absolutely placed inside the host; give the host a box only if it has none.
      if (typeof getComputedStyle !== 'undefined' && getComputedStyle(el).position === 'static') el.style.position = 'relative'
      measure()
    }
  }, [measure])
}
