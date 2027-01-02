'use client'
import './aria-live.css'
import './assistant.css'
import AriaFace from './AriaFace'
import FindTag from './FindTag'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import dynamic from 'next/dynamic'
import type { Aria } from '@/lib/aria-live/character'
import { companionOn, COMPANION_EVENT, COMPANION_KEY, inShort, jobNews, lookAgainMs, openWish, setCompanion, stepOf } from '@/lib/aria-live/desk'
import { nextFind, type Find, type Finds, type Happened } from '@/lib/aria-live/find-types'
import { BRING, setNeeds } from '@/lib/aria-live/needs'
import { addLater, readLater, spotOn } from '@/lib/aria-live/fix-run'
import { onDataChanged, SAVED_ELSEWHERE } from '@/lib/query/changed'
import { proposalFrom, type ActionProposal } from '@/lib/aria/action-approval'
import { saveFetch } from '@/lib/api/save-fetch'
import type { ChatAction } from '@/lib/owner-app/chat'
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import type { OwnerJob } from '@/lib/owner-app/jobs'
import { useReader } from '@/lib/query/use-read'

const DayBox = dynamic(() => import('./DayBox'), { ssr: false }), AnswerMarkdown = dynamic(() => import('@/components/ask-aria-ax/AnswerMarkdown'), { ssr: false }), StagedActionCard = dynamic(() => import('@/components/aria/StagedActionCard'), { ssr: false })
interface Turn { role: 'user' | 'assistant'; content: string; actions?: ChatAction[]; proposal?: ActionProposal | null; failed?: boolean }
interface Jobs { running: OwnerJob[]; done_today: OwnerJob[]; standing: OwnerJob[] }
export interface AssistantProps {
  businessId: string
  where: 'dashboard' | 'canopy'
  /** Open a page of Aria. In Canopy it gets its own window. */
  onOpen: (route: string, name: string) => void
  /** Canopy: find an app by what the owner called it. `at` is where she jumps before it opens. */
  findApp?: (name: string) => { name: string; at: HTMLElement | null; run: () => void } | null
  /** What else she can stand on. */
  ledges?: () => HTMLElement[]
  open?: boolean
  /** The owner asked for less movement: her picture stands there instead of the live one. */
  quiet?: boolean
  /** Something she must not stand over is in front (the Till). The button still opens her. */
  away?: boolean
  onOpenChange?: (open: boolean) => void
  /** A better place to rest than her corner, while there is one: on Canopy's home screen, the search bar. */
  perch?: () => HTMLElement | null
}

/** With nothing on, a lantern after dark; by day her paws are free. */
const rest = () => { const h = new Date().getHours(); return h >= 19 || h < 5 ? 'lantern' as const : null }

/**
 * ARIA-LIVE-1 — Aria on the screen, as an assistant. She answers (the same grounded brain as Ask Aria), takes work away and does it while
 * the owner carries on (the same background jobs as the phone app), comes back when it is finished or when she needs a yes, and opens things.
 * She never approves, sends or spends by herself: a decision is the owner's tap, and one that needs a PIN opens the page that asks for it.
 */
