'use client'
/**
 * ARIA-PHONE-5 — depth. Tilting the phone moves the wallpaper, the cards and the icons by different amounts, and a card leans towards the thumb on it.
 *
 * One loop writes transforms straight to a handful of layers, never through React. It runs only while something is moving, and only when the home or the
 * lock screen is the thing in front: under a panel, in an app or while arranging, everything lies flat and costs nothing. However the phone is held becomes level within a
 * few seconds, so at rest nothing is turned and text stays sharp.
 */
import { useEffect, type RefObject } from 'react'
import { reduced } from '@/lib/owner-phone/motion'

type Ask = { requestPermission?: () => Promise<string> }
/** An iPhone asks its owner first, and only answers a tap. Everywhere else the sensor just answers. */
export const askForTilt = () => { const d = typeof DeviceOrientationEvent === 'undefined' ? undefined : (DeviceOrientationEvent as unknown as Ask); void d?.requestPermission?.().catch(() => undefined) }

const clamp = (v: number) => Math.max(-1, Math.min(1, v)), LEAN = '.ap-sales,.ap-two,.ap-ask,.ap-wd>.ap-cd,.ap-lt'
export function useDepth(root: RefObject<HTMLElement>, on: boolean, look: string) {
  useEffect(() => {
    const el = root.current
    if (!el || !on || reduced()) return
    let raf = 0, last = 0, base: [number, number] | null = null, x = 0, y = 0, tx = 0, ty = 0, held: { e: HTMLElement; x: number; y: number; tx: number; ty: number } | null = null
    let layers: [HTMLElement, number][] = [], cards: HTMLElement[] = []
    const touched = new Set<HTMLElement>(), flat = () => el.dataset.apps !== 'home' || !!el.dataset.layer || !!el.dataset.editing || document.hidden
    const put = (e: HTMLElement, t: string) => { touched.add(e); e.style.transform = t }
    const level = () => { delete el.dataset.tilting; for (const e of touched) e.style.transform = ''; touched.clear() }
    /** What is on screen now. Read once when a movement starts, never during it. */
    const look_ = () => {
      const q = (s: string) => el.querySelector<HTMLElement>(s), pages = q('.ap-pages'), page = pages ? Math.round(pages.scrollLeft / (pages.clientWidth || 1)) : 0
      layers = ([[q('.ap-wp'), -13], [q('.ap-board') ?? q('.ap-tiles>div'), 4], [q('.ap-dock'), 6], [q('.ap-glance time'), 9]] as [HTMLElement | null, number][]).filter((l): l is [HTMLElement, number] => !!l[0])
      cards = [...el.querySelectorAll<HTMLElement>('.ap-slot.card' + (pages ? '[data-p="' + page + '"]' : ''))].slice(0, 6).map(s => s.querySelector<HTMLElement>(LEAN)).filter((e): e is HTMLElement => !!e)
    }
    const step = (now: number) => {
      const k = 1 - Math.exp(-Math.min(50, now - last) / 90); last = now
      if (flat()) { raf = 0; x = y = 0; held = null; level(); return }
      x += (tx - x) * k; y += (ty - y) * k
      if (held) { held.x += (held.tx - held.x) * k * 1.6; held.y += (held.ty - held.y) * k * 1.6 }
      const still = Math.abs(tx - x) + Math.abs(ty - y) < 0.004 && (!held || Math.abs(held.tx - held.x) + Math.abs(held.ty - held.y) < 0.01)
      for (const [e, d] of layers) put(e, 'translate3d(' + (d * x).toFixed(2) + 'px,' + (d * y).toFixed(2) + 'px,0)')
      const over = held && !cards.includes(held.e) ? [...cards, held.e] : cards
      for (const e of over) {
        const p = held?.e === e ? held : null, rx = -4 * y + (p ? -5 * p.y : 0), ry = 5 * x + (p ? 6 * p.x : 0)
        put(e, 'perspective(700px) rotateX(' + rx.toFixed(2) + 'deg) rotateY(' + ry.toFixed(2) + 'deg)')
        const g = e.querySelector<HTMLElement>(':scope>.ap-glare'); if (g) put(g, 'translate3d(' + (34 * (x + (p?.x ?? 0))).toFixed(1) + '%,0,0)')
      }
      if (!still) { raf = requestAnimationFrame(step); return }
      raf = 0
      if (held && !held.tx && !held.ty) held = null
      if (!held && Math.abs(tx) + Math.abs(ty) < 0.02) { x = y = 0; level() }
    }
    const go = () => { if (raf || flat()) return; look_(); el.dataset.tilting = 'true'; last = performance.now(); raf = requestAnimationFrame(step) }

    const tilt = (e: DeviceOrientationEvent) => {
      if (e.beta === null || e.gamma === null) return
      const side = screen.orientation?.angle ?? 0
      if (side % 180) return // on its side the axes swap, and the home screen is not used that way
      if (!base) base = [e.gamma, e.beta]
      const dx = e.gamma - base[0], dy = e.beta - base[1]
      if (Math.abs(dx) > 60 || Math.abs(dy) > 60) { base = [e.gamma, e.beta]; return } // turned over or lifted off a table: start again from here
      base = [base[0] + dx * 0.012, base[1] + dy * 0.012]
      const nx = clamp(dx / 16), ny = clamp(dy / 16)
      // a phone on a counter trembles: below this nothing is redrawn
      if (Math.abs(nx - tx) + Math.abs(ny - ty) < 0.02 && !(Math.abs(nx) + Math.abs(ny) < 0.02 && tx + ty !== 0)) return
      tx = Math.abs(nx) < 0.02 ? 0 : nx; ty = Math.abs(ny) < 0.02 ? 0 : ny; go()
    }
    const down = (e: PointerEvent) => {
      const c = e.isPrimary && !flat() ? (e.target as HTMLElement).closest?.<HTMLElement>('.ap-slot')?.querySelector<HTMLElement>(LEAN) : null
      if (!c) return
      const r = c.getBoundingClientRect(); held = { e: c, x: 0, y: 0, tx: clamp(((e.clientX - r.left) / r.width) * 2 - 1), ty: clamp(((e.clientY - r.top) / r.height) * 2 - 1) }; go()
    }
    const up = () => { if (held) { held.tx = held.ty = 0; go() } }
    // pages turn in space only while one is turning: sixty icons waiting to turn would slow everything else down
    let turn = 0
    const rest = () => { window.clearTimeout(turn); delete el.dataset.turn }
    const turning = (e: Event) => { if (!(e.target as HTMLElement).classList?.contains('ap-pages') || el.dataset.editing) return; if (!el.dataset.turn) el.dataset.turn = 'true'; window.clearTimeout(turn); turn = window.setTimeout(rest, 140) }
    el.addEventListener('scroll', turning, { capture: true, passive: true })
    window.addEventListener('deviceorientation', tilt); el.addEventListener('pointerdown', down, { passive: true })
    for (const n of ['pointerup', 'pointercancel']) window.addEventListener(n, up)
    // a panel opening or an app coming up lays everything flat at once
    const watch = new MutationObserver(() => { if (flat() && touched.size) { cancelAnimationFrame(raf); raf = 0; x = y = 0; held = null; level() } })
    watch.observe(el, { attributes: true, attributeFilter: ['data-apps', 'data-layer', 'data-editing'] })
    return () => { rest(); el.removeEventListener('scroll', turning, { capture: true }); window.removeEventListener('deviceorientation', tilt); el.removeEventListener('pointerdown', down); for (const n of ['pointerup', 'pointercancel']) window.removeEventListener(n, up); watch.disconnect(); cancelAnimationFrame(raf); level() }
  }, [root, on, look])
}
