'use client'
/** ARIA-PHONE-3 — the open apps: each a live page in its own frame, moved as one picture. See lib/owner-phone/windows.ts. */
import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type RefObject } from 'react'
import { buzz, curve, lengthOf, project, rubber, Speed } from '@/lib/owner-phone/motion'
import { appFor, atCard, atIcon, cardStep, FULL, lifted, loadWins, maxLive, pathOf, saveWins, shown, trim, type Box, type Opening, type Pose, type Win } from '@/lib/owner-phone/windows'
import { PhoneIcon, type Tone } from './icons'

export interface Deck { warm: (hrefs: string[]) => void; open: (w: Opening, from: Box | null) => void; ready: (href: string) => void; home: () => void; show: () => void; back: () => boolean; clear: () => void }
type Mode = 'home' | 'app' | 'deck'
interface NextWin extends Window { next?: { router?: { replace: (h: string) => void; prefetch: (h: string, o?: unknown) => void } }; __apDepth?: number; __apHold?: (on: boolean) => void }
const css = (p: Pose) => 'translate3d(' + p.x + 'px,' + p.y + 'px,0) scale(' + p.s + ')'
const STARTER = '/dashboard/inventory'

export const AppWindows = forwardRef<Deck, { who: string; home: RefObject<HTMLElement>; onMode: (m: Mode, count: number) => void; onTint: (light: boolean | null) => void }>(function AppWindows({ who, home, onMode, onTint }, ref) {
  const [wins, setWins] = useState<Win[]>([]), now = useRef<Win[]>([]), [mode, setMode] = useState<Mode>('home'), modeNow = useRef<Mode>('home')
  const top = useRef<number | null>(null), els = useRef(new Map<number, HTMLDivElement>()), frames = useRef(new Map<number, HTMLIFrameElement>()), poses = useRef(new Map<number, Pose>()), from = useRef(new Map<number, Box | null>())
  const runs = useRef(new Map<number, { a: Animation; timer: number }>()), next = useRef(100), off = useRef(0), waits = useRef(new Map<number, number>()), tint = useRef(new Map<number, boolean>())
  const W = () => window.innerWidth, H = () => window.innerHeight

  const put = useCallback((list: Win[]) => { now.current = list; setWins(list); saveWins(who, list) }, [who])
  const go = useCallback((m: Mode) => { modeNow.current = m; setMode(m); onMode(m, shown(now.current).length) }, [onMode])
  useEffect(() => { now.current = loadWins(who); setWins(now.current); onMode('home', now.current.length) }, [who, onMode])

  /* ── moving ── */
  const seen = (ids: number[]) => { for (const [id, el] of els.current) el.toggleAttribute('data-on', ids.includes(id)) }
  const halt = (id: number) => {
    const r = runs.current.get(id), el = els.current.get(id)
    if (!r || !el) return
    const c = getComputedStyle(el), m = new DOMMatrix(c.transform)
    runs.current.delete(id); window.clearTimeout(r.timer); set(id, { x: m.e, y: m.f, s: m.a, o: Number(c.opacity) }); r.a.cancel()
  }
  const set = (id: number, p: Pose) => { const el = els.current.get(id); poses.current.set(id, p); if (el) { el.style.transform = css(p); el.style.opacity = String(p.o) } }
  const fly = (id: number, to: Pose, o: { v?: number; response?: number; damping?: number; late?: boolean; done?: () => void } = {}) => {
    halt(id)
    const el = els.current.get(id), a = poses.current.get(id) ?? to
    if (!el) { o.done?.(); return }
    const ps = curve(o), ms = lengthOf(ps), L = (x: number, y: number, p: number) => x + (y - x) * p
    // fades in quickly as it grows, and only fades out near the end as it shrinks
    const fade = (p: number) => (o.late ? L(a.o, to.o, Math.max(0, Math.min(1, (p - 0.55) / 0.4))) : L(a.o, to.o, Math.min(1, p / 0.3)))
    const an = el.animate(ps.map(p => ({ transform: css({ x: L(a.x, to.x, p), y: L(a.y, to.y, p), s: L(a.s, to.s, p), o: 1 }), opacity: fade(p) })), { duration: ms, easing: 'linear', fill: 'forwards' })
    const timer = window.setTimeout(() => { if (runs.current.get(id)?.a !== an) return; runs.current.delete(id); set(id, to); an.cancel(); o.done?.() }, ms + 16)
    runs.current.set(id, { a: an, timer })
  }
  const back3d = (p: number, ms = 360, dim = 0.3) => { const h = home.current; if (!h) return; h.style.visibility = ''; h.animate([{}, { transform: p ? 'scale(.9)' : 'none', opacity: p ? dim : 1 }], { duration: ms, easing: 'cubic-bezier(.3,.75,.2,1)', fill: 'forwards' }) }
  const hide = () => { if (home.current) home.current.style.visibility = 'hidden' }

  /* ── pages ── */
  const nw = (id: number) => frames.current.get(id)?.contentWindow as NextWin | null | undefined
  /** Uncover the page once it is really drawn. */
  const watch = useCallback((id: number, href: string) => {
    window.clearInterval(waits.current.get(id))
    const el = els.current.get(id), t0 = performance.now()
    el?.removeAttribute('data-up'); el?.removeAttribute('data-lost')
    const t = window.setInterval(() => {
      const f = frames.current.get(id), d = (() => { try { return f?.contentDocument } catch { return null } })(), w = nw(id), box = els.current.get(id)
      if (!f || !box) { window.clearInterval(t); return }
      const root = d?.querySelector<HTMLElement>('.aria-shell') ?? d?.querySelector<HTMLElement>('[data-owner-app]') ?? (d?.readyState === 'complete' && d.body?.childElementCount ? d.body : null)
      // the frame of a page is not a page: wait for something to read in it, though not for ever
      const main = d?.getElementById('main-content'), filled = !main || (main.textContent ?? '').trim().length > 24 || performance.now() - t0 > 6000
      if (root && filled && w && pathOf(w.location.pathname) === pathOf(href)) {
        window.clearInterval(t); box.removeAttribute('data-lost')
        const c = getComputedStyle(root).backgroundColor, n = (c.match(/[\d.]+/g) ?? []).map(Number), solid = n.length >= 3 && (n[3] ?? 1) > 0.5, light = solid ? n[0] * 0.3 + n[1] * 0.59 + n[2] * 0.11 > 140 : true
        box.style.setProperty('--top', solid ? c : light ? '#fff' : '#0f0f13'); tint.current.set(id, light); if (top.current === id && modeNow.current === 'app') onTint(light)
        window.setTimeout(() => box.setAttribute('data-up', ''), 50)
      } else if (performance.now() - t0 > 15_000 && !box.hasAttribute('data-lost')) box.setAttribute('data-lost', '') // it may still come: keep looking
    }, 40)
    waits.current.set(id, t)
  }, [onTint])
  const loaded = (id: number) => {
    const f = frames.current.get(id), w = nw(id)
    let d: Document | null = null
    try { d = f?.contentDocument ?? null } catch { /* a page of another site */ }
    if (!d || !w) return
    if (w.location.pathname.startsWith('/login')) { window.location.href = '/login'; return } // signed out: the whole phone is
    // how deep this app has been walked into, so Back walks out of it before it goes home
    w.__apDepth = 0
    const push = w.history.pushState
    w.history.pushState = function (this: History, ...a: Parameters<History['pushState']>) { w.__apDepth = (w.__apDepth ?? 0) + 1; return push.apply(w.history, a) }
    w.addEventListener('popstate', () => { w.__apDepth = Math.max(0, (w.__apDepth ?? 1) - 1) })
    // A page that is moving, or not in front, draws nothing new: its animations wait and carry on where they were. Aria's 3D character alone would otherwise use the whole phone from behind.
    if (!w.__apHold) {
      const ask = w.requestAnimationFrame.bind(w), drop = w.cancelAnimationFrame.bind(w), q = new Map<number, FrameRequestCallback>()
      let stopped = false, n = -1
      w.requestAnimationFrame = cb => { if (!stopped) return ask(cb); q.set(n, cb); return n-- }
      w.cancelAnimationFrame = id => { if (!q.delete(id)) drop(id) }
      w.__apHold = on2 => { stopped = on2; if (!on2) { const all = [...q.values()]; q.clear(); all.forEach(cb => ask(cb)) } }
    }
    w.__apHold(!(modeNow.current === 'app' && top.current === id && !runs.current.has(id)))
    // the two round buttons float over the page and run off a phone's edge; Ask is on the page's own tab bar and on the home screen (Canopy folds them away too)
    if (!d.getElementById('ap-in')) { const s = d.createElement('style'); s.id = 'ap-in'; s.textContent = '.aria-fab-talk,.aria-fab-brain,.ask-aria-fab,html[data-aria-live] .al-desk{display:none!important}'; d.head.append(s) }
    // the owner app's own "Phone" link means home, not a phone inside the phone
    d.addEventListener('click', e => { const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null; if (a && /^\/owner\/[^/]+\/phone\/?$/.test(a.pathname)) { e.preventDefault(); e.stopPropagation(); api.current!.home() } }, true)
  }
  const travel = (id: number, href: string) => { const w = nw(id); if (w?.next?.router) { w.next.router.replace(href); w.__apDepth = 0; return true } return false }

  /* ── one page kept warm, so the first app does not start from nothing ── */
  const spare = useCallback(() => {
    const gb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory
    if ((gb !== undefined && gb <= 3) || now.current.some(w => w.spare) || document.visibilityState === 'hidden') return
    put([...now.current, { id: next.current++, href: STARTER, label: '', tone: 'Home', color: '#22262b', live: true, used: 0, spare: true }])
  }, [put])
  useEffect(() => { const t = window.setTimeout(spare, 1800); return () => window.clearTimeout(t) }, [spare])

  const api = useRef<Deck | null>(null)
  const front = (id: number) => { top.current = id; for (const [i, el] of els.current) el.style.zIndex = i === id ? '2' : '1' }
  /** Only the page in front, standing still, may animate. */
  const wake = (id: number | null) => { for (const [i, el] of els.current) el.toggleAttribute('data-rest', i === id); for (const i of frames.current.keys()) try { nw(i)?.__apHold?.(i !== id) } catch { /* not ours */ } }
  const arrive = (id: number) => { if (top.current !== id || modeNow.current !== 'app') return; wake(id); hide(); seen([id]); onTint(tint.current.get(id) ?? null); window.setTimeout(spare, 2500) }
  const pending = useRef<{ id: number; from: Pose } | null>(null)
  const raise = (id: number, start: Pose) => {
    pending.current = null
    wake(null); front(id); seen([id]); if (!runs.current.has(id)) set(id, start)
    go('app'); back3d(1); fly(id, FULL, { response: 0.42, damping: 0.88, done: () => arrive(id) })
  }
  const open = (w: Opening, box: Box | null) => {
    const old = appFor(now.current, w.href), start = atIcon(box, W(), H())
    if (!window.history.state?.apWin) window.history.pushState({ ...window.history.state, apWin: 1 }, '')
    if (old?.live && els.current.has(old.id)) {
      if (old.href !== w.href) { if (travel(old.id, w.href)) watch(old.id, w.href); else { const f = frames.current.get(old.id); if (f) f.src = w.href; watch(old.id, w.href) } }
      if (box) from.current.set(old.id, box)
      put(trim(now.current.map(x => (x.id === old.id ? { ...x, href: w.href, used: Date.now() } : x)), maxLive((navigator as Navigator & { deviceMemory?: number }).deviceMemory), old.id))
      raise(old.id, start); return
    }
    const warm = now.current.find(x => x.spare && nw(x.id)?.next?.router && els.current.get(x.id)?.hasAttribute('data-up'))
    const id = old?.id ?? warm?.id ?? next.current++, made: Win = { ...w, id, live: true, used: Date.now() }
    // a page kept warm takes this app's place; the old card, which had no page any more, goes
    const use = warm ? warm.id : id, list = now.current.filter(x => x.id !== use && x.id !== old?.id)
    from.current.set(use, box)
    const at = now.current.findIndex(x => x.id === use), placed = at < 0 ? [...list, { ...made, id: use }] : now.current.filter(x => x.id === use || x.id !== old?.id).map(x => (x.id === use ? { ...made, id: use } : x))
    put(trim(placed, maxLive((navigator as Navigator & { deviceMemory?: number }).deviceMemory), use))
    if (warm) { if (pathOf(w.href) === STARTER) { /* it is there already */ } else travel(use, w.href); watch(use, w.href); raise(use, start) } else pending.current = { id: use, from: start }
  }
  // a new window exists only after it is drawn
  useLayoutEffect(() => { const p = pending.current; if (p && els.current.has(p.id)) { watch(p.id, now.current.find(x => x.id === p.id)!.href); raise(p.id, p.from) } for (const w of wins) if (w.spare && w.live && !waits.current.has(w.id)) watch(w.id, w.href) }) // eslint-disable-line react-hooks/exhaustive-deps -- runs when a window appears, whatever made it
  const goHome = (v = 0) => {
    const id = top.current
    wake(null); go('home'); onTint(null); back3d(0)
    for (const w of shown(now.current)) if (w.id !== id && els.current.get(w.id)?.hasAttribute('data-on')) fly(w.id, { ...(poses.current.get(w.id) ?? FULL), o: 0 }, { response: 0.25, damping: 1 })
    if (id === null) { seen([]); return }
    top.current = null
    fly(id, atIcon(from.current.get(id) ?? null, W(), H()), { v, response: 0.42, damping: 0.95, late: true, done: () => { if (modeNow.current === 'home') seen([]) } })
  }
  const lay = (o: number, run?: { v?: number }) => { off.current = o; shown(now.current).forEach((w, i) => { const p = atCard(i, o, W(), H()); if (run) fly(w.id, p, { response: 0.36, damping: 0.95, ...run }); else { halt(w.id); set(w.id, p) } }) }
  const showDeck = (lead?: number) => {
    const list = shown(now.current)
    seen(list.map(w => w.id)); back3d(1, 260, 0); off.current = 0
    list.forEach((w, i) => { if (w.id !== lead) set(w.id, { ...atCard(i, 0, W(), H()), x: atCard(i, 0, W(), H()).x - W() * 0.3, o: 0 }) })
    go('deck'); onTint(null); lay(0, {})
  }
  const close = (id: number) => { window.clearInterval(waits.current.get(id)); waits.current.delete(id); frames.current.delete(id); poses.current.delete(id); put(now.current.filter(w => w.id !== id)); if (top.current === id) top.current = null; if (!shown(now.current).length) goHome(); else window.requestAnimationFrame(() => lay(Math.min(off.current, (shown(now.current).length - 1) * cardStep(W())), {})) }
  const pick = (w: Win) => { const r = els.current.get(w.id)?.getBoundingClientRect(); if (!w.live) { open(w, r ? { l: r.left, t: r.top, w: r.width, h: r.height } : null); return } halt(w.id); wake(null); put(now.current.map(x => (x.id === w.id ? { ...x, used: Date.now() } : x))); front(w.id); go('app'); shown(now.current).forEach(x => { if (x.id !== w.id) fly(x.id, { ...(poses.current.get(x.id) ?? FULL), o: 0 }, { response: 0.25, damping: 1 }) }); fly(w.id, FULL, { response: 0.38, damping: 0.9, done: () => arrive(w.id) }) }
  api.current = {
    open, home: () => goHome(),
    // the few apps most likely to be opened next, one at a time, and only while nothing else is going on
    warm: hrefs => { hrefs.forEach((h, i) => window.setTimeout(() => { if (modeNow.current === 'home' && document.visibilityState === 'visible') api.current!.ready(h) }, 900 * i)) }, show: () => { top.current = null; showDeck() },
    ready: href => { const s = now.current.find(x => x.spare); if (s && !appFor(now.current, href)) try { nw(s.id)?.next?.router?.prefetch(href, { kind: 'full' }) } catch { /* it will be fetched when it opens */ } },
    back: () => { if (modeNow.current === 'deck') { goHome(); return true } if (modeNow.current !== 'app' || top.current === null) return false; const w = nw(top.current); if (w && (w.__apDepth ?? 0) > 0) w.history.back(); else goHome(); return true },
    clear: () => { now.current.filter(w => !w.spare).forEach(w => { window.clearInterval(waits.current.get(w.id)); frames.current.delete(w.id) }); put(now.current.filter(w => w.spare)); goHome() },
  }
  useImperativeHandle(ref, () => ({ open: (w, f) => api.current!.open(w, f), ready: h => api.current!.ready(h), warm: h => api.current!.warm(h), home: () => api.current!.home(), show: () => api.current!.show(), back: () => api.current!.back(), clear: () => api.current!.clear() }), [])
  // the browser's own Back: out of the app, not out of the phone
  useEffect(() => { const f = (e: PopStateEvent) => { if (modeNow.current !== 'home' && !e.state?.apWin) goHome() }; window.addEventListener('popstate', f); return () => window.removeEventListener('popstate', f) }) // eslint-disable-line react-hooks/exhaustive-deps -- always the latest goHome

  /* ── the bar at the bottom of an app ── */
  const bar = (e: React.PointerEvent<HTMLButtonElement>, w: Win) => {
    if (e.button > 0 || modeNow.current !== 'app') return
    e.stopPropagation()
    const el = e.currentTarget, x0 = e.clientX, y0 = e.clientY, vx = new Speed(), vy = new Speed(), other = shown(now.current).find(o => o.id !== w.id && o.live)
    let on: '' | 'up' | 'side' = '', still = e.timeStamp, p = FULL
    vx.add(x0, e.timeStamp); vy.add(y0, e.timeStamp); el.setPointerCapture(e.pointerId); halt(w.id)
    const begin = (side: boolean) => {
      on = side ? 'side' : 'up'; wake(null)
      if (home.current) { home.current.style.visibility = ''; home.current.animate([{ transform: 'scale(.9)', opacity: 0.3 }, { transform: 'scale(.94)', opacity: 0.55 }], { duration: 200, fill: 'forwards' }) }
      if (side && other) { set(other.id, { x: W() * 1.06, y: 0, s: 1, o: 1 }); seen([w.id, other.id]) }
    }
    const move = (m: PointerEvent) => {
      const dx = m.clientX - x0, dy = Math.max(0, y0 - m.clientY)
      vx.add(m.clientX, m.timeStamp); vy.add(m.clientY, m.timeStamp)
      if (!on) { if (Math.hypot(dx, dy) < 6) return; begin(Math.abs(dx) > dy * 1.4 && !!other) }
      if (on === 'side') { const x = dx < 0 ? dx : dx * 0.3; set(w.id, { x, y: 0, s: 1, o: 1 }); set(other!.id, { x: W() * 1.06 + x, y: 0, s: 1, o: 1 }); return }
      p = lifted(dx, dy, W(), H()); set(w.id, p)
      if (Math.abs(vy.at(m.timeStamp)) > 120) still = m.timeStamp
    }
    const end = (u: PointerEvent) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end)
      const lost = u.type === 'pointercancel', dx = u.clientX - x0, dy = y0 - u.clientY, up = -vy.at(u.timeStamp)
      if (!on) { if (!lost) goHome(); return }
      if (on === 'side') {
        const go2 = !lost && project(dx, vx.at(u.timeStamp)) < -W() * 0.35
        if (!go2) { fly(other!.id, { x: W() * 1.06, y: 0, s: 1, o: 1 }, { response: 0.32, damping: 1 }); fly(w.id, FULL, { response: 0.32, damping: 1, done: () => arrive(w.id) }); return }
        buzz(); put(now.current.map(o => (o.id === other!.id ? { ...o, used: Date.now() } : o))); front(other!.id)
        fly(w.id, { x: -W() * 1.06, y: 0, s: 1, o: 1 }, { response: 0.34, damping: 0.97 }); fly(other!.id, FULL, { response: 0.34, damping: 0.97, done: () => arrive(other!.id) }); return
      }
      if (lost || (dy < H() * 0.09 && up < 260)) { back3d(1); fly(w.id, FULL, { response: 0.3, damping: 1, done: () => arrive(w.id) }); return }
      if (u.timeStamp - still > 130 && dy > H() * 0.16 && up < 260) { buzz(); showDeck(w.id); return }
      goHome(Math.min(4, up / 500))
    }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  }
  /* ── everything that is open ── */
  const deckDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button > 0 || (e.target as HTMLElement).closest('button')) return
    e.stopPropagation()
    const el = e.currentTarget, x0 = e.clientX, y0 = e.clientY, list = shown(now.current), o0 = off.current, vx = new Speed(), vy = new Speed(), cw = cardStep(W())
    const hit = list.find((_, i) => { const p = atCard(i, o0, W(), H()); return x0 >= p.x && x0 <= p.x + W() * p.s && y0 >= p.y && y0 <= p.y + H() * p.s }), i = hit ? list.indexOf(hit) : -1
    let axis: '' | 'x' | 'y' = ''
    el.setPointerCapture(e.pointerId); vx.add(x0, e.timeStamp); vy.add(y0, e.timeStamp)
    const move = (m: PointerEvent) => {
      const dx = m.clientX - x0, dy = m.clientY - y0
      vx.add(m.clientX, m.timeStamp); vy.add(m.clientY, m.timeStamp)
      if (!axis) { if (Math.hypot(dx, dy) < 7) return; axis = Math.abs(dx) > Math.abs(dy) || !hit ? 'x' : 'y' }
      if (axis === 'x') { const max = (list.length - 1) * cw, t = o0 + dx; lay(t < 0 ? -rubber(-t, W()) : t > max ? max + rubber(t - max, W()) : t) }
      else { const p = atCard(i, o0, W(), H()); set(hit!.id, { ...p, y: p.y + (dy < 0 ? dy : rubber(dy, 90)), o: Math.max(0.2, 1 + dy / (H() * 0.9)) }) }
    }
    const end = (u: PointerEvent) => {
      el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end)
      const lost = u.type === 'pointercancel'
      if (!axis) { if (!lost) { if (hit) pick(hit); else goHome() } return }
      if (axis === 'x') { lay(Math.max(0, Math.min(list.length - 1, Math.round(project(off.current, vx.at(u.timeStamp)) / cw))) * cw, {}); return }
      const out = !lost && project(u.clientY - y0, vy.at(u.timeStamp)) < -H() * 0.24, p = atCard(i, o0, W(), H())
      if (out) { buzz(); fly(hit!.id, { ...p, y: -H() * 0.8, o: 0 }, { response: 0.3, damping: 1, done: () => close(hit!.id) }) } else fly(hit!.id, p, { response: 0.32, damping: 0.9 })
    }
    el.addEventListener('pointermove', move); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  }

  return (
    <div className="ap-wins" data-mode={mode}>
      {wins.map(w => (
        <div key={w.id} className="ap-win" ref={e => { if (e) els.current.set(w.id, e); else els.current.delete(w.id) }} data-app={w.spare ? undefined : pathOf(w.href)} data-spare={w.spare || undefined} role={w.spare ? undefined : 'region'} aria-label={w.spare ? undefined : w.label} aria-hidden={w.spare || undefined}>
          {!w.spare && <p className="ap-cap" aria-hidden="true"><PhoneIcon id={w.icon} tone={w.tone as Tone} size={42} /><b>{w.label}</b></p>}
          <div className="ap-pane">
            {w.live && <iframe ref={e => { if (!e) { frames.current.delete(w.id); return } frames.current.set(w.id, e); /* given once, by hand: a changed address here would load the page again */ if (!e.getAttribute('src')) e.setAttribute('src', w.spare ? STARTER : w.href) }} title={w.label || 'Aria'} onLoad={() => loaded(w.id)} tabIndex={w.spare ? -1 : undefined} allow="camera; microphone; clipboard-write; fullscreen" />}
            <div className="ap-cover"><i aria-hidden="true" />{!w.spare && <PhoneIcon id={w.icon} tone={w.tone as Tone} size={118} />}<p role="status"><span>This did not load. Check the connection.</span><button type="button" onClick={() => { const f = frames.current.get(w.id); if (f) { f.src = w.href; watch(w.id, w.href) } }}>Try again</button></p></div>
            <button type="button" className="ap-bar in" aria-label="Back to the phone home screen" onPointerDown={e => bar(e, w)} onClick={e => { if (e.detail === 0) goHome() }} />
          </div>
        </div>
      ))}
      {mode === 'deck' && (
        <div className="ap-deck" role="dialog" aria-label="Open apps" onPointerDown={deckDown}>
          {shown(wins).length === 0 && <p className="ap-none">No apps are open.</p>}
          <ul className="ap-sr">{shown(wins).map(w => <li key={w.id}><button type="button" onClick={() => pick(w)}>Go to {w.label}</button><button type="button" onClick={() => close(w.id)}>Close {w.label}</button></li>)}</ul>
          <div className="ap-clear">{shown(wins).length > 0 && <button type="button" className="ap-gl" onClick={() => api.current!.clear()}>Close all</button>}<button type="button" className="ap-gl" onClick={() => goHome()}>Home screen</button></div>
        </div>
      )}
    </div>
  )
})
