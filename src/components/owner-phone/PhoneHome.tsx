'use client'
import './phone.css'
import './system.css'
import dynamic from 'next/dynamic'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import localFont from 'next/font/local'
import { AppWindow, Bell, Camera, Bluetooth, Flashlight, Grip, Images, LayoutGrid, Layers, Lock, Smile, MessageSquare, Moon, Pencil, Phone, Plus, ScanLine, Search, Settings, Settings2, SlidersHorizontal, Signal, Sun, Undo2, Volume2, Wifi, X } from 'lucide-react'
import { useOwnerBusiness } from '@/app/owner/[slug]/OwnerBusinessContext'
import { DecisionSheet } from '@/components/owner-app/DecisionSheet'
import { PushOptIn } from '@/components/owner-app/PushOptIn'
import { ALL_ITEMS, ALWAYS_SECTIONS } from '@/components/dashboard/Sidebar'
import { areaOf, AREAS, UNLISTED } from '@/components/dashboard/next/areas'
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import { badgeText, CAMERA, dockApps, EMPTY, fitRows, HOME_APPS, PICTURE_DOCK, libraryLinks, PHOTOS, phoneKind, readArrangement, showGlance, systemApps, type Arrangement, spaceApps, type PhoneApp, type PhoneKind } from '@/lib/owner-phone/apps'
import { ACROSS, cardHeight, CARDS, FIRST, countOpen, START, wearing, type Design, FRESH, inOrder, laterUntil, moveKey, pack, PART, partOfDay, readSaved, suggest, type Look, type Saved, type Theme } from '@/lib/owner-phone/layout'
import { ahead, asked, comingUp, liveLine, oneTap, quickApprove, sortWaiting, under, versus, type Facts, type Pile } from '@/lib/owner-phone/live'
import { buzz, reduced, rubber, Slider, spring, type Part } from '@/lib/owner-phone/motion'
import { isNative, native, type InstalledApp } from '@/lib/owner-phone/native'
import { AppWindows, type Deck } from './AppWindows'
import { AMark, Ask, Bars, Hello, Orb, Ring, WeatherFace, type Weather } from './cards'
import { IconDefs, PhoneIcon, toneColor, type Tone } from './icons'
import { AppTile, Done, GridHome, LibraryRow, ListHome, LookPicture, TilesHome, tileSize, useHold, type OnHold, type Tile } from './looks'
import { Chev, SwipeRow } from './panels'
import { askForTilt, useDepth } from './depth'
import { companionOn, COMPANION_EVENT, COMPANION_KEY, setCompanion } from '@/lib/aria-live/desk'
import { herLines } from '@/lib/owner-phone/space'
import { DateRow, HoldToClear, SalesCard, useDock, WaitingCard, WeatherFull, WeatherPill, type FullWeather } from './polish'
import { saveFetch } from '@/lib/api/save-fetch'
import { PHONE_KEY } from './PhoneHomeBar'
import { useDrag, type Drag } from './use-drag'
import { DoItForMe, type Errands } from './DoItForMe'
import { Live } from './Live'
import { PhoneSettings } from './PhoneSettings'
import { findSetting, pageOf, type System } from '@/lib/owner-phone/about'
import { match, type Hands } from '@/lib/owner-phone/phone-tools'
import type { Step } from '@/lib/owner-phone/do-it'
import { usePhoneData } from './use-phone-data'

// An iPhone uses its own system font. Inter (SIL Open Font License 1.1) is for every other phone, and only then is it fetched.
const font = localFont({ src: './inter-latin.woff2', weight: '100 900', variable: '--font-phone', display: 'swap', preload: false })
const PAPERS = { Canopy: 'canopy', Harbour: 'harbour', Dusk: 'dusk', Slate: 'slate' } as const
type Paper = keyof typeof PAPERS
const WEAR: [Design, string][] = [['pearl', 'Lilac'], ['aqua', 'Green'], ['canopy', 'Canopy']]
const LOOKS: [Look, string][] = [['grid', 'Grid'], ['list', 'List'], ['tiles', 'Tiles']]
const THEMES: [Theme, string][] = [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']]
const HomeAria = dynamic(() => import('./HomeAria'), { ssr: false })
const toneOf = (href: string): Tone => (/^\/owner\/[^/]+\/space\/shelf/.test(href) ? 'Stock' : /^\/owner\/[^/]+\/space\/sales/.test(href) ? 'Money' : /^\/owner\/[^/]+\/space\//.test(href) ? 'Team' : href.startsWith('/') ? areaOf(href) : 'Phone')
type Layer = 'shade' | 'control' | 'library' | 'add' | 'weather' | 'settings' | 'do'
/** Panels that come up from the bottom. */
const fromBelow = (l: Layer | null) => l === 'library' || l === 'add' || l === 'weather' || l === 'settings' || l === 'do'
interface Found { products: { id: string; name: string; price: number | null; stock: number | null }[]; customers: { id: string; name: string; last_visit_at: string | null }[]; staff: { id: string; name: string; position: string | null }[] }

const store = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode: the choice lasts until the app closes */ } },
}
const clock = (d: Date) => d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[ap]m/i, '')
const dollars = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('en-AU')
const ymd = (d: Date) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0')
/** After the first visit in this tab the page is drawn on the phone only, so what it remembers can be used from the first frame. */
let been = false
let lastFit = { rows: 6, gap: 16 }

/** A card on the home screen. Tap opens, hold offers its size. */
function Card({ t, wide, waiting, label, children, onHold }: { t: Tile; wide: boolean; waiting?: boolean; label?: string; children: React.ReactNode; onHold: OnHold }) {
  return <button type="button" className={'ap-wd' + (wide ? ' wide' : '')} data-waiting={waiting || undefined} aria-label={label} {...useHold(t, onHold)}><span className="ap-cd">{children}</span><span>{t.label}</span></button>
}