export default function Assistant({ businessId, where, onOpen, findApp, ledges, open: asked, onOpenChange, quiet = false, away = false, perch }: AssistantProps) {
  const [own, setOwn] = useState(false), open = asked ?? own, [here, setHere] = useState(false), [drawn, setDrawn] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([]), [q, setQ] = useState(''), [thinking, setThinking] = useState(false), [conversation, setConversation] = useState<string | null>(null)
  const [wait, setWait] = useState<OwnerDecision[] | null>(null), [skip, setSkip] = useState(0), [jobs, setJobs] = useState<Jobs | null>(null), [busy, setBusy] = useState(false), [said, setSaid] = useState(''), [unread, setUnread] = useState(false), [source, setSource] = useState<string | null>(null)
  const stage = useRef<HTMLDivElement>(null), ground = useRef<HTMLDivElement>(null), panel = useRef<HTMLElement>(null), box = useRef<HTMLInputElement>(null), end = useRef<HTMLDivElement>(null), aria = useRef<Aria | null>(null), read = useReader()
  /** What opens first is the day itself: her three jobs, memory and switches. Asking is one tab over. */
  const [tab, setTab] = useState<'day' | 'ask'>('day'), day = open && tab === 'day'
  const [finds, setFinds] = useState<Find[]>([]), [later, setLater] = useState<Set<string>>(new Set()), [cur, setCur] = useState<Find | null>(null), [spot, setSpot] = useState<'none' | 'seen' | 'off'>('none'), [fixed, setFixed] = useState(false), [grown, setGrown] = useState(''), [busyTalk, setBusyTalk] = useState(false)
  const mark = useRef<HTMLDivElement>(null), tagAt = useRef<HTMLDivElement>(null), row = useRef<{ el: HTMLElement; frame: HTMLIFrameElement | null } | null>(null), begin = useRef<{ job: 'stock' | 'shift' | 'price'; id?: string } | null>(null)
  /** Asked for from the list (`asked_`), and already opened in a page (`gone`): that one is not brought up again by itself. */
  const asked_ = useRef<string | null>(null), gone = useRef(new Set<string>())
  const setOpen = useCallback((v: boolean) => { setOwn(v); onOpenChange?.(v) }, [onOpenChange])
  const now = useRef({ open, setOpen, ledges, wait, perch }); now.current = { open, setOpen, ledges, wait, perch }
  /** Where she rests: the perch while there is one, her corner otherwise. */
  const rests = useCallback((): HTMLElement => { const e = now.current.perch?.(); return e?.isConnected ? e : ground.current ?? document.body /* on her way out: her corner is already gone */ }, [])

  // ── Is she here? Not inside a Canopy window (that page is already on her desk), and not when the owner sent her off. ──
  useEffect(() => {
    if (window.self !== window.top) return
    const look = () => { let v: string | null = null; try { v = localStorage.getItem(COMPANION_KEY) } catch { /* private window: she is here */ } setHere(!away && companionOn(v)) }
    const told = (e: Event) => setHere(!away && (e as CustomEvent<boolean>).detail)
    look(); window.addEventListener(COMPANION_EVENT, told)
    return () => window.removeEventListener(COMPANION_EVENT, told)
  }, [away])

  // ── Drawing her waits until the page itself is done ──
  useEffect(() => {
    if (!here || quiet || day) return // in the day she is already there, bigger
    let off = false, a: Aria | null = null, seen = 0
    const begin = () => void import('@/lib/aria-live/character').then(c => {
      if (off || !stage.current || !c.can3D()) return
      a = aria.current = c.createAria({ stage: stage.current, window: { w: 380, h: 380 }, calm: true, stay: true, size: () => (now.current.open ? 42 : 42) * (window.innerWidth < 720 ? .74 : 1) * (!now.current.open && rests() !== ground.current ? (window.innerHeight <= 720 ? .72 : .92) : 1), home: () => (now.current.open && panel.current ? panel.current : rests()),
        ledges: () => [rests(), ...(row.current && mark.current ? [mark.current] : []), ...(now.current.open && panel.current ? [panel.current] : []), ...(now.current.ledges?.() ?? [])], usable: (el, r, s) => el === now.current.perch?.() || (r.t > 96 && r.t <= s.H + 2), /* her perch goes off the top with the page, and she goes with it */ start: { x: window.innerWidth - 190, y: -120 },
        onPoke: () => { if (now.current.open) return false; now.current.setOpen(true); return true }, onLost: () => { a?.destroy(); if (aria.current === a) aria.current = null; setDrawn(false) } })
      const made = a; seen = window.setInterval(() => { if (made.ready) { clearInterval(seen); setDrawn(true) } }, 80); a.hold(rest()); a.pose({ aL: 2.5, aR: 2.5, mouth: 1 }, 'wow'); const it = a
      it.act(async () => { await it.wait(1400); it.pose({ aR: 2.4, mouth: 1 }, 'happy'); await it.wait(900); it.pose({}, 'open') })
    }).catch(() => { /* she stays off the screen; everything still works from the button */ })
    const idle = window.requestIdleCallback ? window.requestIdleCallback(begin, { timeout: 4000 }) : window.setTimeout(begin, 1800)
    return () => { off = true; clearInterval(seen); if (window.cancelIdleCallback) window.cancelIdleCallback(idle); else clearTimeout(idle); a?.destroy(); if (aria.current === a) aria.current = null; setDrawn(false) }
  }, [here, where, quiet, day, rests])
  const play = useCallback((f: (a: Aria) => Promise<void>) => { const a = aria.current; if (a) a.act(() => f(a)) }, [])
  // The home screen came or went: she hops to where she rests now.
  const perched = !!perch
  useEffect(() => { const t = window.setTimeout(() => play(async a => { if (now.current.open) return; await a.jump(rests(), .6, { h: 90 }); a.pose({}, 'open') }), 250); return () => clearTimeout(t) }, [perched, play, rests])
  /** Walk up, hands high, one line. */
  const announce = useCallback((line: string, kind: 'coin' | 'heart' | null, ms = 5200) => play(async a => { a.pose({ aL: 2.4, aR: 2.4, mouth: 1 }, 'happy'); if (kind) a.burst(kind, a.A.x, a.A.y - 80, 5); const h = now.current.open && panel.current ? panel.current : rests(); a.say(line, ms); await a.jump(h, h === panel.current ? .86 : .82, { flip: true }); a.hold(kind ? 'parcel' : 'clipboard'); a.pose({}, kind ? 'happy' : 'keen'); await a.wait(5200); a.hold(rest()); a.pose({}, 'open') }), [play])

  // ── What is going on: on opening, on coming back, often while a job runs, rarely otherwise ──
  const check = useCallback(async (fresh = false) => {
    const [j, d] = await Promise.allSettled([read<Jobs>(`/api/owner/jobs?business_id=${businessId}`, { fresh, quiet: true }), read<{ decisions?: OwnerDecision[] }>(`/api/owner/decisions?business_id=${businessId}&status=waiting`, { fresh, quiet: true })])
    setUnread(j.status === 'rejected' || d.status === 'rejected')
    if (d.status === 'fulfilled') { const l = d.value.decisions ?? [], before = now.current.wait; setWait(l); if (before && !now.current.open) { const n = l.find(x => !before.some(b => b.id === x.id)); if (n) announce(`I need a yes or no: ${n.title ?? 'something came up'}`, null, 7000) } }
    if (j.status === 'fulfilled') {
      setJobs(j.value); const key = 'aria_jobs_seen:' + businessId; let seen: string[] | null = null
      try { seen = JSON.parse(localStorage.getItem(key) ?? 'null') as string[] | null } catch { /* she may say it twice */ }
      const n = jobNews([...j.value.running, ...j.value.done_today], Array.isArray(seen) ? seen : null)
      try { localStorage.setItem(key, JSON.stringify(n.seen)) } catch { /* private window */ }
      if (n.asks[0]) announce(`I’m stuck without you: ${n.asks[0].title}`, null, 7000); else if (n.stuck[0]) announce(`That one didn’t work: ${n.stuck[0].title}`, null, 7000); else if (n.finished[0]) announce(n.finished.length > 1 ? `${n.finished.length} jobs are done.` : `Done: ${n.finished[0].title}`, 'coin', 7000)
    }
  }, [businessId, read, announce])
  const running = jobs?.running.length ?? 0, active = here || open
  useEffect(() => {
    if (!active) return
    const first = window.setTimeout(() => void check(), open ? 0 : 6000), every = window.setInterval(() => { if (!document.hidden) void check(true) }, lookAgainMs(running)), back = () => { if (!document.hidden) void check() }
    document.addEventListener('visibilitychange', back)
    return () => { clearTimeout(first); clearInterval(every); document.removeEventListener('visibilitychange', back) }
  }, [active, open, running, check])

  useEffect(() => { if (!open || day) return; setSaid(''); setSkip(0); box.current?.focus({ preventScroll: true }); play(async a => { a.pose({ aL: 2.4, aR: 2.4, mouth: 1 }, 'happy'); await a.jump(panel.current ?? rests(), .86, { flip: true }); a.pose({}, 'open') }) }, [open, day, play])
  useEffect(() => { end.current?.scrollIntoView({ block: 'nearest' }) }, [turns, thinking])

  // ── What she finds by herself. She brings one thing at a time, beside the row it is about, and never while the owner is typing. ──
  const [looked, setLooked] = useState(false)
  const look = useCallback(async () => { try { setFinds((await read<Finds>('/api/aria-live/finds', { fresh: true, quiet: true })).finds); setLooked(true); setLater(readLater()) } catch { /* she says nothing rather than something old */ } }, [read])
  useEffect(() => {
    if (!here && !open && where !== 'canopy') return // Canopy's own screens show the count, whether she is out or not
    setLater(readLater()); const a = window.setTimeout(() => void look(), 2500), every = window.setInterval(() => { if (!document.hidden) void look() }, 5 * 60_000); let soon = 0
    const off = onDataChanged(() => { clearTimeout(soon); soon = window.setTimeout(() => void look(), 2200) })
    return () => { clearTimeout(a); clearTimeout(soon); clearInterval(every); off() }
  }, [here, open, look, where])
  useEffect(() => { if (looked) setNeeds(finds, later) }, [looked, finds, later])
  useEffect(() => { const f = (e: Event) => { asked_.current = (e as CustomEvent<string>).detail; gone.current.delete(asked_.current); row.current = null; setGrown(asked_.current) }; window.addEventListener(BRING, f); return () => window.removeEventListener(BRING, f) }, [])
  const place = useCallback((): { path: string; doc: Document | null; frame: HTMLIFrameElement | null; home: boolean } => {
    if (where === 'dashboard') return { path: window.location.pathname, doc: document, frame: null, home: window.location.pathname === '/dashboard' }
    const frame = document.querySelector<HTMLIFrameElement>('.os-win.front:not(.away) iframe')
    try { if (frame?.contentWindow && frame.contentDocument) return { path: frame.contentWindow.location.pathname, doc: frame.contentDocument, frame, home: false } } catch { /* not ours to read */ }
    return { path: '/canopy', doc: null, frame: null, home: true }
  }, [where])
  const state = useRef({ finds, later, cur, here, open, fixed }); state.current = { finds, later, cur, here, open, fixed }
  useEffect(() => {
    let path = '', since = 0, went = '', shown = false
    const typing = (d: Document | null) => { const e = d?.activeElement as HTMLElement | null; return !!e && !e.closest?.('.al-desk') && (/^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName) || e.isContentEditable) }
    const tick = () => {
      const s = state.current; if (document.hidden || s.fixed) return
      if (!s.here || s.open) { if (s.cur) { row.current = null; setSpot('none'); setCur(null) } return }
      const p = place(); if (p.path !== path) { if (path) asked_.current = null; path = p.path; since = Date.now(); went = ''; row.current = null; setSpot('none'); if (s.cur && !document.querySelector('.al-tag :focus')) setCur(null); return }
      if (document.querySelector('.al-tag :focus') || Date.now() - since < 2500 || typing(document) || typing(p.doc)) return
      const wanted = asked_.current ? s.finds.find(f => f.id === asked_.current && !s.later.has(f.id)) : undefined, free = new Set([...s.later, ...gone.current])
      // On Canopy's bare desktop the list is already in front of the owner: she stands by it and waits to be asked. In an app there, only what belongs to it or cannot wait.
      const own_ = wanted ?? (where === 'canopy' && p.home ? null : nextFind(s.finds, path, free, p.home)), next = own_ && !wanted && where === 'canopy' && own_.weight < 85 && !own_.pages.some(x => path === x || path.startsWith(x + '/')) ? null : own_
      if (where === 'canopy' && p.home && !next && s.finds.length && !shown && aria.current?.ready && !document.querySelector('.os-win:not(.away)') /* never over a page somebody is using */) { shown = true; play(async a => { const l = document.querySelector<HTMLElement>('.os-needs'); if (!l) return; a.hold('clipboard'); a.pose({ aL: 2.4, aR: 2.4, mouth: 1 }, 'wow'); await a.jump(l, .9, { h: 120, flip: true }); a.say('Start with the top one.', 2600); a.pose({ aL: 1.3 }, 'keen'); await a.wait(2800); a.hold(rest()); a.pose({}, 'open'); await a.jump(rests(), .6, { h: 90 }) }) }
      if (next?.id !== s.cur?.id) { row.current = null; went = ''; setSpot('none'); setCur(next); return }
      if (!next || !p.doc) return
      if (!row.current?.el.isConnected || row.current.frame !== p.frame) { /* on a page it isn't about, only the whole name: a supplier can share someone's first name */ const mine = next.pages.some(x => path === x || path.startsWith(x + '/')), el = mine || where !== 'canopy' || wanted ? spotOn(p.doc, mine ? next.spots : next.spots.slice(0, 1)) : null /* in Canopy's other apps she waits small in her corner: a gift card with the same name on it is not about a missed clock-off */; row.current = el ? { el, frame: p.frame } : null; setSpot(el ? 'seen' : 'none') }
      // Only once the ring is drawn round the row and in view. Not yet, or further down the page: look again next time, never give up on it.
      const ring = row.current && went !== next.id && aria.current?.ready ? mark.current?.getBoundingClientRect() : undefined
      if (ring && ring.width > 0 && ring.top >= 110 && ring.top <= window.innerHeight - 30) { went = next.id; play(async a => { if (!mark.current || !row.current) return; a.pose({ aL: 2.4, aR: 2.4, mouth: 1 }, 'wow'); await a.jump(mark.current, .84, { h: 120, flip: true }); a.hold('clipboard'); a.pose({ aR: 1.3 }, 'keen'); await a.wait(2400); a.pose({}, 'keen'); await a.jump(rests(), .7, { h: 90 }); a.pose({ aL: 1.2 }, 'keen') /* she points it out, then stands aside: nothing on the page stays covered */ }) }
    }
    const t = window.setInterval(tick, 700); return () => clearInterval(t)
  }, [place, play])
  // The ring round the row, and the card beside it, follow the page as it scrolls or a window is dragged.
  useEffect(() => {
    if (!cur) return
    let id = 0
    const draw = () => {
      id = requestAnimationFrame(draw); const m = mark.current, t = tagAt.current?.firstElementChild as HTMLElement | null, k = row.current; if (!m || !t) return
      const W = window.innerWidth, H = window.innerHeight, tw = t.offsetWidth, th = t.offsetHeight; let inView = false
      if (k?.el.isConnected) {
        const r = k.el.getBoundingClientRect(), f = k.frame?.getBoundingClientRect(), z = f && k.frame ? f.width / (k.frame.offsetWidth || 1) : 1, l = (f?.left ?? 0) + r.left * z, top = (f?.top ?? 0) + r.top * z, w = r.width * z, h = r.height * z, lo = (f?.top ?? 0) + 8, hi = Math.min(H - 20, f?.bottom ?? H)
        inView = top + h > lo + 30 && top < hi - 10 && w > 0
        if (inView) { m.style.cssText = `display:block;left:${l}px;top:${top}px;width:${w}px;height:${h}px`; const side = l + w + 18 + tw < W - 12, below = top + h + 12 + th < H - 12, y = side ? Math.max(10, Math.min(H - th - 12, top - 6)) : below ? top + h + 12 : Math.max(10, top - th - 96), x = side ? l + w + 18 : Math.max(10, l, Math.min(W - tw - 10, l + w - tw - 130)); t.style.cssText = `left:${x}px;top:${y}px;right:auto;bottom:auto` }
      }
      if (!inView) { // on Canopy's bare desktop it opens over the list it was picked from, never over the other buttons
        m.style.display = 'none'; const bare = where === 'canopy' && place().home, l = bare && !k && W >= 720 ? document.querySelector('.os-needs')?.getBoundingClientRect() : undefined, g = where === 'canopy' && !bare && t.classList.contains('small') ? ground.current?.getBoundingClientRect() : undefined
        // Over an open window she holds it like a sign, in her own corner beside the dock: nothing on the page is covered.
        t.style.cssText = l ? `left:${l.right - tw - 10}px;top:${Math.max(48, l.top + 10)}px;right:auto;bottom:auto` : g && W >= 720 && g.left > W / 2 && g.width + 24 >= tw ? 'left:auto;top:auto;right:12px;bottom:12px' : ''
      }
      setSpot(s => { const n = !k ? 'none' : inView ? 'seen' : 'off'; return s === n ? s : n })
    }
    draw(); return () => cancelAnimationFrame(id)
  }, [cur, where, place])
  const putOff = () => { if (!cur) return; asked_.current = null; setLater(addLater(cur.id)); row.current = null; setCur(null); play(async a => { a.hold(rest()); a.pose({}, 'open'); a.say('Okay, not today.', 1400); await a.jump(rests(), .7) }) }
  const settled = (ok: boolean, words: string) => {
    if (!ok) { play(async a => { if (words) { a.hold('box'); a.pose({ lean: .1 }, 'sad'); await a.wait(2600) } a.hold('clipboard'); a.pose({}, 'open') }); return }
    document.querySelectorAll<HTMLIFrameElement>('.os-win iframe').forEach(f => { try { f.contentWindow?.dispatchEvent(new Event(SAVED_ELSEWHERE)) } catch { /* not ours */ } })
    const was = cur; asked_.current = null; setFixed(true); setFinds(l => l.filter(f => f.id !== was?.id))
    play(async a => { const on = row.current && mark.current ? mark.current : rests(); a.hold(null); a.pose({ aL: 2.8, aR: 2.8, mouth: 1 }, 'happy'); await a.jump(on, .5, { h: 110, flip: true }); a.burst('coin', a.A.x, a.A.y - 70, 8); a.say(words, 2600); await a.jump(on, .8, { h: 60 }); await a.wait(500)
      // The finished job goes with her: carried to her corner and thrown away.
      const chip = document.createElement('i'); chip.className = 'al-chip'; chip.textContent = '✓'; stage.current?.append(chip)
      try { a.carry = chip; a.pose({ aL: 3, aR: 3 }, 'happy'); await a.jump(rests(), .5, { h: 90 }); await a.walk(.72); a.carry = null; a.pose({ aL: 1, aR: 2.9, mouth: 1 }, 'wow'); await chip.animate([{ transform: chip.style.transform }, { transform: chip.style.transform + ' translate(70px,-90px) rotate(200deg) scale(.2)', opacity: 0 }], { duration: 480, easing: 'cubic-bezier(.3,0,.6,1)', fill: 'forwards' }).finished; await a.wait(200); a.pose({}, 'open') } finally { if (a.carry === chip) a.carry = null; chip.remove() } })
    window.setTimeout(() => { row.current = null; setFixed(false); setCur(null); setSpot('none'); void look() }, 5200)
  }
  // ── What is happening in the shop right now ──
  useEffect(() => {
    if (!here) return
    let at = 'now'; const told = new Set<string>()
    const ask = async () => {
      if (document.hidden) return
      let h: Happened; try { h = await read<Happened>('/api/aria-live/finds?since=' + encodeURIComponent(at), { fresh: true, quiet: true }) } catch { return }
      at = h.at; const ev = h.events.filter(e => !told.has(e.id)); ev.forEach(e => told.add(e.id)); if (!ev.length || state.current.open) return
      const sales = ev.filter(e => e.kind === 'sale'), e = ev.find(x => x.kind === 'order' || x.kind === 'booking') ?? sales[0] ?? ev[0]
      if (e.kind === 'order' || e.kind === 'booking') void look()
      if (!document.querySelector('.al-tag :focus')) { setBusyTalk(true); window.setTimeout(() => setBusyTalk(false), 4200) }
      play(async a => {
        const on = state.current.cur && row.current && mark.current ? mark.current : rests()
        if (e.kind === 'sale') { a.pose({ aL: 2.7, aR: 2.7, mouth: 1 }, 'happy'); a.say(sales.length > 1 ? `${sales.length} sales! The last was ${e.words}.` : `Sold! ${e.words}.`, 3200); a.burst('coin', a.A.x, a.A.y - 80, 4 + sales.length * 2); await a.jump(on, .6, { h: 80, flip: true }) }
        else if (e.kind === 'out') { a.pose({ aR: 2.4 }, 'open'); a.say(e.words, 2800); for (let i = 0; i < 4; i++) { a.Q.aR = i % 2 ? 1.7 : 2.4; await a.wait(200) } }
        else { a.pose({ aL: 2.6, aR: 2.6, mouth: 1 }, 'wow'); a.say(e.words, 4200); if (e.kind !== 'in') a.hold('parcel'); await a.jump(on, .7, { h: 130, flip: true }); if (e.kind === 'in') for (let i = 0; i < 4; i++) { a.Q.aR = i % 2 ? 1.7 : 2.5; await a.wait(180) } }
        await a.wait(1600); a.hold(state.current.cur ? 'clipboard' : rest()); a.pose({}, 'open')
      })
    }
    void ask(); const t = window.setInterval(() => void ask(), 25_000); return () => clearInterval(t)
  }, [here, read, look, play])
  // ── Nothing to do: she keeps herself busy, now and then ──
  useEffect(() => {
    if (!here || cur || open) return
    const bits: Array<(a: Aria) => Promise<void>> = [
      async a => { a.hold('cup'); a.pose({ sit: 1 }, 'happy'); await a.wait(5200) },
      async a => { a.pose({ aL: 2.8, aR: 2.8, mouth: .8, lean: .06 }, 'sleep'); await a.wait(900); a.pose({ aL: 1, aR: 1 }, 'open'); await a.wait(400) },
      async a => { for (let i = 0; i < 6; i++) { a.pose({ aL: i % 2 ? 2.5 : .8, aR: i % 2 ? .8 : 2.5, lean: i % 2 ? .1 : -.1, mouth: .6 }, 'happy'); await a.jump(a.A.plat ?? rests(), i % 2 ? .62 : .7, { h: 26 }) } },
      async a => { a.hold('lens'); a.pose({ lean: .1 }, 'keen'); await a.walk(.35); await a.wait(700); await a.walk(.85); await a.wait(500) },
      async a => { a.pose({ aL: 2.4, aR: 2.4, mouth: 1 }, 'wow'); for (let i = 0; i < 3; i++) { a.burst('coin', a.A.x, a.A.y - 90, 1); await a.wait(420) } a.pose({ mouth: 1 }, 'happy'); await a.wait(500) }]
    let n = Math.floor(Math.random() * bits.length); const t = window.setInterval(() => { const a = aria.current; if (!a || document.hidden || a.busy) return; const b = bits[n++ % bits.length]; a.act(async () => { await b(a); a.hold(rest()); a.pose({}, 'open') }) }, 26_000)
    return () => clearInterval(t)
  }, [here, cur, open])
  const found = finds.filter(f => !later.has(f.id)).length
  useEffect(() => { const e = document.documentElement; if (found) { e.style.setProperty('--aria-found', `"${found}"`); e.dataset.ariaFound = '' } else { delete e.dataset.ariaFound; e.style.removeProperty('--aria-found') } return () => { delete e.dataset.ariaFound } }, [found])

  // ── Asking ──
  async function ask(text: string) {
    const t = text.trim(); if (!t || thinking) return
    setQ(''); setSaid('')
    const wish = findApp ? openWish(t) : null, app = wish ? findApp!(wish) : null
    if (app) { const go = () => { app.run() }; if (aria.current && app.at) { const at = app.at, late = window.setTimeout(go, 1100); play(async a => { a.pose({ aL: 2.6, aR: 2.6, mouth: 1 }, 'wow'); a.say(`${app.name}, coming up.`, 1800); await a.jump(at, .5, { flip: true, h: 120 }); clearTimeout(late); go(); a.pose({}, 'open') }) } else go(); setOpen(false); return }
    const before = turns.filter(x => !x.failed).map(x => ({ role: x.role, content: x.content }))
    setTurns(l => [...l, { role: 'user', content: t }]); setThinking(true)
    play(async a => { a.hold('lens'); a.pose({ lean: .08 }, 'keen'); a.say('Let me look.', 2200); for (;;) { await a.walk(.7); await a.wait(700); await a.walk(.9); await a.wait(700) } })
    const r = await saveFetch('/api/owner/ask', { inline: true, alone: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, message: t, messages: before, conversation_id: conversation }) })
    const j = await r.json().catch(() => null) as { response?: string; conversation_id?: string | null; action?: unknown; actions?: ChatAction[] } | null
    setThinking(false)
    if (!r.ok || !j) { setTurns(l => [...l, { role: 'assistant', content: 'I couldn’t get to your shop’s numbers just then. Ask me again in a moment.', failed: true }]); play(async a => { a.hold('box'); a.pose({}, 'sad'); a.say('Hmm, I couldn’t reach it.'); await a.wait(3000); a.hold(null); a.pose({}, 'open') }); return }
    if (j.conversation_id) setConversation(j.conversation_id)
    const answer = j.response?.trim() || 'I don’t have that in your records.'
    setTurns(l => [...l, { role: 'assistant', content: answer, actions: j.actions ?? [], proposal: proposalFrom(j.action) }])
    play(async a => { a.hold(null); a.pose({ aL: 1.2, aR: 1.2, mouth: .8 }, 'happy'); a.say(inShort(answer), 6000); await a.jump(panel.current ?? rests(), .86); await a.wait(1200); a.pose({}, 'open') })
  }
  // ── Handing work over ──
  async function hand(text: string) {
    const t = text.trim(); if (!t || busy) return
    setBusy(true); setSaid('')
    const r = await saveFetch('/api/owner/jobs', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, ask: t }) })
    setBusy(false)
    if (!r.ok) { setSaid('I couldn’t take that on just now. Please try again.'); return }
    setQ(''); setSaid('I’m on it. Carry on, I’ll come and find you.'); void check(true)
    play(async a => { a.pose({ aL: 2.7, aR: 2.7, mouth: 1 }, 'happy'); a.say('Leave it with me.', 2600); a.burst('puff', a.A.x, a.A.y - 6, 6); await a.jump(panel.current ?? rests(), .3, { h: 90, flip: true }); await a.walk(.86); a.pose({}, 'open') })
  }
  // ── The owner's yes or no ──
  const top = wait?.[skip] ?? null
  async function answer(action: 'approve' | 'decline') {
    if (!top || busy) return
    setBusy(true)
    const r = await saveFetch('/api/owner/decisions', { inline: true, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ business_id: businessId, id: top.id, action }) })
    const j = await r.json().catch(() => null) as { error?: string; reward_window_result?: { ok?: boolean; message?: string } } | null
    setBusy(false)
    if (r.status === 428) { onOpen('/dashboard/approvals', 'Approvals'); return }
    if (!r.ok && j?.error !== 'not_waiting') { setSaid('That didn’t go through. Open it to see why.'); play(async a => { a.hold('box'); a.pose({}, 'sad'); await a.wait(2400); a.hold(null); a.pose({}, 'open') }); return }
    setWait(l => (l ?? []).filter(x => x.id !== top.id)); setSkip(0)
    if (!r.ok) { setSaid('That one was already answered.'); return }
    if (j?.reward_window_result?.ok === false) { setSaid(j.reward_window_result.message ?? 'Approved, but it could not be carried out.'); return }
    setSaid(action === 'approve' ? 'Done.' : 'Okay, I’ve dropped it.')
    if (action === 'approve') play(async a => { a.pose({ aL: 2.7, aR: 2.7, mouth: 1 }, 'happy'); a.say('Stamped!', 1600); a.burst('coin', a.A.x, a.A.y - 80, 8); await a.jump(panel.current ?? rests(), .86, { h: 110, flip: true }); await a.wait(500); a.pose({}, 'open') })
    else play(async a => { a.pose({ aR: 1.6 }, 'open'); a.say('No worries.', 1600); await a.wait(900); a.pose({}, 'open') })
  }

  /** Her picture stands in until the live one is drawn, or for good when less movement was asked for. It sits where she would. */
  const [seat, setSeat] = useState<HTMLElement | null>(null)
  useEffect(() => { setSeat(perch?.() ?? null) })
  const still = <button className="al-still" aria-label="Aria" onClick={() => setOpen(!open)}><AriaFace size={96} /></button>
  if (!here && !open) return null
  const last = turns.length - 1, doneToday = jobs?.done_today ?? []
  return <div className={'al-desk al-' + where} data-drawn={drawn || undefined}>
    {day && <DayBox onClose={() => setOpen(false)} onAsk={() => setTab('ask')} onOpen={(r, n) => { setOpen(false); onOpen(r, n) }} onPlain={() => setTab('ask')} begin={begin.current} />}
    {open && !day && <section ref={panel} className="al-panel" data-p="panel" role="dialog" aria-label="Aria" onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false) } }}>
      <header><h2>{thinking ? 'Having a look' : running ? `Working on ${running === 1 ? 'one thing' : running + ' things'}` : 'What can I take off your hands?'}</h2><button aria-label="Close" onClick={() => setOpen(false)}><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M5.5 5.5l9 9M14.500 5.500l-9 9" /></svg></button></header>
      <div className="al-scroll">
        {top && <article className="al-card al-ask"><p className="t">{top.title ?? 'Something needs your say'}</p>{(top.aria_reason || top.subtitle) && <p>{top.aria_reason ?? top.subtitle}</p>}
          <div className="row">{top.requires_stepup ? <button className="hot" onClick={() => onOpen('/dashboard/approvals', 'Approvals')}>Check and approve</button> : <button className="hot" disabled={busy} onClick={() => void answer('approve')}>{busy ? 'One moment…' : 'Yes, do it'}</button>}<button disabled={busy} onClick={() => void answer('decline')}>No</button>{wait && wait.length > 1 && <button className="link" onClick={() => setSkip(s => (s + 1) % wait.length)}>{skip + 1} of {wait.length}, next</button>}</div></article>}
        {said && <p role="status" className="al-said">{said}</p>}
        {!!jobs?.running.length && <div className="al-card"><p className="t">Doing now</p>{jobs.running.map(j => <div key={j.id} className={'al-job ' + j.status}><i /><span><b>{j.title}</b><small>{stepOf(j)}</small></span></div>)}</div>}
        {doneToday.length > 0 && <div className="al-card"><p className="t">Finished today</p>{doneToday.slice(0, 4).map(j => <button key={j.id} className={'al-job ' + j.status} onClick={() => onOpen(j.output_id ? '/dashboard/ask-aria?made=' + j.output_id : '/dashboard/aria', 'Ask Aria')}><i /><span><b>{j.title}</b><small>{j.status === 'failed' ? 'It didn’t work this time' : 'Ready to open'}</small></span></button>)}</div>}
        {turns.map((t, i) => <div key={i} className={'al-turn ' + t.role}>{t.role === 'user' ? t.content : <AnswerMarkdown text={t.content} idPrefix={'desk' + i} openSrc={source} onToggleSrc={setSource} />}
          {t.proposal && <StagedActionCard proposal={t.proposal} conversationId={conversation} active={i === last && !thinking} sendTurn={m => void ask(m)} prefill={m => { setQ(m); box.current?.focus() }} disabled={thinking} />}
          {t.role === 'assistant' && i === last && !t.failed && turns[i - 1]?.role === 'user' && t.actions?.some(x => x.type === 'create_job') && <button className="al-more" onClick={() => void hand(turns[i - 1].content)}>Do the full version in the background</button>}</div>)}
        {thinking && <p className="al-said" role="status">Reading your shop’s records…</p>}
        {!top && !turns.length && !running && !doneToday.length && !said && <p className="al-said">{unread ? 'I couldn’t read what’s waiting just now.' : wait === null ? 'One moment…' : 'Nothing needs you right now.'}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={e => { e.preventDefault(); void ask(q) }}>
        <input ref={box} value={q} onChange={e => setQ(e.target.value)} placeholder={findApp ? 'Ask, or say “open stock”' : 'Ask Aria anything'} aria-label="Ask or tell Aria anything" maxLength={600} />
        <div className="row"><button type="submit" className="hot" disabled={!q.trim() || thinking}>Ask</button><button type="button" disabled={!q.trim() || busy} onClick={() => void hand(q)}>Do it in the background</button></div>
      </form>
      <footer><button className="link" onClick={() => setTab('day')}>Today with Aria</button><button className="link" onClick={() => onOpen(q.trim() ? '/dashboard/ask-aria?q=' + encodeURIComponent(q.trim()) : '/dashboard/ask-aria', 'Ask Aria')}>Open the full chat</button>
        {here ? <button className="link" onClick={() => { setOpen(false); const go = () => setCompanion(false); if (aria.current) { window.setTimeout(go, 1700); play(async a => { a.pose({ aR: 2.4, mouth: 1 }, 'happy'); a.say('Call me if you need me.', 1500); await a.wait(1500) }) } else go() }}>Step off my screen</button> : !away && <button className="link" onClick={() => setCompanion(true)}>Come out on my screen</button>}</footer>
    </section>}
    {cur && !open && <div ref={mark} className={'al-mark' + (fixed ? ' ok' : '')} data-p="mark" aria-hidden="true" />}
    {cur && !open && !away && <div ref={tagAt} className={fixed || busyTalk ? 'al-hush' : ''}><FindTag find={cur} small={spot === 'none' && grown !== cur.id && (place().home ? window.innerWidth < 768 : true) && ((where === 'canopy' && !place().home) || !cur.pages.some(x => place().path.startsWith(x) && window.innerWidth >= 768))} onGrow={() => { setGrown(cur.id); play(async a => { a.hold('clipboard'); a.pose({ aR: 1.3 }, 'keen'); await a.jump(rests(), .7, { h: 40 }); a.pose({}, 'keen') }) }} left={Math.max(0, found - 1)} away={spot === 'off'} onShow={() => row.current?.el.scrollIntoView({ block: 'center', behavior: 'smooth' })} onWork={() => play(async a => { a.hold('lens'); a.pose({ lean: .08 }, 'keen'); await a.wait(6000) })} onDone={settled} onLater={putOff}
      onScene={(job, id) => { asked_.current = null; begin.current = { job, id }; setTab('day'); setOpen(true); window.setTimeout(() => { begin.current = null }, 1500) }} onOpen={(h, n) => { gone.current.add(cur.id); asked_.current = null; setCur(null); onOpen(h, n) }} /></div>}
    <div ref={ground} className="al-ground" data-p="floor-line" aria-hidden="true" />
    {here && !drawn && !day && (seat?.isConnected ? createPortal(still, seat) : still)}
    <div ref={stage} className="al-stage" />
  </div>
}
