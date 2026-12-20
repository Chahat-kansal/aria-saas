'use client'
// FIX-ROUND-4B Phase 1 — DOM wiring for lib/ui/fab-dodge.ts. Mounted by both floating buttons
// (AriaFloatingButton and AriaBrainPanel); a module-level count makes sure the listeners are
// installed once even when both are on the page. Phone only — on desktop it never writes the
// attribute, so nothing changes there.
import { useEffect } from 'react'
import {
  decideFabState, rectsIntersect, probePoints, expandRect, FAB_CLEARANCE_PX,
  FAB_SELECTOR, FAB_STATE_ATTR, INTERACTIVE_SELECTOR, FLOAT_DODGE_SELECTOR, FLOAT_STATE_ATTR, type Rect,
} from '@/lib/ui/fab-dodge'

let mounted = 0
let teardown: (() => void) | null = null

const FIELD_SELECTOR = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]), textarea, select, [contenteditable="true"]'

function homeRect(el: HTMLElement): Rect {
  const r = el.getBoundingClientRect()
  // While tucked the button is translated right; measure where it lives when shown.
  let dx = 0
  try {
    const t = getComputedStyle(el).transform
    if (t && t !== 'none') dx = new DOMMatrixReadOnly(t).m41
  } catch { /* old browsers: no DOMMatrix — measure as-is */ }
  return { left: r.left - dx, right: r.right - dx, top: r.top, bottom: r.bottom }
}

function isFab(el: Element): boolean {
  return !!el.closest(FAB_SELECTOR) || !!el.closest('.aria-brain-drawer')
}

/** True when text or a control sits under any sample point of the buttons' home position.
 *  FIX-ROUND-8 P4 — `selector` lets the same probe run for a page's own floating control (`m-float-dodge`);
 *  the default is the 🧠/A buttons, unchanged. Floating controls never count as content under each other. */
function covering(selector: string = FAB_SELECTOR): boolean {
  const fabs = Array.from(document.querySelectorAll<HTMLElement>(selector))
  for (const fab of fabs) {
    const home = homeRect(fab)
    if (home.right <= home.left) continue
    // FIX-ROUND-7 P6 — probe the button plus its clearance margin, not just its inside.
    const zone = expandRect(home, FAB_CLEARANCE_PX)
    for (const [x, y] of probePoints(home)) {
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue
      const stack = document.elementsFromPoint(x, y).filter(e => !isFab(e) && !e.closest(FLOAT_DODGE_SELECTOR))
      const under = stack[0]
      if (!under || under === document.body || under === document.documentElement) continue
      if (under.closest(INTERACTIVE_SELECTOR)) return true
      // Text: any non-blank text node directly inside the element that overlaps the button.
      for (const node of Array.from(under.childNodes)) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim()) continue
        const range = document.createRange()
        range.selectNodeContents(node)
        for (const tr of Array.from(range.getClientRects())) {
          if (rectsIntersect(zone, tr)) return true
        }
      }
    }
  }
  return false
}

function install(): () => void {
  const mq = window.matchMedia('(max-width: 640px)')
  let scrolling = false
  let idle: number | undefined
  let raf: number | undefined

  const apply = () => {
    raf = undefined
    const active = document.activeElement
    const inputFocused = !!active && active !== document.body && !!(active as Element).matches?.(FIELD_SELECTOR)
    const state = decideFabState({
      phone: mq.matches,
      inputFocused,
      scrolling,
      covering: mq.matches && !scrolling ? covering() : false,
    })
    if (!mq.matches) document.body.removeAttribute(FAB_STATE_ATTR)
    else document.body.setAttribute(FAB_STATE_ATTR, state)
    // FIX-ROUND-8 P4 (audit 6 W6) — the page's own floating control, same rule. Only when the page has one.
    if (!mq.matches || !document.querySelector(FLOAT_DODGE_SELECTOR)) document.body.removeAttribute(FLOAT_STATE_ATTR)
    else document.body.setAttribute(FLOAT_STATE_ATTR, decideFabState({
      phone: true, inputFocused, scrolling, covering: !scrolling ? covering(FLOAT_DODGE_SELECTOR) : false,
    }))
  }
  const schedule = () => { if (raf === undefined) raf = window.requestAnimationFrame(apply) }

  const onScroll = () => {
    if (!mq.matches) return
    if (!scrolling) { scrolling = true; schedule() }
    window.clearTimeout(idle)
    idle = window.setTimeout(() => { scrolling = false; schedule() }, 180)
  }
  const onFocus = () => schedule()
  // Content arrives after load (data fetches, toasts): re-check when the DOM changes, batched by rAF.
  let lastMut = 0
  let mutTimer: number | undefined
  const mo = new MutationObserver(() => {
    // At most ~4 checks a second while a page streams content in.
    const now = Date.now()
    if (now - lastMut > 250) { lastMut = now; schedule() }
    else if (mutTimer === undefined) mutTimer = window.setTimeout(() => { mutTimer = undefined; lastMut = Date.now(); schedule() }, 260)
  })
  mo.observe(document.body, { childList: true, subtree: true })

  document.addEventListener('scroll', onScroll, { capture: true, passive: true })
  document.addEventListener('focusin', onFocus)
  document.addEventListener('focusout', onFocus)
  window.addEventListener('resize', schedule)
  mq.addEventListener?.('change', schedule)
  schedule()

  return () => {
    mo.disconnect()
    document.removeEventListener('scroll', onScroll, { capture: true } as EventListenerOptions)
    document.removeEventListener('focusin', onFocus)
    document.removeEventListener('focusout', onFocus)
    window.removeEventListener('resize', schedule)
    mq.removeEventListener?.('change', schedule)
    window.clearTimeout(idle)
    window.clearTimeout(mutTimer)
    if (raf !== undefined) window.cancelAnimationFrame(raf)
    document.body.removeAttribute(FAB_STATE_ATTR)
    document.body.removeAttribute(FLOAT_STATE_ATTR)
  }
}

export default function FabDodge() {
  useEffect(() => {
    mounted += 1
    if (mounted === 1) teardown = install()
    return () => {
      mounted -= 1
      if (mounted === 0) { teardown?.(); teardown = null }
    }
  }, [])
  return null
}