export interface Place { lat: number; lng: number; label: string; tz: string }
export function PhoneHome({ isOwner, industry, name = '', place: where = null, build = null }: { isOwner: boolean; industry: string; name?: string; place?: Place | null; /** The published code this page came from. */ build?: string | null }) {
  const business = useOwnerBusiness()
  const root = useRef<HTMLDivElement>(null), home = useRef<HTMLElement>(null), pages = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null), photosRef = useRef<HTMLInputElement>(null)
  const K = 'aria_phone_' + business.id, again = been && typeof window !== 'undefined'
  const [now, setNow] = useState<Date | null>(() => (again ? new Date() : null))
  const [layer, setLayer] = useState<Layer | null>(null)
  const [warm, setWarm] = useState(false)
  const [glance, setGlance] = useState(false)
  const [arr, setArr] = useState<Arrangement>(() => (again ? readArrangement(store.get(K + '_icons')) : EMPTY))
  const [saved, setSaved] = useState<Saved>(() => (again ? readSaved(store.get(K + '_os')) : FRESH))
  const [paper, setPaper] = useState<Paper>(() => { const w = again ? store.get(K + '_paper') : null; return w && w in PAPERS ? (w as Paper) : 'Canopy' })
  const [kind, setKind] = useState<PhoneKind>(() => (again ? phoneKind(navigator.userAgent, navigator.maxTouchPoints) : 'other'))
  const [installed, setInstalled] = useState<InstalledApp[]>([])
  const [isHome, setIsHome] = useState<boolean | null>(null)
  const [can, setCan] = useState<string[]>([])
  const [torch, setTorch] = useState(false)
  const [net, setNet] = useState<{ wifi?: boolean; mobile?: boolean; bluetooth?: boolean }>({})
  const [level, setLevel] = useState({ bright: 50, volume: 50 })
  const [sys7, setSys7] = useState<System | null>(null), [setPage7, setSetPage] = useState<string | null>(null), [talking7, setTalking] = useState<{ first: Step | null } | null>(null), [errands, setErrands] = useState<Errands | null>(null)
  const [nightOut, setNightOut] = useState(false)
  const dark = saved.theme === 'dark' || (saved.theme === 'auto' && nightOut)
  useEffect(() => { const m = matchMedia('(prefers-color-scheme: dark)'), f = () => setNightOut(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  const [page, setPage] = useState(0)
  const [fit, setFit] = useState(lastFit)
  const [turning, setTurning] = useState(false)
  const [q, setQ] = useState('')
  const [found, setFound] = useState<Found | null>(null)
  const [menu, setMenu] = useState<{ t: Tile; at: DOMRect } | null>(null)
  const [open, setOpen] = useState<Pile | null>(null)
  const [editing, setEditing] = useState(false)
  const deck = useRef<Deck>(null), [apps, setApps] = useState({ mode: 'home' as 'home' | 'app' | 'deck', count: 0 }), [topLight, setTopLight] = useState<boolean | null>(null)
  const { today, todayFailed, decisions, queueFailed, queueRead, running, done, tile: usual, acts, disabled, load, decide, ask } = usePhoneData(business.id, isOwner, apps.mode === 'app')
  const [acting, setActing] = useState<string | null>(null)
  const [notes, setNotes] = useState<Record<string, string>>({})
  const before = useRef<{ saved: Saved; arr: Arrangement } | null>(null)

  /* ── what this phone remembers ── */
  const layerNow = useRef<Layer | null>(null)
  /* Each panel moves by itself over a home screen that stands still: nothing under it has to be drawn again. */
  const panelParts = useCallback((): Part[] => {
    const n = layerNow.current, r = root.current
    if (!n || !r) return []
    const el = r.querySelector<HTMLElement>('[data-panel=' + n + ']'), dim = r.querySelector<HTMLElement>('.ap-dim'), up = fromBelow(n), out: Part[] = []
    if (el) out.push([el, p => ({ transform: 'translate3d(0,' + (up ? 1 - p : p - 1) * 100 + '%,0)' })])
    if (dim) out.push([dim, p => ({ opacity: String(Math.min(1, Math.max(0, p))) })])
    return out
  }, [])
  /** What to do once the panel is gone: one big movement at a time, never two over each other. */
  const then = useRef<(() => void) | null>(null)
  const panel = useRef<Slider | null>(null)
  panel.current ??= new Slider(0, panelParts, isOpen => { if (isOpen) return; layerNow.current = null; setLayer(null); (document.activeElement as HTMLElement | null)?.blur?.(); const f = then.current; then.current = null; f?.() })
  const show = (n: Layer, p = 0) => { if (layerNow.current && layerNow.current !== n) { panel.current!.grab(); panel.current!.p = 1; p = 1 } layerNow.current = n; if (n === 'library') setQ(''); panel.current!.grab(); panel.current!.p = p; setMenu(null); setLayer(n) }
  // a panel that is not drawn yet starts to move as soon as it is
  const openPanel = (n: Layer) => { const same = layerNow.current === n; show(n); if (same) panel.current!.go(true); else going.current = true }
  const openPanel7 = useRef(openPanel); openPanel7.current = openPanel
  /** The keyboard goes before the panel does. A search box that still has the keyboard while it slides away makes the browser drag the whole phone after it. */
  const quiet = () => (document.activeElement as HTMLElement | null)?.blur?.()
  const shut = useCallback(() => { quiet(); panel.current!.go(false) }, [])
  // and nothing may ever scroll the phone itself: its home screen would be left half way up
  useEffect(() => {
    const r = root.current
    if (!r) return
    const back = () => { for (const e of [r, home.current]) if (e && (e.scrollTop || e.scrollLeft)) e.scrollTo(0, 0) }
    back(); r.addEventListener('scroll', back, { capture: true, passive: true }); window.visualViewport?.addEventListener('resize', back)
    return () => { r.removeEventListener('scroll', back, { capture: true }); window.visualViewport?.removeEventListener('resize', back) }
  }, [])
  const going = useRef(false)
  useLayoutEffect(() => { const s = panel.current!; if (going.current) { going.current = false; s.set(s.p); s.go(true) } else if (layer) s.set(s.grab()) }, [layer, warm])
  // a panel that opens is where reading and the keyboard carry on
  useEffect(() => { if (layer || menu) document.querySelector<HTMLElement>(menu ? '.ap-menu' : '[data-panel=' + layer + ']')?.focus({ preventScroll: true }) }, [layer, menu])

  const lockParts = useCallback((): Part[] => {
    const r = root.current, g = r?.querySelector<HTMLElement>('.ap-glance'), h = home.current, soft = r?.querySelector<HTMLElement>('.ap-wp.soft'), out: Part[] = []
    if (g) out.push([g, p => ({ transform: 'translate3d(0,' + (p - 1) * 100 + '%,0)', opacity: String(Math.max(0, Math.min(1, p * 1.5 - 0.3))) })])
    // the home screen comes up from behind as the lock screen leaves
    if (h) out.push([h, p => ({ transform: 'scale(' + (1 + 0.14 * Math.max(0, p)) + ')', opacity: String(Math.max(0, Math.min(1, 1.25 - p * 1.9))) })])
    if (soft) out.push([soft, p => ({ opacity: String(Math.max(0, Math.min(1, 1 - p))) })])
    return out
  }, [])
  const lock = useRef<Slider | null>(null)
  lock.current ??= new Slider(0, lockParts, on => { if (!on) setGlance(false) }, { response: 0.46, damping: 0.9 })
  const sliding = useRef(false), lockNow = useCallback((slide = false) => { setGlance(true); lock.current!.grab(); if (slide) sliding.current = true; else lock.current!.p = 1 }, [])
  const unlock = () => lock.current!.go(false)
  useLayoutEffect(() => { if (!glance) return; const l = lock.current!; l.set(l.p); if (sliding.current) { sliding.current = false; l.go(true) } }, [glance])

  useEffect(() => {
    been = true
    try { sessionStorage.setItem(PHONE_KEY, business.slug) } catch { /* no strip on Aria pages then; the back gesture still works */ }
    setArr(readArrangement(store.get(K + '_icons')))
    setSaved(readSaved(store.get(K + '_os')))
    const w = store.get(K + '_paper')
    if (w && w in PAPERS) setPaper(w as Paper)
    setKind(phoneKind(navigator.userAgent, navigator.maxTouchPoints))
    if (showGlance(Number(store.get(K + '_used')) || null, Date.now())) lockNow()
    store.set(K + '_used', String(Date.now()))
    setNow(new Date())
    const t = window.setInterval(() => setNow(new Date()), 5000), w2 = window.setTimeout(() => setWarm(true), 1500)
    const back = () => { if (document.visibilityState !== 'visible') { store.set(K + '_used', String(Date.now())); return } if (showGlance(Number(store.get(K + '_used')) || null, Date.now())) lockNow() }
    document.addEventListener('visibilitychange', back)
    return () => { window.clearInterval(t); window.clearTimeout(w2); document.removeEventListener('visibilitychange', back) }
  }, [K, business.slug, lockNow])
  const design = saved.design, lockPaper = design === 'canopy' ? PAPERS[paper] : design === 'aqua' ? 'aqua-lock' : design, homePaper = design === 'canopy' ? null : design === 'aqua' ? 'aqua' : 'pearl-soft'
  // dark writing in the phone's own top bar on a light wallpaper, light writing on a dark one
  useEffect(() => { if (isNative()) void native('bars', (topLight ?? (design !== 'canopy' && !dark)) ? 'dark' : 'light') }, [design, dark, topLight])
  const [weather, setWeather] = useState<Weather | null>(null)
  useEffect(() => {
    if (!where) return
    const read = () => { ask<Weather>('/api/weather?mode=now&lat=' + where.lat + '&lng=' + where.lng + (where.tz ? '&tz=' + encodeURIComponent(where.tz) : '')).then(setWeather, () => setWeather(w => w ?? {})) }
    read(); const t = window.setInterval(read, 30 * 60_000)
    return () => window.clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- a shop does not move
  }, [where?.lat, where?.lng, ask])
  const [full, setFull] = useState<FullWeather | null>(null)
  const readFull = () => { if (!where) return; setFull(null); ask<FullWeather>('/api/weather?mode=full&lat=' + where.lat + '&lng=' + where.lng + (where.tz ? '&tz=' + encodeURIComponent(where.tz) : '')).then(setFull, () => setFull({})) }
  const seeWeather = () => { readFull(); openPanel('weather') }
  const saveArr = (a: Arrangement) => { setArr(a); store.set(K + '_icons', JSON.stringify(a)) }
  const savePaper = (w: Paper) => { setPaper(w); store.set(K + '_paper', w) }
  const saveOs = useCallback((f: (s: Saved) => Saved) => setSaved(s => { const n = f(s); store.set(K + '_os', JSON.stringify(n)); return n }), [K])

  /* ── inside the Android app: the phone's real apps ── */
  useEffect(() => {
    if (!isNative()) return
    const read = () => {
      void native<InstalledApp[]>('apps').then(a => { if (Array.isArray(a)) setInstalled(a) })
      void native<boolean>('isHome').then(setIsHome)
      void native<string[]>('can').then(a => { if (Array.isArray(a)) setCan(a) })
      void native<typeof net>('net').then(v => { if (v) setNet(v) })
      void native<typeof level>('levels').then(v => { if (v) setLevel(v) })
      void native<boolean>('torchOn').then(v => setTorch(v === true))
    }
    read()
    void native('watch', { business_id: business.id, slug: business.slug })
    const back = () => { if (document.visibilityState === 'visible') read() }
    document.addEventListener('visibilitychange', back)
    return () => document.removeEventListener('visibilitychange', back)
  }, [business.id, business.slug])
  /** The phone's own home and back: shut what is open, one thing at a time. Answers whether there was anything to shut. */
  const stepBack = useRef<() => boolean>(() => false)
  stepBack.current = () => {
    if (apps.mode !== 'home') return deck.current?.back() ?? false
    if (open) setOpen(null); else if (talking7 && !layer) setTalking(null); else if (menu) setMenu(null); else if (layer === 'settings' && setPage7) setSetPage(null); else if (layer) shut(); else if (editing) setEditing(false)
    else if (pages.current && (pages.current.scrollLeft > 4 || pages.current.scrollTop > 4)) pages.current.scrollTo({ left: 0, top: 0, behavior: 'smooth' })
    else return false
    return true
  }
  useEffect(() => {
    const w = window as Window & { ariaBack?: () => boolean }, goHome = () => { deck.current?.home(); setOpen(null); setMenu(null); setEditing(false); if (layerNow.current) shut(); pages.current?.scrollTo({ left: 0, top: 0, behavior: 'smooth' }) }
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') stepBack.current() }
    w.ariaBack = () => stepBack.current()
    // the phone's own assistant button
    const assist = () => { if (!isOwner) return; deck.current?.home(); setOpen(null); setMenu(null); setEditing(false); setGlance(false); if (layerNow.current) shut(); setTalking({ first: null }) }
    window.addEventListener('aria-home', goHome); window.addEventListener('keydown', k); window.addEventListener('aria-assist', assist)
    return () => { delete w.ariaBack; window.removeEventListener('aria-assist', assist); window.removeEventListener('aria-home', goHome); window.removeEventListener('keydown', k) }
  }, [shut, isOwner])

  const onMode = useCallback((mode: 'home' | 'app' | 'deck', count: number) => setApps(o => (o.mode === mode && o.count === count ? o : { mode, count })), [])

  /* ── opening things ── */
  const library = useMemo(() => (isOwner ? libraryLinks([Object.values(ALL_ITEMS), ...ALWAYS_SECTIONS.map(s => s.items), UNLISTED, spaceApps(business.slug).map(a => ({ href: a.href, label: a.label }))], industry, disabled) : []), [business.slug, isOwner, industry, disabled])
  const known = useMemo(() => new Map([...HOME_APPS, ...dockApps(business.slug), ...spaceApps(business.slug)].map(a => [a.href, a])), [business.slug])
  const openApp = useCallback((a: { href: string; id?: string; label?: string }, el?: HTMLElement) => {
    store.set(K + '_used', String(Date.now()))
    if (a.href === CAMERA) { cameraRef.current?.click(); return }
    if (a.href === PHOTOS) { photosRef.current?.click(); return }
    // the phone has one Settings: this shop's settings are its first row
    if (a.id === 'settings') { setSetPage(null); openPanel7.current('settings'); return }
    if (!a.href.startsWith('/')) {
      if (isNative()) { void native('link', a.id ?? a.href).then(ok => { if (ok !== true) window.location.href = a.href }); return }
      if (/^https:/.test(a.href)) window.open(a.href, '_blank', 'noopener'); else window.location.href = a.href
      return
    }
    const path = a.href.split(/[?#]/)[0], k = known.get(path), tone = toneOf(path)
    const r = (el?.querySelector('.ap-cd') ?? (el?.classList.contains('ap-lt') ? el : el?.querySelector('.ap-ic')) ?? el)?.getBoundingClientRect()
    if (k) saveOs(s => ({ ...s, habits: countOpen(s.habits, k.id, partOfDay(new Date().getHours())) }))
    deck.current?.open({ href: a.href, label: k?.label ?? a.label ?? library.find(l => l.href === path)?.label ?? 'Aria', icon: k?.id ?? (a.id && !a.id.startsWith('added:') ? a.id : undefined), tone, color: (root.current && getComputedStyle(root.current).getPropertyValue('--b-' + tone).trim()) || toneColor(tone)}, r ? { l: r.left, t: r.top, w: r.width, h: r.height } : null)
  }, [K, known, library, saveOs])
  // the page starts to load when the thumb lands, before it lifts
  const touch = useCallback((t: Tile) => { if (t.app?.id !== 'settings' && t.app?.href.startsWith('/')) deck.current?.ready(t.app.href) }, [])

  /* ── what there is ── */
  const day = ymd(now ?? new Date(0)), t0 = now?.getTime() ?? 0
  const sorted = useMemo(() => sortWaiting(decisions, saved.later, saved.hidden, t0), [decisions, saved.later, saved.hidden, t0])
  // one question is counted once, however often it was asked, and news is not a question
  const { ask: toAnswer, news, later, hidden: away } = sorted, fresh = toAnswer.map(p => p.d), waiting = toAnswer.length
  const facts: Facts = { sales: isOwner && today ? today.sales : null, tile: isOwner ? usual : null, acts, onShift: today ? today.active_staff_names ?? [] : null, waiting: fresh, working: running[0]?.title ?? null }
  const tile = (a: PhoneApp): Tile => ({ key: a.id, label: a.label, tone: toneOf(a.href), icon: a.id, badge: a.domain ? fresh.filter(d => d.domain === a.domain).length : undefined, line: liveLine(a.id, facts, day), app: a, run: el => openApp(a, el) })
  const allowed = (a: PhoneApp) => isOwner || a.member
  const spaces = spaceApps(business.slug), sys = systemApps(kind), aria = dockApps(business.slug).filter(allowed), picture = design !== 'canopy'
  // an iPhone has no empty dialler to open and a computer has no texts: the next of its own apps takes that place
  const dockIds = picture ? (() => { const have = PICTURE_DOCK.filter(i => i === 'aria' || sys.some(a => a.id === i)); for (const a of sys) if (have.length < 4 && !have.includes(a.id)) have.unshift(a.id); return have })() : []
  const dock = (picture ? dockIds.map(i => aria.find(a => a.id === i) ?? sys.find(a => a.id === i)!) : aria).map(tile).map(t => (picture && t.key === 'aria' ? { ...t, icon: 'ariaos' } : t))
  const homeTiles: Tile[] = [
    ...(picture ? aria.filter(a => a.id !== 'aria' && !arr.hidden.includes(a.id)).map(tile) : []),
    // the 3D apps come after the stock, so what is used every day keeps its place
    ...HOME_APPS.flatMap(a => (a.id === 'stock' ? [a, ...(isOwner ? spaces : [])] : [a])).filter(a => allowed(a) && !arr.hidden.includes(a.id)).map(tile),
    ...(isOwner ? arr.added : []).map(a => tile({ id: 'added:' + a.href, label: a.label, href: a.href })),
  ]
  const phoneTiles = sys.filter(a => !(isNative() && ['sys-calendar', 'sys-maps', 'sys-web'].includes(a.id) && installed.length && !(a.id === 'sys-web' && isOwner && can.includes('site')))).map(a => (a.id === 'sys-web' && isOwner && can.includes('site') ? { ...tile(a), label: 'Aria browser', app: undefined, run: () => setTalking({ first: { do: 'browse', address: '' } }) } : tile(a)))
  const realTiles: Tile[] = installed.map(a => ({ key: 'pkg:' + a.pkg, label: a.label, tone: 'Phone', img: a.icon, run: () => { void native('open', a.pkg) } }))
  const own = [...phoneTiles.filter(t => !dockIds.includes(t.key)), ...realTiles].filter(t => !arr.hidden.includes(t.key))
  const tiles = new Map([...homeTiles, ...own].map(t => [t.key, t]))
  const part = running[0] ? (running[0].steps.length > 1 ? Math.min(1, running[0].progress_step / running[0].steps.length) : null) : undefined
  const names = today?.active_staff_names ?? [], next = comingUp(acts, day)
  const asOf = today?._cached_at ? 'As of ' + clock(new Date(today._cached_at)) : ''

  /* ── hold, and the menu it opens ── */
  const menuTap = useRef(false), held = useRef(false), lifted = useRef<HTMLElement | null>(null)
  const hold: OnHold = (t, at, el) => { if (editing) return; menuTap.current = false; held.current = true; lifted.current = el.closest<HTMLElement>('[data-k]'); setMenu({ t, at }) }
  useEffect(() => { const off = () => { held.current = false }; window.addEventListener('pointerup', off); window.addEventListener('pointercancel', off); return () => { window.removeEventListener('pointerup', off); window.removeEventListener('pointercancel', off) } }, [])
  const startEdit = () => { before.current = { saved, arr }; setMenu(null); setEditing(true) }
  const canRemove = (k: string) => k.startsWith('w:') || k.startsWith('added:') || [...HOME_APPS, ...dockApps(''), ...spaceApps('')].some(a => a.id === k) || k.startsWith('sys-') || k.startsWith('pkg:')
  const remove = (k: string) => { buzz(); if (k.startsWith('w:')) saveOs(s => ({ ...s, cards: s.cards.filter(c => c !== k) })); else saveArr(k.startsWith('added:') ? { ...arr, added: arr.added.filter(a => 'added:' + a.href !== k) } : { ...arr, hidden: [...arr.hidden.filter(x => x !== k), k] }) }
  const resize = (k: string) => { buzz(); saveOs(s => { if (k.startsWith('w:')) return { ...s, wide: s.wide.includes(k) ? s.wide.filter(x => x !== k) : [...s.wide, k] }; const [w, h] = tileSize(k, s); return { ...s, tile: { ...s.tile, [k]: w === 1 ? [2, 1] : h === 1 ? [2, 2] : [1, 1] } } }) }

  /* ── cards: only what was really read ── */
  const money = (d: OwnerDecision) => (d.amount_cents != null ? dollars(d.amount_cents / 100) : null)
  const cardTile = (key: string, label: string, run: (el?: HTMLElement) => void): Tile => ({ key, label, tone: 'Home', run })
  const face = (n: string, i: number) => <i key={n + i} data-i={i % 4}>{n.trim().charAt(0).toUpperCase()}</i>
  const talk7 = () => setTalking({ first: null })
  const toAria = (el: HTMLElement) => openApp({ href: '/owner/' + business.slug + '/aria' }, el)
  const cards: Record<string, { label: string; owner?: boolean; off?: boolean; still?: boolean; view: (wide: boolean) => JSX.Element }> = {
    'w:hello': { label: 'Greeting', still: true, view: () => <Hello hour={now?.getHours() ?? null} name={name} shop={business.name} /> },
    'w:ask': { label: 'Ask Aria', still: true, view: () => <Ask bar={picture} say={isOwner ? talk7 : toAria} mic={isOwner ? talk7 : undefined} scan={isOwner ? el => openApp({ href: '/dashboard/receipt-scan', label: 'Scan a receipt' }, el) : undefined} /> },
    'w:date': { label: 'Date and weather', still: true, view: () => { const said = (month: 'long' | 'short') => now?.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month }).replace(',', '') ?? ' ', date = said('long').length > 19 ? said('short') : said('long'), h = now?.getHours() ?? null; return <DateRow title={design === 'aqua' && h !== null ? (h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening') + (name ? ', ' + name : '') : date} sub={design === 'aqua' ? date : undefined}><WeatherPill w={weather} place={!!where} open={seeWeather} /></DateRow> } },
    'w:weather': { label: 'Weather', off: !where, view: wide => <Card wide={wide} onHold={hold} t={cardTile('w:weather', 'Weather', seeWeather)}><WeatherFace w={weather} label={where?.label || business.name} /></Card> },
    'w:sales': { label: 'Today', owner: true, view: wide => (wide && picture ? <SalesCard onHold={hold} sales={today && { total: today.sales, count: today.covers }} tile={usual} failed={todayFailed} asOf={asOf} t={cardTile('w:sales', business.name, el => openApp({ href: '/owner/' + business.slug + '/tile', label: 'Today so far' }, el))} /> :
      <Card wide={wide} onHold={hold} t={cardTile('w:sales', business.name, el => openApp({ href: '/owner/' + business.slug + '/tile', label: 'Today so far' }, el))}>
        <small>{wide && picture ? 'Business performance' : 'Sales today'}</small>
        {wide && usual?.days && <Bars days={usual.days} />}
        {today ? <strong>{dollars(today.sales)}</strong> : <strong>{todayFailed ? 'No signal' : '…'}</strong>}
        <em className="two mu" data-up={today && usual?.vs_typical_pct != null ? usual.vs_typical_pct >= 0 : undefined}>{today ? (versus(usual) ?? today.covers + (today.covers === 1 ? ' sale' : ' sales')) + (asOf ? '. ' + asOf : '') : todayFailed ? 'Could not read sales' : 'Reading the till'}</em>
      </Card>) },
    'w:waiting': { label: 'For you', view: wide => (wide && picture ? <WaitingCard seeAll={() => openPanel('shade')} more={Math.max(0, waiting - 2)} rows={toAnswer.slice(0, 2).map(p => ({ key: p.key, icon: decisionIcon(p.d, 40), title: p.d.title ?? 'Something needs you', sub: [money(p.d), p.all.length > 1 ? 'Asked ' + p.all.length + ' times' : null, under(p.d)].filter(Boolean).join('. '), run: () => setOpen(p) }))} empty={queueFailed ? { title: 'Could not check', sub: 'Something may be waiting. Tap to try again' } : waiting ? null : !queueRead ? { title: 'Checking', sub: 'Reading what is waiting' } : { title: 'All caught up', sub: [news.length ? news.length + ' just for news' : '', later.length ? later.length + ' put off for later' : ''].filter(Boolean).join(', ') || 'Nothing is waiting for you' }} /> :
      <Card wide={wide} onHold={hold} waiting={waiting > 0} label={queueFailed ? 'Could not check what is waiting' : waiting ? waiting + ' waiting for you' : 'Nothing is waiting for you'} t={cardTile('w:waiting', 'Decisions', () => openPanel('shade'))}>
        {wide && picture && !queueFailed && <Ring done={today?.handled_today ?? 0} left={waiting} />}
        <small>{picture ? 'Today' : 'For you'}</small>{picture && !queueFailed && waiting > 0 ? <ul>{fresh.slice(0, 3).map(d => <li key={d.id}><i aria-hidden="true" /><b>{d.title ?? 'Something needs you'}</b>{wide && money(d) && <em>{money(d)}</em>}</li>)}{waiting > 3 && <li className="more">{waiting - 3} more</li>}</ul> : queueFailed ? <em>Could not check. Tap to try again</em> : waiting ? <><strong>{badgeText(waiting)}</strong><em className="two">{fresh[0]?.title ?? 'Something needs you'}</em></> : <><Done size={34} /><em>{later.length ? later.length + ' put off for later' : 'Nothing is waiting'}</em></>}
      </Card>) },
    'w:shift': { label: 'On shift', view: wide => (
      <Card wide={wide} onHold={hold} t={cardTile('w:shift', 'Team', el => openApp({ href: isOwner ? '/dashboard/staff' : '/owner/' + business.slug }, el))}>
        <small>On shift</small>
        {names.length > 0 && <span className="ap-av">{names.slice(0, wide ? 6 : 3).map(face)}</span>}
        <em>{!today ? (todayFailed ? 'Could not read the roster' : 'Checking') : names.length ? names.slice(0, wide ? 4 : 2).join(', ') + (names.length > (wide ? 4 : 2) ? ' and ' + (names.length - (wide ? 4 : 2)) + ' more' : '') : 'Nobody has clocked in'}{today && isOwner && today.labour_known !== false ? '. Labour is ' + today.labour_pct + '% of sales' : ''}</em>
      </Card>) },
    'w:next': { label: 'Coming up', view: wide => (
      <Card wide={wide} onHold={hold} t={cardTile('w:next', 'Coming up', el => (next.length || later.length ? openPanel('shade') : openApp({ href: '/owner/' + business.slug }, el)))}>
        <small>Coming up</small>
        {next.slice(0, 2).map(n => <span className="ap-nx" key={n.key} data-kind={n.kind}><b>{n.title}</b><em>{n.when}</em></span>)}
        {!next.length && <em>{acts ? 'No deliveries or meetings due' : 'Checking'}</em>}
      </Card>) },
    'w:jobs': { label: 'Aria’s jobs', view: wide => (
      <Card wide={wide} onHold={hold} t={cardTile('w:jobs', 'Aria', el => openApp({ href: '/owner/' + business.slug + '/jobs', label: 'Aria’s jobs' }, el))}>
        <small>Aria’s jobs</small>{running[0] ? <><strong>{running.length}</strong><em className="two">{running[0].title}</em></> : <em>{done.length ? done.length + ' finished today' : 'Nothing running'}</em>}
      </Card>) },
  }
  const shownCards = CARDS.filter(c => saved.cards.includes(c) && !cards[c].off && (isOwner || !cards[c].owner))

  /* ── order ── */
  const usualOrder = (() => {
    const [a, b] = picture ? [FIRST, ['w:shift', 'w:next', 'w:jobs', 'w:weather', 'w:hello']] : isOwner ? [['w:sales', 'w:waiting'], ['w:shift', 'w:next', 'w:jobs']] : [['w:shift', 'w:waiting'], ['w:next', 'w:jobs']]
    const has = (l: string[]) => l.filter(c => (shownCards as string[]).includes(c)), keys = [...tiles.keys()], taken = has(a).reduce((t, c) => t + cardHeight(c, design, saved.wide.includes(c), fit.rows), 0), n = picture ? Math.max(1, Math.floor((fit.rows * 2 - taken) / 2)) * 4 : Math.max(0, fit.rows - 2) * 4
    // a card of a kind this design does not place itself goes on the second page
    const rest = has(CARDS.filter(c => ![...a, ...b].includes(c)))
    return [...has(a), ...keys.slice(0, n), ...has(b), ...rest, ...keys.slice(n)]
  })()
  const wideNow = isOwner || saved.order.length || picture ? saved.wide : saved.wide.filter(k => k !== 'w:shift')
  const order = saved.order.length ? inOrder(usualOrder, saved.order) : usualOrder
  const orderNow = useRef(order); orderNow.current = order
  const dom = useRef(order); if (!editing) dom.current = order; else for (const k of order) if (!dom.current.includes(k)) dom.current = [...dom.current, k]
  // counted in half rows, so a card can be one and a half icons tall
  const sheets = pack(order.map(key => { const wide = wideNow.includes(key) || ACROSS.includes(key); return key.startsWith('w:') ? { key, w: wide ? 4 : 2, h: cardHeight(key, design, wide, fit.rows) } : { key, w: 1, h: 2 } }), fit.rows * 2)

  /* As many rows as this phone has room for, evenly spaced. */
  const look = saved.look
  useEffect(() => {
    const el = pages.current
    if (!el || look !== 'grid') return
    const measure = () => { const a = el.querySelector('.ap-app'); if (a) setFit(f => { const n = fitRows(el.clientHeight - 16, a.clientHeight); return n.rows === f.rows && n.gap === f.gap ? f : (lastFit = n) }) }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [look])
  const { name: dockName, on: dockOn } = useDock()
  useDepth(root, saved.depth, saved.look + saved.design)
  const turnTimer = useRef(0)
  const onTurn = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget
    if (look !== 'grid') return
    const n = Math.round(el.scrollLeft / (el.clientWidth || 1)); setPage(n); setTurning(true); window.clearTimeout(turnTimer.current); turnTimer.current = window.setTimeout(() => setTurning(false), 1400)
  }
  const goTo = (i: number) => pages.current?.scrollTo({ left: i * (pages.current?.clientWidth ?? 0), behavior: 'smooth' })

  /* ── one thumb, every movement ── */
  const lift = (el: HTMLElement, from: PointerEvent): Drag => {
    const k = el.dataset.k!, r = el.getBoundingClientRect(), g = el.cloneNode(true) as HTMLElement, list = look !== 'grid'
    g.removeAttribute('data-k'); g.classList.add('ap-ghost'); Object.assign(g.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', gridColumn: '', gridRow: '' })
    root.current!.append(g); el.dataset.lifted = ''; buzz(10)
    let moved = 0, edge = 0, over = ''
    const swap = (onto: string) => { const o = moveKey(orderNow.current, k, onto); if (o !== orderNow.current) { moved = performance.now(); buzz(4); saveOs(s => ({ ...s, order: o })) } }
    // the icon under the thumb changes its place on the page while it is held: its touches must still not scroll anything
    const still = (e: Event) => { if (e.cancelable) e.preventDefault() }, target = from.target as HTMLElement
    target.addEventListener('touchmove', still, { passive: false })
    return {
      move: (dx, dy, e) => {
        g.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0) scale(1.06)'
        const sc = pages.current!, w = sc.clientWidth, atEdge = list ? (e.clientY < 110 ? -1 : e.clientY > innerHeight - 190 ? 1 : 0) : e.clientX < 26 ? -1 : e.clientX > w - 26 ? 1 : 0
        if (!atEdge) { window.clearTimeout(edge); edge = 0 } else if (!edge) { const turn = () => { if (list) sc.scrollBy({ top: atEdge * 180, behavior: 'smooth' }); else goTo(Math.round(sc.scrollLeft / w) + atEdge); edge = window.setTimeout(turn, 750) }; edge = window.setTimeout(turn, list ? 120 : 420) }
        const hit = document.elementsFromPoint(e.clientX, e.clientY), t = hit.find(x => x.closest('[data-k]'))?.closest<HTMLElement>('[data-k]')?.dataset.k
        if (t && t !== k && t === over && performance.now() - moved > 240) swap(t)
        else if (!t && !list) { const pg = hit.find(x => x.classList.contains('ap-page')) as HTMLElement | undefined, here = pg ? [...sc.querySelectorAll<HTMLElement>('[data-p="' + pg.dataset.page + '"]')].map(x => x.dataset.k!) : [], last = orderNow.current.filter(x => here.includes(x) && x !== k).pop(); if (last && performance.now() - moved > 400 && !here.includes(k)) swap(last) }
        over = t ?? ''
      },
      end: () => {
        window.clearTimeout(edge); target.removeEventListener('touchmove', still)
        const now = root.current?.querySelector<HTMLElement>('[data-k="' + CSS.escape(k) + '"]') ?? el, b = now.getBoundingClientRect(), a = g.getBoundingClientRect()
        const drop = () => { g.remove(); delete now.dataset.lifted; delete el.dataset.lifted }
        if (reduced()) { drop(); return }
        g.animate([{ transform: 'translate3d(' + (a.left - r.left) + 'px,' + (a.top - r.top) + 'px,0) scale(1.06)' }, { transform: 'translate3d(' + (b.left - r.left) + 'px,' + (b.top - r.top) + 'px,0)' }], { duration: 260, easing: 'cubic-bezier(.25,.9,.25,1)', fill: 'forwards' }).finished.then(drop, drop)
      },
    }
  }
  const slidePanel = (s: Slider, size: number, sign: 1 | -1, open?: Layer): Drag => {
    if (open) show(open); else quiet()
    const p0 = s.grab()
    return { move: (_x, dy) => { const p = p0 + (sign * dy) / size; s.set(p > 1 ? 1 + rubber(p - 1, 0.12) * (open === 'library' || layerNow.current === 'library' ? 0 : 0.3) : Math.max(0, p)) }, end: (_x, vy) => s.release((sign * vy) / size, p0) }
  }
  const rowPull = (el: HTMLElement): Drag => {
    const b = el.querySelector<HTMLElement>('.ap-lr')!, t = tiles.get(b.dataset.t!) ?? dock.find(x => x.key === b.dataset.t)
    let far = false
    return { move: dx => { const x = Math.max(0, rubber(Math.max(0, dx), 130)); b.style.transform = 'translate3d(' + x + 'px,0,0)'; if (x > 44 !== far) { far = x > 44; if (far) buzz() } },
      end: () => { spring({ from: new DOMMatrix(getComputedStyle(b).transform).m41, to: 0, eps: 0.5, on: x => { b.style.transform = x ? 'translate3d(' + x + 'px,0,0)' : '' } }); if (far && t) { menuTap.current = true; setMenu({ t, at: el.getBoundingClientRect() }) } } }
  }
  useDrag(root, (dx, dy, from) => {
    const t = from.target as HTMLElement, H = root.current!.clientHeight, W = root.current!.clientWidth, upright = Math.abs(dy) > Math.abs(dx) * 1.1, slot = t.closest<HTMLElement>('[data-k]')
    if (open || apps.mode !== 'home') return null
    if (held.current && menu) { const s = lifted.current; if (!s?.isConnected) return null; startEdit(); return lift(s, from) }
    if (menu || t.closest('.ap-az')) return null
    if (glance) return upright && dy < 0 ? slidePanel(lock.current!, H * 0.8, 1) : null
    if (editing && !layer) return slot && !t.closest('.ap-rm,.ap-rs') ? lift(slot, from) : null
    if (layer) {
      const l = t.closest<HTMLElement>('[data-panel]')
      if (!upright || !l) return null
      if (fromBelow(layer)) return dy > 0 && (t.closest('.ap-sh') || l.scrollTop <= 0) ? slidePanel(panel.current!, H, -1) : null
      return dy < 0 && (t.closest('.ap-grab') || l.scrollTop >= l.scrollHeight - l.clientHeight - 2) ? slidePanel(panel.current!, H * 0.9, 1) : null
    }
    const sc = t.closest<HTMLElement>('.ap-list,.ap-tiles')
    if (!upright) return look === 'list' && dx > 0 && slot && !editing ? rowPull(slot) : null
    // from the very top of the screen a panel always comes down, however far a list is scrolled
    if (sc && !(dy > 0 && from.clientY < 72) && (dy > 0 ? sc.scrollTop > 0 : sc.scrollTop < sc.scrollHeight - sc.clientHeight - 2)) return null
    return dy > 0 ? slidePanel(panel.current!, H * 0.9, 1, from.clientX > W * 0.6 ? 'control' : 'shade') : slidePanel(panel.current!, H, -1, 'library')
  }, held)
  // hold the wallpaper to arrange things
  const blank = useRef(0)

  /* ── search: apps, actions, what is waiting, and things in the shop ── */
  const needle = q.trim().toLowerCase()
  useEffect(() => {
    if (!isOwner || needle.length < 2) { setFound(null); return }
    let live = true
    const t = window.setTimeout(() => { ask<Found>('/api/owner/phone-search?business_id=' + business.id + '&q=' + encodeURIComponent(needle)).then(f => { if (live) setFound(f) }, () => { if (live) setFound(null) }) }, 220)
    return () => { live = false; window.clearTimeout(t) }
  }, [needle, isOwner, business.id, ask])
  const hit = (s: string | null | undefined) => !!s && s.toLowerCase().includes(needle)
  const libShown = layer === 'library' || warm
  const foundApps = libShown ? library.filter(l => hit(l.label) || hit(known.get(l.href)?.label)) : []
  const foundReal = libShown ? [...phoneTiles, ...realTiles].filter(t => hit(t.label)) : []
  const actions = needle && isOwner ? HOME_APPS.flatMap(a => (a.quick ?? []).map(x => ({ ...x, a }))).filter(x => hit(x.label)) : []
  const foundSettings = needle.length > 2 ? findSetting(needle, isOwner).slice(0, 3) : []
  const foundWaiting = needle ? [...toAnswer, ...news, ...later].filter(p => hit(p.d.title) || hit(p.d.subtitle)).slice(0, 4) : []
  const nowPart = partOfDay(now?.getHours() ?? 9)
  const likely = suggest(saved.habits, nowPart).map(k => tiles.get(k) ?? dock.find(t => t.key === k)).filter((t): t is Tile => !!t)
  const likelyWhen = 'You usually open these ' + PART[nowPart]
  const every = look === 'list' ? [...new Map([...dock, ...homeTiles, ...library.map((l): Tile => { const k = known.get(l.href); return { key: k?.id ?? l.href, label: k?.label ?? l.label, tone: areaOf(l.href), icon: k?.id, app: k ?? { id: l.href, label: l.label, href: l.href }, run: el => openApp({ href: l.href, label: l.label }, el) } }), ...phoneTiles, ...realTiles].map(t => [t.key, t])).values()].sort((a, b) => a.label.localeCompare(b.label)) : []

  const soon = [...likely, ...['messages', 'today', 'team', 'money'].map(k => tiles.get(k))].map(t => t?.app?.href).filter((h): h is string => !!h?.startsWith('/')).slice(0, 4).join('|')
  useEffect(() => { const t = window.setTimeout(() => deck.current?.warm(soon.split('|').filter(Boolean)), 5000); return () => window.clearTimeout(t) }, [soon])

  /* ── rows ── */
  const forDomain = (d: OwnerDecision) => HOME_APPS.find(a => a.domain === d.domain)
  const rowIn = (icon: JSX.Element, title: string, sub: string | null | undefined, end: string | null) => <>{icon}<span><span><b>{title}</b>{sub && <small>{sub}</small>}</span>{end && <em>{end}</em>}<Chev /></span></>
  const row = (k: string, icon: JSX.Element, title: string, sub: string | null | undefined, end: string | null, run: (el: HTMLElement) => void) => <button type="button" key={k} className="ap-r" onClick={e => run(e.currentTarget)}>{rowIn(icon, title, sub, end)}</button>
  const decisionIcon = (d: OwnerDecision, size: number) => <PhoneIcon id={forDomain(d)?.id} tone={forDomain(d) ? toneOf(forDomain(d)!.href) : 'Home'} size={size} />
  const answer = async (d: OwnerDecision, what: 'approve' | 'decline') => {
    setActing(d.id)
    const r = await decide(d, what)
    setActing(null)
    if (r === 'ask') setOpen({ key: d.id, d, all: [d] }); else if (r !== 'done') setNotes(n => ({ ...n, [d.id]: r })); else buzz(14)
  }
  const putOff = (p: Pile, until: number | null) => { buzz(); saveOs(s => { const l = { ...s.later }; for (const d of p.all) if (until) l[d.id] = until; else delete l[d.id]; for (const k of Object.keys(l)) if (l[k] < Date.now()) delete l[k]; return { ...s, later: l } }) }
  /* ── clearing news: out of sight on this phone, never answered and never deleted ── */
  const hide = (ids: string[]) => saveOs(s => { const still = new Set(decisions.map(d => d.id)); return { ...s, hidden: [...new Set([...s.hidden.filter(x => still.has(x)), ...ids])] } })
  const bringBack = () => { buzz(); saveOs(s => ({ ...s, hidden: [] })) }
  /** Answered once is answered: its older copies go out of sight with it, and can be brought back. Never money, a PIN or a sign-in: each of those is its own answer. */
  /* ── Aria on the home screen: the same switch as "Aria on my screen" in Settings ── */
  const [herOn, setHerOn] = useState(false)
  useEffect(() => { const get = () => { try { setHerOn(companionOn(localStorage.getItem(COMPANION_KEY))) } catch { setHerOn(true) } }; get(); window.addEventListener(COMPANION_EVENT, get); return () => window.removeEventListener(COMPANION_EVENT, get) }, [])
  const lines = herLines({ waiting: toAnswer.map(p => ({ key: p.key, title: p.d.title ?? 'Something needs you', asked: p.all.length })), ahead: isOwner ? ahead(usual) : null, next: next[0] ? { text: next[0].title, when: next[0].when } : null })
  const answeredOnce = (p: Pile) => { if (quickApprove(p.d) && p.all.length > 1) hide(p.all.slice(1).map(d => d.id)) }
  const newsBox = useRef<HTMLDivElement>(null), [allNews, setAllNews] = useState(false), [sifting, setSifting] = useState(false), [sift, setSift] = useState<string | null>(null)
  const areaName = (d: OwnerDecision) => forDomain(d)?.label ?? 'Other', areas = [...new Set(toAnswer.map(p => areaName(p.d)))], listed = sift && areas.includes(sift) ? toAnswer.filter(p => areaName(p.d) === sift) : toAnswer
  const decisionRow = (p: Pile) => { const d = p.d, one = p.all.length === 1, tap = one && oneTap(d), putLater = { label: 'Later', run: () => putOff(p, laterUntil(new Date())) }; return (
    <SwipeRow key={p.key} busy={acting === d.id} note={notes[d.id]} stack={!one} onOpen={() => setOpen(p)} actions={[putLater, ...(one && quickApprove(d) ? [{ label: 'Decline', kind: 'no' as const, run: () => void answer(d, 'decline') }, { label: 'Approve', kind: 'go' as const, run: () => void answer(d, 'approve') }] : [{ label: 'Open', kind: 'go' as const, run: () => setOpen(p) }])]}
      foot={<div className="ap-do">{tap ? <><button type="button" className="main" disabled={acting === d.id} aria-label={'Yes, ' + d.title} onClick={() => void answer(d, 'approve')}>Yes</button><button type="button" disabled={acting === d.id} aria-label={'No, ' + d.title} onClick={() => void answer(d, 'decline')}>No</button></> : <button type="button" className="main" aria-label={'Open ' + d.title} onClick={() => setOpen(p)}>Open</button>}<button type="button" aria-label={'Later, ' + d.title} onClick={putLater.run}>Later</button></div>}>
      {rowIn(decisionIcon(d, 38), d.title ?? 'Something needs you', asked(p), money(d))}
    </SwipeRow>
  ) }
  const grab = <div className="ap-grab"><button type="button" aria-label="Close" onClick={shut}><i /></button></div>
  const ctl = (label: string, icon: JSX.Element, run: (el: HTMLElement) => void, on?: boolean) => <button type="button" className="ap-ct" aria-pressed={on} onClick={e => run(e.currentTarget)}><i>{icon}</i><span>{label}</span></button>
  const pill = (label: string, sub: string, icon: JSX.Element, run: () => void, on?: boolean) => <button type="button" className="ap-pill" data-on={on || undefined} onClick={run}>{icon}<span><b>{label}</b><small>{sub}</small></span></button>
  const I = { size: 24, strokeWidth: 2, 'aria-hidden': true } as const

  /* ── the same controls in the control panel and in Settings ── */
  const resetAll = () => { saveArr(EMPTY); saveOs(s => ({ ...FRESH, design: s.design, ...START[s.design], kept: s.kept, look: s.look, theme: s.theme, later: s.later, hidden: s.hidden, depth: s.depth, habits: s.habits })) }
  const lookSet = <>
          <h2>Design</h2>
          <div className="ap-wears" role="group" aria-label="Design">{WEAR.map(([d, n]) => <button type="button" key={d} aria-pressed={design === d} onClick={() => { buzz(); pages.current?.scrollTo({ left: 0, top: 0 }); setPage(0); saveOs(s => wearing(s, d)) }}><i data-paper={d === 'canopy' ? PAPERS[paper] : d}></i>{n}</button>)}</div>
          <h2>Home screen</h2>
          <div className="ap-looks" role="group" aria-label="Home screen">{LOOKS.map(([l, n]) => <button type="button" key={l} aria-pressed={look === l} onClick={() => { buzz(); setPage(0); saveOs(s => ({ ...s, look: l })) }}><LookPicture look={l} />{n}</button>)}</div>
  </>
  const themeSet = <div className="ap-seg" role="group" aria-label="Light or dark">{THEMES.map(([t, n]) => <button type="button" key={t} aria-pressed={saved.theme === t} onClick={() => saveOs(s => ({ ...s, theme: t }))}>{n}</button>)}</div>
  const wallSet = <>{design === 'canopy' && <><h2>Wallpaper</h2>
          <div className="ap-wps">{(Object.keys(PAPERS) as Paper[]).map(w => <button type="button" key={w} aria-pressed={paper === w} onClick={() => savePaper(w)}><i data-paper={PAPERS[w]} />{w}</button>)}</div></>}</>
  /* ── Settings and Do it for me ── */
  const system = can.includes('system')
  const reread = useCallback(() => { if (system) void native<System>('about').then(v => { if (v) setSys7(v) }) }, [system])
  useEffect(() => { if (layer === 'settings') reread() }, [layer, reread])
  // back from one of Android's own pages, what was changed there shows
  useEffect(() => { if (layer !== 'settings') return; const f = () => { if (document.visibilityState === 'visible') reread() }; document.addEventListener('visibilitychange', f); return () => document.removeEventListener('visibilitychange', f) }, [layer, reread])
  const readErrands = useCallback(() => { if (isOwner) ask<Errands>('/api/owner/errands?business_id=' + business.id, { fresh: true }).then(setErrands, () => undefined) }, [isOwner, ask, business.id])
  const erring = !!errands?.errands.some(e => e.status === 'running' || e.status === 'stopping')
  useEffect(() => { if (layer === 'do' || layer === 'settings') readErrands() }, [layer, readErrands])
  useEffect(() => { if (layer !== 'do' || !erring) return; const t = window.setInterval(readErrands, 3000); return () => window.clearInterval(t) }, [layer, erring, readErrands])
  const allowErrands = async (on: boolean) => { const r = await saveFetch('/api/aria/capabilities', { inline: true, method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ capabilities: { errands: on } }) }).catch(() => null); if (r?.ok) setErrands(o => (o ? { ...o, allowed: on } : o)); return !!r?.ok }
  const setLevelTo = (k: string, v: number) => { if (k === 'bright' || k === 'volume') setLevel(l => ({ ...l, [k]: v })); void native('level', { which: k, value: v }) }
  const hands: Hands = {
    installed, system,
    openAria: n => { const t = match([...dock, ...homeTiles, ...phoneTiles].filter(x => x.app), n) ?? null, l = t ? null : match(library, n); if (!t && !l) return false; then.current = () => { if (t) t.run(); else if (l) openApp({ href: l.href, label: l.label }) }; shut(); return true },
    setting: pg => { const to = pageOf(pg); if (to?.android && isNative() && system) { void native('page', to.android); return } setSetPage(to?.page ?? null); openPanel('settings') },
    dark: on => saveOs(s => ({ ...s, theme: on ? 'dark' : 'light' })), depth: on => { if (on) askForTilt(); saveOs(s => ({ ...s, depth: on })) },
    camera: () => openApp({ href: CAMERA }), level: setLevelTo, site: can.includes('site'),
    perform: s => { then.current = () => setTalking({ first: s }); shut() }, talk: () => { then.current = () => setTalking({ first: null }); shut() },
  }

  const flat = look === 'grid' ? order : order.filter(k => k !== 'w:hello')
  const shared = { dom: look === 'grid' ? dom.current : dom.current.filter(k => k !== 'w:hello'), order: flat, tiles, cards, saved: { ...saved, wide: [...wideNow, ...ACROSS] }, editing, onHold: hold, onTouch: touch, remove, resize, canRemove, scroller: pages, onScroll: onTurn }
  const inLibrary = menu ? menu.t.key.startsWith('/') && !homeTiles.some(x => x.app?.href === menu.t.key) : false
  const offCards = CARDS.filter(c => !saved.cards.includes(c) && !cards[c].off && (isOwner || !cards[c].owner)), offApps = [...[...(isOwner ? spaces : []), ...HOME_APPS, ...(picture ? aria : [])].filter(a => allowed(a)).map(tile), ...phoneTiles, ...realTiles].filter(t => arr.hidden.includes(t.key))

  return (
    <div ref={root} className={'ap ' + font.variable} data-design={design} data-theme={saved.theme} data-look={look} data-apps={apps.mode} data-layer={layer ?? undefined} data-locked={glance || undefined} data-editing={editing || undefined} data-live={talking7 ? '' : undefined} data-depth={saved.depth || undefined} style={{ ['--gap' as string]: fit.gap + 'px' }}>
      <IconDefs />
      <div className="ap-wp" data-paper={lockPaper} aria-hidden="true">{homePaper && <div className="ap-wp soft" data-paper={homePaper} />}</div>

      <main ref={home} className="ap-home" aria-label={business.name + ' home screen'}
        onPointerDown={e => { window.clearTimeout(blank.current); if (!editing && !(e.target as HTMLElement).closest('button,input,.ap-az,.ap-dock')) { const x = e.clientX, y = e.clientY; blank.current = window.setTimeout(() => { buzz(12); startEdit() }, 520); const off = (m: PointerEvent) => { if (m.type !== 'pointermove' || Math.hypot(m.clientX - x, m.clientY - y) > 6) { window.clearTimeout(blank.current); ['pointermove', 'pointerup', 'pointercancel'].forEach(n => window.removeEventListener(n, off as EventListener)) } }; ['pointermove', 'pointerup', 'pointercancel'].forEach(n => window.addEventListener(n, off as EventListener)) } }}>
        {look === 'grid' && <GridHome {...shared} rows={fit.rows} sheets={sheets} />}
        {look === 'tiles' && <TilesHome {...shared} />}
        {look === 'list' && <ListHome {...shared} every={every} likely={likely} likelyWhen={likelyWhen} head={<div className="ap-headw">{picture && <WeatherPill w={weather} place={!!where} open={seeWeather} />}
          <button type="button" className="ap-head" onClick={e => openApp(isOwner ? { href: '/owner/' + business.slug + '/tile', label: 'Today so far' } : { href: '/owner/' + business.slug }, e.currentTarget)}>
            <time>{now ? clock(now) : ' '}</time><span>{now?.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
            {isOwner && <b>{today ? dollars(today.sales) + ' so far today' : todayFailed ? 'Could not read sales' : 'Reading the till'}</b>}{isOwner && versus(usual) && <span>{versus(usual)}</span>}
          </button></div>} />}
        {editing
          ? <div className="ap-mid edit"><button type="button" className="ap-gl" onClick={() => { if (before.current) { const b = before.current; saveOs(() => b.saved); saveArr(b.arr) } }}><Undo2 size={17} strokeWidth={2.4} aria-hidden="true" />Undo</button><button type="button" className="ap-gl" onClick={() => openPanel('add')}><Plus size={17} strokeWidth={2.6} aria-hidden="true" />Add</button><button type="button" className="ap-gl main" onClick={() => setEditing(false)}>Done</button></div>
          : <div className="ap-mid" data-turning={turning || undefined}>
            <button type="button" className="ap-find ap-gl" aria-label="Search and all apps" onClick={() => openPanel('library')}><Search size={14} strokeWidth={2.6} aria-hidden="true" />Search</button>
            {look === 'grid' && <div className="ap-dots">{sheets.map((_, i) => <button type="button" key={i} aria-label={'Page ' + (i + 1)} aria-current={i === page} onClick={() => goTo(i)}><i /></button>)}</div>}
          </div>}
        <nav className="ap-dock ap-gl" aria-label="Dock" {...dockOn}>{dock.map(t => design === 'aqua' && t.key === 'aria' ? <button type="button" key="aria" className="ap-app orb" aria-label={running[0] ? 'Aria, working on ' + running[0].title : 'Aria'} onClick={e => openApp(t.app!, e.currentTarget)}><span className="ap-ic"><Orb /></span><span>Aria</span></button> : <AppTile key={t.key} t={t.key === 'aria' && running[0] ? { ...t, label: 'Aria, working on ' + running[0].title } : t} onTouch={touch} ring={t.key === 'aria' ? part : undefined} />)}{design === 'aqua' && <button type="button" className="ap-app" aria-label="All apps" onClick={() => openPanel('library')}><span className="ap-ic ap-all"><Grip size={28} strokeWidth={3.4} aria-hidden="true" /></span><span>All apps</span></button>}<span ref={dockName} className="ap-nm" aria-hidden="true" /></nav>
      </main>

      {layer && layer !== 'library' && <div className="ap-dim" onClick={shut} />}
      {layer === 'shade' && (
        <section className="ap-layer down" data-panel="shade" role="dialog" tabIndex={-1} aria-label="What needs you">
          <div className="ap-sh"><h1>{queueFailed ? 'Could not check' : waiting ? 'Waiting for you' : queueRead ? 'All caught up' : 'Checking'}{!queueFailed && waiting + news.length > 0 && <small>{[waiting ? waiting + (waiting === 1 ? ' needs an answer' : ' need an answer') : '', news.length ? news.length + (news.length === 1 ? ' is' : ' are') + ' just news' : ''].filter(Boolean).join(', ')}</small>}</h1><button type="button" className="ap-x" aria-label="Filter" aria-expanded={sifting} onClick={() => setSifting(v => !v)}><SlidersHorizontal size={20} strokeWidth={2.2} aria-hidden="true" /></button><button type="button" className="ap-x" aria-label="Close" onClick={shut}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button></div>
          {sifting && <div className="ap-sift">{areas.length > 1 && <div role="group" aria-label="Show">{[null, ...areas].map(a => <button type="button" key={a ?? 'all'} aria-pressed={(listed === toAnswer ? null : sift) === a} onClick={() => { buzz(4); setSift(a) }}>{a ?? 'Everything'}</button>)}</div>}
            <div className="ap-ls">{isOwner && row('reach', <PhoneIcon id="settings" tone="Settings" size={30} />, 'Choose what reaches you', 'Your rules and alerts', null, el => openApp({ href: '/owner/' + business.slug + '/autopilot', label: 'Rules and alerts' }, el))}{row('ctl', <i className="ap-st"><Settings2 size={19} strokeWidth={2.2} aria-hidden="true" /></i>, 'Control panel', null, null, () => { layerNow.current = 'control'; setLayer('control') })}</div></div>}
          {queueFailed && <><p className="ap-mu">The list did not load, so something may be waiting.</p><button type="button" className="ap-btn" onClick={() => void load()}>Try again</button></>}
          {listed.length > 0 && <div className="ap-cards">{listed.slice(0, 8).map(decisionRow)}</div>}
          {(waiting > 8 || decisions.length > 8) && <div className="ap-ls see"><button type="button" className="ap-r" onClick={e => openApp({ href: '/owner/' + business.slug + '/decisions', label: 'Decisions' }, e.currentTarget)}><span><span><b>{waiting > 8 ? 'See all ' + waiting : 'See every item'}</b>{decisions.length > waiting && <small>{decisions.length} with repeats, news and what you put off</small>}</span><Chev /></span></button></div>}
          {(news.length > 0 || away.length > 0) && <div className="ap-news"><h2>{news.length ? 'Just so you know' : 'Nothing else to read'}</h2>
            {news.length > 0 && <div ref={newsBox}>{news.slice(0, allNews ? 60 : 5).map(p => <button type="button" key={p.key} className="ap-nw" onClick={() => setOpen(p)}><i style={{ background: 'var(--g-' + toneOf(forDomain(p.d)?.href ?? '/') + ',var(--b-' + toneOf(forDomain(p.d)?.href ?? '/') + ',' + toneColor(toneOf(forDomain(p.d)?.href ?? '/')) + '))' }} aria-hidden="true" /><span>{p.d.title ?? p.d.subtitle}</span>{p.all.length > 1 && <em>{p.all.length} times</em>}</button>)}</div>}
            {news.length > 5 && !allNews && <button type="button" className="ap-more" onClick={() => setAllNews(true)}>Show {news.length - 5} more</button>}
            {news.length > 0 && <HoldToClear count={news.length} rows={() => [...(newsBox.current?.children ?? [])] as HTMLElement[]} clear={() => { hide(news.flatMap(p => p.all.map(d => d.id))); setAllNews(false) }} />}
            {away.length > 0 && <button type="button" className="ap-more" onClick={bringBack}>Bring {news.length ? 'the others' : 'them'} back</button>}
          </div>}
          {next.length > 0 && <><h2>Coming up</h2><div className="ap-ls">{next.slice(0, 6).map(n => (n.kind === 'late' && n.href
            ? <a key={n.key} className="ap-r" href={n.href}><PhoneIcon id="sys-sms" tone="Phone" size={36} /><span><span><b>{n.title}</b><small>{n.when}</small></span><em className="go">Text</em></span></a>
            : row(n.key, <PhoneIcon id={n.kind === 'delivery' ? 'stock' : 'team'} tone={n.kind === 'delivery' ? 'Stock' : 'Team'} size={36} />, n.title, n.when + (n.kind === 'late' ? '. No mobile number on file' : ''), null, el => openApp({ href: isOwner ? (n.kind === 'delivery' ? '/dashboard/suppliers' : '/dashboard/staff') : '/owner/' + business.slug }, el))))}</div></>}
          {(running.length > 0 || done.length > 0) && <><h2>Aria’s jobs</h2><div className="ap-ls">
            {[...running, ...done.slice(0, 4)].map(j => row(j.id, j.status === 'done' ? <i className="ap-st ok"><Done /></i> : j.status === 'failed' ? <i className="ap-st bad"><X size={18} strokeWidth={2.6} aria-hidden="true" /></i> : <i className="ap-st"><span className="ap-spin" /></i>, j.title, j.status === 'done' ? 'Done' : j.status === 'failed' ? 'Did not finish. Open to see why' : j.status === 'needs_input' ? 'Waiting for your answer' : j.steps[j.progress_step]?.label ?? 'Working', null, el => openApp({ href: '/owner/' + business.slug + '/jobs', label: 'Aria’s jobs' }, el)))}
          </div></>}
          {later.length > 0 && <><h2>Put off for later</h2><div className="ap-ls">{later.map(p => row(p.key, decisionIcon(p.d, 36), p.d.title ?? 'Something needs you', 'Comes back at ' + new Date(saved.later[p.d.id]).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }), null, () => putOff(p, null)))}</div><p className="ap-mu">Tap one to bring it back now.</p></>}
          {!isNative() && <div className="ap-sheet"><PushOptIn businessId={business.id} /></div>}
          {grab}
        </section>
      )}

      {layer === 'control' && (
        <section className="ap-layer down" data-panel="control" role="dialog" tabIndex={-1} aria-label="Control panel">
          <div className="ap-sh clock"><h1><time>{now ? clock(now) : ' '}</time><small>{now?.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}</small></h1>
            <button type="button" className="ap-x" aria-label="Arrange home screen" onClick={() => { then.current = startEdit; shut() }}><Pencil size={20} strokeWidth={2} aria-hidden="true" /></button>
            {<button type="button" className="ap-x" aria-label="Settings" onClick={() => { setSetPage(null); openPanel('settings') }}><Settings size={21} strokeWidth={2} aria-hidden="true" /></button>}
            <button type="button" className="ap-x" aria-label="Close" onClick={shut}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button></div>
          <div className="ap-pills">
            {can.includes('panel') && <>{pill('Wi-Fi', net.wifi ? 'Connected' : 'Off or not in range', <Wifi {...I} />, () => void native('panel', 'internet'), net.wifi)}{pill('Bluetooth', net.bluetooth ? 'On' : 'Off', <Bluetooth {...I} />, () => void native('panel', 'bluetooth'), net.bluetooth)}{pill('Mobile data', net.mobile ? 'In use' : net.wifi ? 'Ready' : 'Off', <Signal {...I} />, () => void native('panel', 'internet'), net.mobile)}</>}
            {pill('Open apps', apps.count ? apps.count + ' open' : 'None yet', <AppWindow {...I} />, () => { if (!apps.count) return; then.current = () => deck.current?.show(); shut() }, !can.length && apps.count > 0)}
            {!can.length && pill('Search', 'Apps and shop', <Search {...I} />, () => openPanel('library'))}
          </div>
          <div className="ap-cts">
            {ctl(dark ? 'Light' : 'Dark', dark ? <Sun {...I} /> : <Moon {...I} />, () => saveOs(s => ({ ...s, theme: dark ? 'light' : 'dark' })), dark)}
            {ctl('Aria', <Smile {...I} />, () => setCompanion(!herOn), herOn)}
            {ctl('3D depth', <Layers {...I} />, () => { if (!saved.depth) askForTilt(); saveOs(s => ({ ...s, depth: !s.depth })) }, saved.depth)}
            {ctl('For you', <Bell {...I} />, () => { layerNow.current = 'shade'; setLayer('shade') })}
            {ctl('Lock', <Lock {...I} />, () => { then.current = () => lockNow(true); shut() })}
            {can.includes('torch') ? ctl('Torch', <Flashlight {...I} />, () => void native<boolean>('torch').then(v => { if (v !== null) setTorch(v) }), torch) : ctl('Photos', <Images {...I} />, () => openApp({ href: PHOTOS }))}
          </div>
          {can.includes('level') && <div className="ap-sliders">{([['bright', 'Brightness', <Sun key="b" {...I} />], ['volume', 'Volume', <Volume2 key="v" {...I} />]] as const).map(([k, n, i]) => <label key={k}><input type="range" min={0} max={100} value={level[k]} aria-label={n} style={{ ['--v' as string]: level[k] + '%' }} onChange={e => { const v = Number(e.target.value); setLevel(l => ({ ...l, [k]: v })); void native('level', { which: k, value: v }) }} />{i}</label>)}</div>}
          <div className="ap-talls">
            {ctl('Camera', <Camera {...I} />, () => openApp({ href: CAMERA }))}
            {isOwner && ctl('Scan a receipt', <ScanLine {...I} />, el => openApp({ href: '/dashboard/receipt-scan', label: 'Scan a receipt' }, el))}
            {can.length ? ctl('Photos', <Images {...I} />, () => openApp({ href: PHOTOS })) : ctl('Texts', <MessageSquare {...I} />, el => { (phoneTiles.find(x => x.key === 'sys-sms') ?? phoneTiles.find(x => x.key === 'sys-mail'))?.run(el) })}
            {ctl('Arrange', <LayoutGrid {...I} />, () => { then.current = startEdit; shut() })}
          </div>
          {lookSet}
          <h2>Light or dark</h2>
          {themeSet}
          {wallSet}
          <div className="ap-ls gap">
            {can.includes('panel') && row('phone', <PhoneIcon id="settings" tone="Phone" size={30} />, 'Phone settings', null, null, () => void native('panel', 'settings'))}
            {isNative() && isHome === false && row('home', <PhoneIcon id="aria" tone="Home" size={30} />, 'Make this my home screen', 'You can switch back in Android settings', null, () => void native('setHome'))}
            {row('reset', <PhoneIcon id="settings" tone="Settings" size={30} />, 'Put everything back as it was', 'Icons, cards, sizes and their order', null, resetAll)}
          </div>
          {grab}
        </section>
      )}

      {libShown && (
        <section className="ap-layer" data-panel="library" data-off={layer !== 'library' || undefined} role="dialog" tabIndex={-1} aria-label="All apps" aria-hidden={layer !== 'library'}>
          <div className="ap-sh"><h1>Search</h1><button type="button" className="ap-x" aria-label="Close" onClick={shut}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button></div>
          <label className="ap-in"><Search size={17} strokeWidth={2.4} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder={isOwner ? 'Apps, products, customers, staff' : 'Apps'} aria-label="Search" autoComplete="off" enterKeyHint="search" /></label>
          {!needle && likely.length > 0 && <><h2>{likelyWhen}</h2><div className="ap-grid">{likely.map(t => <AppTile key={t.key} t={t} onTouch={touch} />)}</div></>}
          {needle && <div className="ap-ls">{foundSettings.map(f => row('set:' + f.page + (f.android ?? ''), <PhoneIcon id="settings" tone="Settings" size={30} />, f.label, f.under ?? null, 'Settings', () => { if (f.android && isNative() && can.includes('system')) void native('page', f.android); else { setSetPage(f.page); openPanel('settings') } }))}{row('ask', <PhoneIcon id="aria" tone="Home" size={30} />, 'Ask Aria “' + q.trim() + '”', null, null, el => openApp({ href: '/dashboard/ask-aria?draft=' + encodeURIComponent(q.trim()), label: 'Ask Aria' }, el))}{actions.map(x => row(x.href, <PhoneIcon id={x.a.id} tone={toneOf(x.a.href)} size={30} />, x.label, null, x.a.label, el => openApp({ href: x.href, label: x.label }, el)))}</div>}
          {foundWaiting.length > 0 && <><h2>Waiting for you</h2><div className="ap-ls">{foundWaiting.map(p => row(p.key, decisionIcon(p.d, 30), p.d.title ?? '', asked(p), money(p.d), () => setOpen(p)))}</div></>}
          {found && found.products.length > 0 && <><h2>Products</h2><div className="ap-ls">{found.products.map(p => row(p.id, <PhoneIcon id="stock" tone="Stock" size={30} />, p.name, p.stock === null ? 'Stock is not counted' : p.stock + ' in stock', p.price != null ? '$' + (Number(p.price) || 0).toFixed(2) : null, el => openApp({ href: '/dashboard/inventory' }, el)))}</div></>}
          {found && found.customers.length > 0 && <><h2>Customers</h2><div className="ap-ls">{found.customers.map(c => row(c.id, <PhoneIcon id="customers" tone="Customers" size={30} />, c.name, c.last_visit_at ? 'Last here ' + new Date(c.last_visit_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : null, null, el => openApp({ href: '/dashboard/customers/' + c.id, label: c.name }, el)))}</div></>}
          {found && found.staff.length > 0 && <><h2>Staff</h2><div className="ap-ls">{found.staff.map(s => row(s.id, <PhoneIcon id="team" tone="Team" size={30} />, s.name, s.position, null, el => openApp({ href: '/dashboard/staff/' + s.id, label: s.name }, el)))}</div></>}
          {foundReal.length > 0 && <><h2>On this phone</h2><div className="ap-grid">{foundReal.map(t => <AppTile key={t.key} t={t} />)}</div></>}
          {AREAS.map(a => { const l = foundApps.filter(x => areaOf(x.href) === a); return l.length > 0 && <div key={a}><h2>{a === 'Home' ? 'Aria' : a}</h2><div className="ap-ls">{l.map(x => { const k = known.get(x.href); return <LibraryRow key={x.href} t={{ key: x.href, label: k?.label ?? x.label, tone: a, icon: k?.id, app: k ?? { id: x.href, label: x.label, href: x.href }, run: el => openApp({ href: x.href, label: x.label }, el) }} onHold={hold} onTouch={touch} /> })}</div></div> })}
          {needle && !foundApps.length && !foundReal.length && !actions.length && !foundWaiting.length && !(found && found.products.length + found.customers.length + found.staff.length) && <p className="ap-mu">Nothing by that name. Aria may still know.</p>}
        </section>
      )}

      {layer === 'add' && (
        <section className="ap-layer sheet" data-panel="add" role="dialog" tabIndex={-1} aria-label="Add to home screen">
          <header className="ap-sh"><h1>Add to home screen</h1><button type="button" className="ap-x" aria-label="Close" onClick={shut}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button></header>
          {offCards.length > 0 && <><h2>Cards</h2><div className="ap-adds">{offCards.map(c => <div key={c}><div {...({ inert: '' } as object)} aria-hidden="true">{cards[c].view(false)}</div><button type="button" className="ap-btn" onClick={() => { buzz(); saveOs(s => ({ ...s, cards: [...s.cards, c], order: s.order.length ? [c, ...s.order.filter(x => x !== c)] : s.order })) }}>Add {cards[c].label}</button></div>)}</div></>}
          {offApps.length > 0 && <><h2>Apps you removed</h2><div className="ap-grid">{offApps.map(t => <AppTile key={t.key} t={{ ...t, badge: undefined, run: () => { buzz(); saveArr({ ...arr, hidden: arr.hidden.filter(x => x !== t.key) }) } }} />)}</div></>}
          {!offCards.length && !offApps.length && <p className="ap-mu">Every card and app is on your home screen already.</p>}
          {isOwner && <div className="ap-ls gap">{row('all', <PhoneIcon id="today" tone="Home" size={30} />, 'Add any Aria page', 'Find it, hold it, then Add to home screen', null, () => { setEditing(false); layerNow.current = 'library'; setQ(''); setLayer('library') })}</div>}
        </section>
      )}

      {talking7 && isOwner && <Live key={talking7.first ? 'job' : 'talk'} businessId={business.id} hands={hands} voice={can.includes('voice')} pages={library} first={talking7.first} slug={business.slug}
        frame={() => root.current?.querySelector<HTMLIFrameElement>('.ap-wins:not([data-mode=home]) .ap-win[data-on] iframe') ?? null}
        openPage={href => { const at = root.current?.querySelector<HTMLIFrameElement>('.ap-wins:not([data-mode=home]) .ap-win[data-on] iframe')?.contentWindow as (Window & { next?: { router?: { push: (h: string) => void } } }) | null | undefined; if (at?.next?.router && /^\/dashboard/.test(at.location.pathname) && /^\/dashboard/.test(href)) at.next.router.push(href); else openApp({ href }) }}
        icon={n => { const t = match([...dock, ...homeTiles, ...own], n), e = t && apps.mode === 'home' ? root.current?.querySelector<HTMLElement>('[data-k="' + CSS.escape(t.key) + '"] .ap-ic') : null, r = e?.getBoundingClientRect(); return e && r && r.left >= 0 && r.right <= window.innerWidth && r.width > 0 ? e : null }}
        type={() => { setTalking(null); openPanel('do') }} close={() => setTalking(null)} />}

      {layer === 'settings' && (
        <section className="ap-layer sheet" data-panel="settings" role="dialog" tabIndex={-1} aria-label="Settings">
          <PhoneSettings page={setPage7} go={setSetPage} close={shut} isOwner={isOwner} name={name} shop={business.name} build={build} sys={sys7} app={isNative()} system={system} call={native} reread={reread} installed={installed}
            openIn={(a, el) => openApp(a, el)} look={<>{lookSet}{wallSet}</>} theme={themeSet} depth={[saved.depth, () => hands.depth(!saved.depth)]} her={[herOn, () => setCompanion(!herOn)]} level={level} setLevel={setLevelTo} isHome={isHome} reset={resetAll} errands={errands} allow={allowErrands}
            live={() => ask<{ build: string | null }>('/api/owner/phone-build', { fresh: true }).then(v => v.build)} slug={business.slug} businessId={business.id} forget={() => saveOs(s => ({ ...s, habits: {}, later: {}, hidden: [] }))}
            space={() => { try { let n = 0; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; n += (k.length + (localStorage.getItem(k)?.length ?? 0)) * 2 } return { used: n } } catch { return null } }} />
        </section>
      )}

      {layer === 'do' && isOwner && (
        <section className="ap-layer sheet" data-panel="do" role="dialog" tabIndex={-1} aria-label="Do it for me">
          <DoItForMe businessId={business.id} hands={hands} mic={false} errands={errands} reload={readErrands} allow={() => allowErrands(true)} openJobs={el => openApp({ href: '/owner/' + business.slug + '/jobs', label: 'Aria’s jobs' }, el)} close={shut} />
        </section>
      )}

      {layer === 'weather' && (
        <section className="ap-layer sheet" data-panel="weather" role="dialog" tabIndex={-1} aria-label="Weather">
          <header className="ap-sh"><h1>Weather</h1><button type="button" className="ap-x" aria-label="Close" onClick={shut}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button></header>
          {where ? <WeatherFull w={full} label={where.label || business.name} again={readFull} /> : <><p className="ap-mu">There is no weather because the shop’s address is not saved.</p>{isOwner && <button type="button" className="ap-btn" onClick={e => openApp({ href: '/dashboard/settings', label: 'Settings' }, e.currentTarget)}>Add the address</button>}</>}
        </section>
      )}

      {herOn && <HomeAria root={home} resting={!!talking7 || apps.mode !== 'home' || !!layer || editing || glance || !!open || !!menu} lines={lines} open={k => { const p = toAnswer.find(x => x.key === k); if (p) setOpen(p) }} />}
      <AppWindows ref={deck} who={business.id + (isOwner ? ':owner' : ':member')} home={home} onMode={onMode} onTint={setTopLight} />

      {menu && (() => {
        const { t, at } = menu, h = root.current?.clientHeight ?? 800, w = root.current?.clientWidth ?? 390, left = Math.max(16, Math.min(at.left, w - 280)), below = at.top < h * 0.45, mine = t.app?.domain ? toAnswer.filter(p => p.d.domain === t.app!.domain).slice(0, 2) : [], card = t.key.startsWith('w:')
        return (
          <div className="ap-menu" role="dialog" tabIndex={-1} aria-label={t.label} /* closes on a new tap beside it, never on lifting the thumb that opened it */ onPointerDown={() => { menuTap.current = true }} onClick={e => { if (menuTap.current && e.target === e.currentTarget) setMenu(null) }}>
            <div className="ap-cm" style={below ? { left, top: at.bottom + 10 } : { left, bottom: h - at.top + 12 }}>
              {mine.map(p => <button type="button" key={p.key} className="ap-wm" onClick={() => { setMenu(null); setOpen(p) }}><b>{p.d.title}</b><small>{asked(p) || 'Waiting for you'}</small></button>)}
              {mine.length > 0 && <hr />}
              {!card && <button type="button" onClick={() => { setMenu(null); t.run() }}>Open {t.label}</button>}
              {t.app?.quick?.map(x => <button type="button" key={x.href} onClick={() => { setMenu(null); openApp({ href: x.href, label: x.label }) }}>{x.label}</button>)}
              {!card && <hr />}
              {card && <button type="button" onClick={() => { resize(t.key); setMenu(null) }}>{wideNow.includes(t.key) ? 'Make it smaller' : 'Make it wider'}</button>}
              {inLibrary
                ? <button type="button" onClick={() => { const a = [...HOME_APPS, ...spaces].find(x => x.href === t.key); saveArr(a ? { ...arr, hidden: arr.hidden.filter(x => x !== a.id) } : { ...arr, added: [...arr.added, { href: t.key, label: t.label }] }); setMenu(null) }}>Add to home screen</button>
                : !t.key.startsWith('/') && <><button type="button" onClick={startEdit}>Arrange home screen</button>{canRemove(t.key) && <button type="button" className="bad" onClick={() => { remove(t.key); setMenu(null) }}>Remove from home screen</button>}</>}
              <button type="button" onClick={() => setMenu(null)}>Cancel</button>
            </div>
            {look === 'grid' && !card && !t.key.startsWith('/') && <span className="ap-lift" aria-hidden="true" style={{ left: at.left, top: at.top, width: at.width }}><span className="ap-ic">{t.img ? <img src={t.img} alt="" /> : <PhoneIcon id={t.icon} tone={t.tone} />}</span></span>}
          </div>
        )
      })()}

      {glance && (
        <section className="ap-glance" aria-label="Lock screen" onClick={e => { if (!(e.target as HTMLElement).closest('.ap-rnd')) unlock() }}>
          {picture && <Lock className="ap-pad" size={26} strokeWidth={2.2} aria-hidden="true" />}
          <p>{now?.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }) ?? ' '}</p>
          <time>{now ? clock(now) : ' '}</time>
          <p className="s">{business.name}{isOwner && today ? ', ' + dollars(today.sales) + ' so far' : ''}{asOf ? '. ' + asOf : ''}</p>
          <div className="ap-nt">
            {toAnswer.slice(0, 3).map(p => <div key={p.key}>{decisionIcon(p.d, 38)}<span><b>{p.d.title ?? 'Something needs you'}</b>{asked(p) && <small>{asked(p)}</small>}</span>{money(p.d) && <em>{money(p.d)}</em>}</div>)}
            {waiting > 3 && <p>{waiting - 3} more waiting</p>}
          </div>
          <div className="ap-ft">
            {picture && kind === 'android' ? <button type="button" className="ap-rnd ap-gl" aria-label="Phone" onClick={() => openApp({ href: 'tel:', id: 'sys-phone' })}><Phone size={23} aria-hidden="true" /></button> : <button type="button" className="ap-rnd ap-gl" aria-label="Ask Aria" onClick={e => openApp({ href: '/owner/' + business.slug + '/aria' }, e.currentTarget)}><PhoneIcon id="aria" tone="Home" size={30} /></button>}
            <button type="button">Swipe up to open</button>
            <button type="button" className="ap-rnd ap-gl" aria-label="Camera" onClick={() => openApp({ href: CAMERA })}><Camera size={24} aria-hidden="true" /></button>
          </div>
        </section>
      )}

      {/* Camera and photos go to the same place a file shared from another app goes: into Ask, attached and NOT sent. */}
      {[['camera', cameraRef], ['photos', photosRef]].map(([k, r]) => (
        <form key={k as string} method="post" encType="multipart/form-data" action={'/owner/' + encodeURIComponent(business.slug) + '/share-in'} hidden>
          <input ref={r as React.RefObject<HTMLInputElement>} type="file" name="files" accept={k === 'camera' ? 'image/*' : 'image/*,application/pdf'} {...(k === 'camera' ? { capture: 'environment' as const } : { multiple: true })} onChange={e => { if (e.currentTarget.files?.length) e.currentTarget.form?.submit() }} />
        </form>
      ))}

      {open && <div className="ap-sheet"><DecisionSheet decision={open.d} business_id={business.id} onClose={() => setOpen(null)} onResolved={() => { answeredOnce(open); setOpen(null); void load() }} /></div>}
    </div>
  )
}
