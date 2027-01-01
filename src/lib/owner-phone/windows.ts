/**
 * ARIA-PHONE-2 — open apps. An Aria page opened from the phone is a "window": it grows out of its icon, can be thrown back with the
 * bottom bar, and waits in the app switcher with a picture of how it was left.
 *
 * The picture is a copy of the page's own elements, held in memory for this tab only. It is never saved or sent, and passwords are blanked.
 * It is plain DOM, not React, because it has to live across a change of page: one page is gone before the next one exists.
 */
import { project, reduced, Speed, spring, springStep } from './motion'

export interface Win { href: string; label: string; id?: string; tone: string; color: string; icon?: Element; snap?: HTMLElement; scrolls?: [number, number][]; rect?: Box }
export interface Box { l: number; t: number; w: number; h: number }
interface State { who: string; wins: Win[]; stage: HTMLElement | null; ready: number; wantSwitcher: boolean; timer: number; paper: string; theme: string; design: string; defs?: Element; page: number; scroll: number }
declare global { interface Window { __ariaWins?: State } }
const KEY = 'aria_phone_wins', KEEP = 8, PICTURES = 5, TOO_BIG = 9000
const st = (): State => (window.__ariaWins ??= { who: '', wins: [], stage: null, ready: 0, wantSwitcher: false, timer: 0, paper: 'pearl-soft', theme: 'auto', design: 'pearl', page: 0, scroll: 0 })
const save = () => { const s = st(); try { sessionStorage.setItem(KEY, JSON.stringify({ who: s.who, wins: s.wins.map(({ href, label, id, tone, color }) => ({ href, label, id, tone, color })) })) } catch { /* this tab forgets */ } }
const key = (href: string) => href.split(/[?#]/)[0]
const isWin = (w: unknown): w is Win => { const x = w as Win; return !!x && typeof x.href === 'string' && /^\/(dashboard|owner|visa)(\/|\?|$)/.test(x.href) && typeof x.label === 'string' && typeof x.tone === 'string' && /^#[0-9a-f]{3,8}$/i.test(x.color) }

/** Whose windows these are. Another shop or another person on the same phone starts with none: no picture of the last one may be seen. */
export function belongTo(who: string) {
  const s = st()
  if (s.who === who) return
  let wins: Win[] = []
  try { const v = JSON.parse(sessionStorage.getItem(KEY) ?? '') as { who?: string; wins?: unknown[] }; if (v.who === who && Array.isArray(v.wins)) wins = v.wins.filter(isWin).slice(0, KEEP) } catch { /* none */ }
  Object.assign(s, { who, wins, page: 0, scroll: 0, wantSwitcher: false }); save()
}
export const windows = () => st().wins
export const windowFor = (href: string) => st().wins.find(w => key(w.href) === key(href))
export const closeWindow = (href: string) => { st().wins = st().wins.filter(w => w.href !== href); save() }
export const closeAll = () => { st().wins = []; save() }
export const dress = (paper: string, theme: string, design: string) => { Object.assign(st(), { paper, theme, design }) }
/** Where the home screen was left, so coming home comes back to the same place. */
export const place = { get: () => ({ page: st().page, scroll: st().scroll }), set: (p: { page?: number; scroll?: number }) => { Object.assign(st(), p) } }

const page = () => document.querySelector<HTMLElement>('.aria-shell') ?? document.querySelector<HTMLElement>('[data-owner-app]')

/** A copied drawing starts empty: draw each one again from the one it came from. */
function ink(from: HTMLCanvasElement[], to: HTMLCanvasElement[]) { from.forEach((c, i) => { if (to[i] && c.width && c.height) try { to[i].getContext('2d')?.drawImage(c, 0, 0) } catch { /* that one stays blank */ } }) }
const canvases = (e: Element) => [...e.querySelectorAll('canvas')]

/** Copy the page as it looks now. */
function picture(w: Win) {
  const from = page()
  w.snap = undefined
  if (!from) return
  const a = from.querySelectorAll<HTMLElement>('*')
  if (a.length > TOO_BIG) return
  const copy = from.cloneNode(true) as HTMLElement, b = copy.querySelectorAll<HTMLElement>('*')
  a.forEach((e, i) => {
    if (e.scrollTop > 0) b[i].setAttribute('data-ap-y', String(e.scrollTop))
    if (e instanceof HTMLInputElement) { if (e.type === 'password') b[i].removeAttribute('value'); else if (e.type !== 'file') (b[i] as HTMLInputElement).value = e.value }
  })
  copy.querySelectorAll('script,iframe,video,audio,.ap-bar,.ap-bar-gap').forEach(e => e.remove())
  copy.querySelectorAll('[id]').forEach(e => { if (!e.closest('svg')) e.removeAttribute('id') })
  copy.querySelectorAll('[autofocus]').forEach(e => e.removeAttribute('autofocus'))
  if (window.scrollY > 0) copy.style.marginTop = -window.scrollY + 'px'
  const was = canvases(from), now = canvases(copy)
  ink(was, now)
  // a 3D drawing (Aria's character) can only be copied in the moment after it is drawn, so it follows one frame later
  requestAnimationFrame(() => { ink(was, now); const on = st().stage?.querySelector('.ap-snap[data-of="' + CSS.escape(w.href) + '"]'); if (on) ink(now, canvases(on)) })
  w.snap = copy
  st().wins.filter(x => x.snap).slice(PICTURES).forEach(x => { x.snap = undefined })
}
/** Put a window's picture into a box, or its icon when there is no picture. */
export function paint(w: Win, into: HTMLElement) {
  into.textContent = ''
  into.style.background = w.color
  if (w.snap) {
    const f = document.createElement('div')
    f.className = 'ap-snap'; f.setAttribute('aria-hidden', 'true'); f.setAttribute('inert', '')
    // it was drawn with the page's own letters, not with the home screen's
    const t = getComputedStyle(document.body); f.style.font = t.font; f.style.letterSpacing = t.letterSpacing; f.style.color = t.color
    f.dataset.of = w.href
    f.append(w.snap.cloneNode(true)); into.append(f); ink(canvases(w.snap), canvases(f))
    f.querySelectorAll<HTMLElement>('[data-ap-y]').forEach(e => { e.scrollTop = Number(e.getAttribute('data-ap-y')) })
  } else if (w.icon) {
    const i = document.createElement('div')
    i.className = 'ap-splash'; i.append(w.icon.cloneNode(true)); into.append(i)
  }
}

function stage(): HTMLElement {
  const s = st()
  s.stage?.remove(); window.clearTimeout(s.timer)
  const el = document.createElement('div')
  el.className = 'ap-stage'; el.setAttribute('aria-hidden', 'true'); el.dataset.theme = s.theme; el.dataset.design = s.design
  const back = document.createElement('div')
  back.className = 'ap-stage-wp'; back.dataset.paper = s.paper; el.append(back)
  const d = document.querySelector('.ap>svg'); if (d) s.defs = d.cloneNode(true) as Element
  if (s.defs) el.append(s.defs.cloneNode(true))
  document.body.append(el)
  s.stage = el; s.ready = 0
  // whatever happens, nobody is left behind a picture of a page
  s.timer = window.setTimeout(() => clear(true), 7000)
  return el
}
function clear(fade = false) {
  const s = st(), el = s.stage
  if (!el) return
  s.stage = null; window.clearTimeout(s.timer)
  if (!fade) { el.remove(); return }
  el.style.pointerEvents = 'none'; el.style.transition = 'opacity .2s'; el.style.opacity = '0'; window.setTimeout(() => el.remove(), 220)
}
/** The next page is up: once it is really on the screen and the movement has finished, its picture goes. */
export function arrived() {
  const s = st(), el = s.stage
  if (!el) return
  const go = () => { if (s.stage !== el) return; const wait = s.ready - performance.now(); if (wait > 0) window.setTimeout(go, wait); else clear(true) }
  requestAnimationFrame(() => requestAnimationFrame(() => window.setTimeout(go, 40)))
}

const full = (): Box => ({ l: 0, t: 0, w: innerWidth, h: innerHeight })
const mix = (a: Box, b: Box, p: number): Box => ({ l: a.l + (b.l - a.l) * p, t: a.t + (b.t - a.t) * p, w: a.w + (b.w - a.w) * p, h: a.h + (b.h - a.h) * p })
const move = (b: Box) => 'translate3d(' + b.l + 'px,' + b.t + 'px,0) scale(' + b.w / innerWidth + ')'
const cut = (b: Box, r: number) => 'inset(0 0 ' + Math.max(0, innerHeight - (b.h / b.w) * innerWidth) + 'px 0 round ' + Math.max(0, r) / (b.w / innerWidth) + 'px)'
function card(el: HTMLElement, w: Win) {
  const o = document.createElement('div'), i = document.createElement('div')
  o.className = 'ap-card-win'; i.className = 'ap-card-in'; o.append(i); el.append(o); paint(w, i)
  return { o, i }
}
type Card = ReturnType<typeof card>
const put = (c: Card, b: Box, r: number) => { c.o.style.transform = move(b); c.i.style.clipPath = cut(b, r) }

/** Fly from one box to another. The spring is worked out first and handed to the browser, so it stays smooth even while the next page is being built. */
function fly(c: Card, a: Box, b: Box, ra: number, rb: number, o: { v?: number; response?: number; damping?: number; fade?: boolean; done?: () => void } = {}) {
  const ps = [0]
  let x = 0, v = o.v ?? 0
  if (!reduced()) for (let i = 0; i < 80; i++) { ({ x, v } = springStep(x, v, 1, 1 / 60, o.response ?? 0.4, o.damping ?? 0.9)); ps.push(x); if (Math.abs(x - 1) < 0.002 && Math.abs(v) < 0.03) break }
  ps.push(1)
  const t: KeyframeAnimationOptions = { duration: Math.max(1, (ps.length - 1) * 1000 / 60), fill: 'forwards', easing: 'linear' }, r = (p: number) => (rb === 0 ? (p < 0.85 ? ra + (38 - ra) * (p / 0.85) : 38 * Math.max(0, 1 - (p - 0.85) / 0.15)) : ra + (rb - ra) * Math.min(1, p))
  const an = c.o.animate(ps.map(p => ({ transform: move(mix(a, b, p)), ...(o.fade ? { opacity: Math.max(0, 1 - Math.max(0, p - 0.5) * 2.2) } : {}) })), t)
  c.i.animate(ps.map(p => ({ clipPath: cut(mix(a, b, p), r(p)) })), t)
  st().ready = performance.now() + (t.duration as number)
  if (o.done) void an.finished.then(o.done, () => undefined)
}

/** Grow out of the icon. `go` changes the page straight away, so the wait happens while it is growing and not after. */
export function openWindow(w: Win, from: Box | null, go: () => void) {
  const s = st(), old = windowFor(w.href)
  // the same app on another of its pages: its old picture would be of the wrong one
  if (old && old.href === w.href) { w.snap = old.snap; w.icon ??= old.icon }
  w.rect = old?.rect && w.rect === undefined && !from ? old.rect : w.rect ?? from ?? undefined
  s.wins = [w, ...s.wins.filter(x => key(x.href) !== key(w.href))].slice(0, KEEP); save()
  const el = stage(), c = card(el, w), a = from ?? { l: innerWidth * 0.3, t: innerHeight * 0.4, w: innerWidth * 0.4, h: innerWidth * 0.4 }
  el.classList.add('over') // the home screen stays visible behind it
  put(c, a, a.w * 0.24)
  fly(c, a, full(), a.w * 0.24, 0)
  if (!reduced()) document.querySelector('.ap-home')?.animate([{}, { transform: 'scale(.92)', opacity: 0.4 }], { duration: 320, easing: 'cubic-bezier(.3,.7,.2,1)' })
  go()
}

/** Throw the page home, hold it to see everything that is open, or slide to the last one. One movement on the bottom bar. */
export function barGesture(start: PointerEvent, bar: HTMLElement, o: { home: () => void; to: (href: string) => void; warm?: () => void }) {
  const s = st(), vy = new Speed(), vx = new Speed(), x0 = start.clientX, y0 = start.clientY, W = innerWidth, H = innerHeight
  let c: Card | null = null, prev: Card | null = null, b = full(), side = false, held = start.timeStamp
  const path = location.pathname + location.search, here = windowFor(path), other = s.wins.find(w => w !== here)
  o.warm?.()
  const begin = () => {
    // a link inside the app may have moved on since it was opened: the window is wherever its owner left it
    const w: Win = here ?? { href: path, label: document.title.split(/[|–—]/)[0].trim() || 'Aria', tone: 'Home', color: '#22262b' }
    if (here) here.href = path; else s.wins = [w, ...s.wins].slice(0, KEEP)
    save(); const t = performance.now(); picture(w); performance.measure?.('aria-picture', { start: t, end: performance.now() })
    const el = stage()
    if (other) { prev = card(el, other); prev.o.style.transform = 'translate3d(' + W * 1.06 + 'px,0,0)' }
    c = card(el, w)
  }
  const slide = (x: number) => { c!.o.style.transform = 'translate3d(' + x + 'px,0,0)'; if (prev) prev.o.style.transform = 'translate3d(' + (W * 1.06 + x) + 'px,0,0)' }
  const onMove = (e: PointerEvent) => {
    const dx = e.clientX - x0, dy = Math.max(0, y0 - e.clientY)
    vy.add(e.clientY, e.timeStamp); vx.add(e.clientX, e.timeStamp)
    if (!c) { if (Math.hypot(dx, dy) < 6) return; side = Math.abs(dx) > dy * 1.4 && !!other; begin() }
    if (side) { slide(dx < 0 ? dx : dx * 0.3); return }
    const k = Math.max(0.36, 1 - (dy / H) * 1.05)
    b = { w: W * k, h: H * k, l: (W - W * k) / 2 + dx * 0.7, t: Math.max(H * 0.06, H - H * k - dy * 0.42) }
    put(c!, b, Math.min(40, 8 + dy * 0.25))
    if (Math.abs(vy.at(e.timeStamp)) > 120) held = e.timeStamp
  }
  const end = (e: PointerEvent) => {
    bar.removeEventListener('pointermove', onMove); bar.removeEventListener('pointerup', end); bar.removeEventListener('pointercancel', end)
    if (!c) { if (e.type === 'pointerup') o.home(); return } // a tap
    const dx = e.clientX - x0, dy = y0 - e.clientY, up = -vy.at(e.timeStamp), lost = e.type === 'pointercancel'
    if (side) {
      const on = !lost && !!other && project(dx, vx.at(e.timeStamp)) < -W * 0.35
      s.ready = performance.now() + 420
      spring({ from: dx < 0 ? dx : dx * 0.3, to: on ? -W * 1.06 : 0, v: vx.at(e.timeStamp), eps: 0.5, response: 0.34, damping: 0.95, on: slide, done: () => { if (!on) clear() } })
      if (on) { s.wins = [other!, ...s.wins.filter(w => w !== other)]; save(); o.to(other!.href) }
      return
    }
    const r0 = Math.min(40, 8 + Math.max(0, dy) * 0.25)
    if (lost || (dy < H * 0.09 && up < 260)) { fly(c, b, full(), r0, 0, { response: 0.32, damping: 1, done: () => clear() }); return }
    if (e.timeStamp - held > 130 && dy > H * 0.16 && up < 260) { // everything that is open
      s.wantSwitcher = true
      fly(c, b, switcherBox(), r0, 30, { response: 0.36, damping: 0.95 }); o.home(); return
    }
    const r = s.wins[0]?.rect ?? { w: 60, h: 60, l: W / 2 - 30, t: H * 0.6 }
    fly(c, b, r, r0, r.w * 0.24, { v: Math.min(5, up / 400), response: 0.42, damping: 0.94, fade: true })
    o.home()
  }
  bar.setPointerCapture(start.pointerId)
  bar.addEventListener('pointermove', onMove); bar.addEventListener('pointerup', end); bar.addEventListener('pointercancel', end)
  vy.add(y0, start.timeStamp); vx.add(x0, start.timeStamp)
}
/** Where the front card of the app switcher sits. The bar and the switcher agree on it, so one turns into the other without a jump. */
export const switcherBox = (): Box => { const k = 0.68; return { w: innerWidth * k, h: innerHeight * k, l: (innerWidth * (1 - k)) / 2, t: innerHeight * 0.15 } }
/** The home screen asks once: was the bar held, to see what is open? */
export function takeSwitcher() { const s = st(), w = s.wantSwitcher; s.wantSwitcher = false; return w }
