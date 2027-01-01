'use client'
import './phone.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { useRouter } from 'next/navigation'
import localFont from 'next/font/local'
import { Bell, Calendar, CalendarCheck, Camera, ChartColumn, Check, DollarSign, FileText, Globe, Heart, Image as ImageIcon, LayoutGrid, Mail, MapPin, Megaphone, MessageCircle, MessageSquareText, Package, Phone, Search, Settings, ShieldCheck, Sparkles, Star, Store, Sun, UserRound, Users, X, type LucideIcon } from 'lucide-react'
import { useOwnerBusiness } from '@/app/owner/[slug]/OwnerBusinessContext'
import { DecisionSheet } from '@/components/owner-app/DecisionSheet'
import { PushOptIn } from '@/components/owner-app/PushOptIn'
import { ALL_ITEMS, ALWAYS_SECTIONS } from '@/components/dashboard/Sidebar'
import { areaOf, UNLISTED, type Area } from '@/components/dashboard/next/areas'
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import type { OwnerJob } from '@/lib/owner-app/jobs'
import { badgeText, CAMERA, dockApps, EMPTY, HOME_APPS, libraryLinks, PHOTOS, phoneKind, readArrangement, rowsThatFit, showGlance, systemApps, type Arrangement, type PhoneApp, type PhoneKind } from '@/lib/owner-phone/apps'
import { isNative, native, type InstalledApp } from '@/lib/owner-phone/native'
import { paintSilk, WALLPAPERS, type Wallpaper } from '@/lib/owner-phone/silk'
import { useReader } from '@/lib/query/use-read'
import AriaFace from '@/components/aria-live/AriaFace'
import { PHONE_KEY } from './PhoneHomeBar'

// Nunito (SIL Open Font License 1.1), kept here so a build never waits on Google Fonts for it.
const font = localFont({ src: './nunito-latin.woff2', weight: '600 900', variable: '--font-phone', display: 'swap' })
// Her 3D parts are fetched after the home screen is up, so the phone opens as fast as before.
const Assistant = dynamic(() => import('@/components/aria-live/Assistant'), { ssr: false })
const AriaStand = dynamic(() => import('@/components/aria-live/AriaStand'), { ssr: false })
const ICONS: Record<string, LucideIcon> = { Calendar, CalendarCheck, Camera, ChartColumn, DollarSign, FileText, Globe, Heart, Image: ImageIcon, LayoutGrid, Mail, MapPin, Megaphone, MessageCircle, MessageSquareText, Package, Phone, Settings, ShieldCheck, Sparkles, Star, Store, Sun, UserRound, Users }
/** An app with no icon of its own wears its area's, so a long list still reads at a glance. */
const AREA: Record<Area, [string, string]> = { Home: ['Sparkles', '#3f9a72'], Till: ['Store', '#0c8f8f'], Stock: ['Package', '#a9651f'], Customers: ['UserRound', '#1788cf'], Team: ['Users', '#7d4df0'], Money: ['DollarSign', '#0f9159'], Marketing: ['Megaphone', '#bd38d3'], Warehouse: ['Package', '#566178'], Visa: ['Globe', '#2f6fe0'], Settings: ['Settings', '#6c7587'] }
const look = (href: string) => ({ icon: AREA[areaOf(href)][0], color: AREA[areaOf(href)][1] })
const SHAPES = { Dome: '50%', Pebble: '34%', Tile: '22%' } as const
type Shape = keyof typeof SHAPES

interface Today { sales: number; covers: number; labour_pct: number; labour_known?: boolean; active_staff_names: string[]; waiting_count: number; _cached_at?: string }
interface Style { wallpaper: Wallpaper; shape: Shape }
type Layer = null | 'shade' | 'library' | 'style'
interface Tile { key: string; label: string; color: string; icon?: string; img?: string; badge?: number; run: (el: HTMLElement) => void; app?: PhoneApp }

const store = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode: the choice lasts until the app closes */ } },
}
const clock = (d: Date) => d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[ap]m/i, '')
const dollars = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('en-AU')

function Silk({ name, className, scale = 1 }: { name: Wallpaper; className?: string; scale?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const c = ref.current
    if (!c) return
    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2) * scale, w = Math.round(c.clientWidth * dpr), h = Math.round(c.clientHeight * dpr)
      if (w && h && (c.width !== w || Math.abs(c.height - h) > 120)) { c.width = w; c.height = h; paintSilk(c, name) }
    }
    c.width = 0
    draw()
    const ro = new ResizeObserver(draw)
    ro.observe(c)
    return () => ro.disconnect()
  }, [name, scale])
  return <canvas ref={ref} className={className} aria-hidden="true" />
}

function AppTile({ t, onHold }: { t: Tile; onHold?: (t: Tile) => void }) {
  const Ic = ICONS[t.icon ?? ''] ?? LayoutGrid
  const hold = useRef({ timer: 0, held: false, x: 0, y: 0 })
  const clear = () => window.clearTimeout(hold.current.timer)
  return (
    <button type="button" className="ap-app" aria-label={t.label + (t.badge ? ', ' + t.badge + ' waiting' : '')}
      onPointerDown={e => { clear(); Object.assign(hold.current, { held: false, x: e.clientX, y: e.clientY }); if (onHold) hold.current.timer = window.setTimeout(() => { hold.current.held = true; onHold(t) }, 500) }}
      /* A thumb that moves is scrolling, however slowly: never a long press. */
      onPointerMove={e => { if (Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 8) clear() }}
      onPointerUp={clear} onPointerCancel={clear} onPointerLeave={clear}
      onContextMenu={e => { e.preventDefault(); if (onHold && !hold.current.held) { clear(); hold.current.held = true; onHold(t) } }}
      onClick={e => { if (hold.current.held) { hold.current.held = false; return } t.run(e.currentTarget) }}>
      {t.img
        ? <span className="ap-ic"><img src={t.img} alt="" draggable={false} /></span>
        : <span className="ap-ic ap-gel" style={{ ['--h' as string]: t.color }}>{t.key === 'aria' ? <AriaFace className="ap-face" /> : <Ic size="46%" strokeWidth={2.1} aria-hidden="true" />}{!!t.badge && <span className="ap-n" aria-hidden="true">{badgeText(t.badge)}</span>}</span>}
      <span>{t.label}</span>
    </button>
  )
}

export function PhoneHome({ isOwner, industry, ariaHere }: { isOwner: boolean; industry: string; /** Aria works on the shop the owner is signed in to. On another of their shops she stays off. */ ariaHere: boolean }) {
  const business = useOwnerBusiness()
  const router = useRouter()
  const root = useRef<HTMLDivElement>(null), pages = useRef<HTMLDivElement>(null)
  const cameraRef = useRef<HTMLInputElement>(null), photosRef = useRef<HTMLInputElement>(null)
  const K = 'aria_phone_' + business.id
  const [now, setNow] = useState<Date | null>(null)
  const [today, setToday] = useState<Today | null>(null)
  const [todayFailed, setTodayFailed] = useState(false)
  const [decisions, setDecisions] = useState<OwnerDecision[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [queueFailed, setQueueFailed] = useState(false)
  const [running, setRunning] = useState<OwnerJob[]>([])
  const [done, setDone] = useState<OwnerJob[]>([])
  const [disabled, setDisabled] = useState<string[]>([])
  const [layer, setLayer] = useState<Layer>(null)
  const [glance, setGlance] = useState<'on' | 'leaving' | 'off'>('off')
  const [arr, setArr] = useState<Arrangement>(EMPTY)
  const [style, setStyle] = useState<Style>({ wallpaper: 'Aurora', shape: 'Dome' })
  const [kind, setKind] = useState<PhoneKind>('other')
  const [installed, setInstalled] = useState<InstalledApp[]>([])
  const [isHome, setIsHome] = useState<boolean | null>(null)
  const [page, setPage] = useState(0)
  const [rows, setRows] = useState(4)
  const [aria, setAria] = useState(false)
  const [q, setQ] = useState('')
  const [menu, setMenu] = useState<Tile | null>(null)
  const [open, setOpen] = useState<OwnerDecision | null>(null)
  const [zoom, setZoom] = useState<{ color: string; l: number; t: number; w: number; h: number } | null>(null)

  /* ── what this phone remembers ── */
  useEffect(() => {
    try { sessionStorage.setItem(PHONE_KEY, business.slug) } catch { /* no strip on Aria pages then; the back gesture still works */ }
    setArr(readArrangement(store.get(K + '_icons')))
    try {
      const s = JSON.parse(store.get(K + '_style') ?? '{}') as Partial<Style>
      setStyle({ wallpaper: s.wallpaper && s.wallpaper in WALLPAPERS ? s.wallpaper : 'Aurora', shape: s.shape && s.shape in SHAPES ? s.shape : 'Dome' })
    } catch { /* default style */ }
    setKind(phoneKind(navigator.userAgent, navigator.maxTouchPoints))
    const last = Number(store.get(K + '_used')) || null
    if (showGlance(last, Date.now())) setGlance('on')
    store.set(K + '_used', String(Date.now()))
    setNow(new Date())
    const t = window.setInterval(() => setNow(new Date()), 5000)
    return () => window.clearInterval(t)
  }, [K, business.slug])
  const saveArr = (a: Arrangement) => { setArr(a); store.set(K + '_icons', JSON.stringify(a)) }
  const saveStyle = (s: Style) => { setStyle(s); store.set(K + '_style', JSON.stringify(s)) }

  /* ── live figures: the same routes the Today, Decisions and Jobs tabs read ── */
  const ask = useReader()
  const load = useCallback(async () => {
    const q = '?business_id=' + business.id, o = { fresh: true }
    const [t, d, j] = await Promise.allSettled([
      ask<Today>('/api/owner/today' + q, o),
      ask<{ decisions?: OwnerDecision[]; counts?: typeof counts }>('/api/owner/decisions' + q, o),
      ask<{ running?: OwnerJob[]; done_today?: OwnerJob[] }>('/api/owner/jobs' + q, o),
    ])
    if (t.status === 'fulfilled') { setToday(t.value); setTodayFailed(false) } else setTodayFailed(true)
    if (d.status === 'fulfilled') { setDecisions(d.value.decisions ?? []); setCounts(d.value.counts ?? {}); setQueueFailed(false) } else setQueueFailed(true)
    if (j.status === 'fulfilled') { setRunning(j.value.running ?? []); setDone(j.value.done_today ?? []) }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `counts` is named for its type only
  }, [business.id, ask])
  const busy = running.length > 0
  useEffect(() => {
    void load()
    const t = window.setInterval(() => { if (document.visibilityState === 'visible') void load() }, busy ? 10_000 : 60_000)
    const back = () => {
      if (document.visibilityState !== 'visible') { store.set(K + '_used', String(Date.now())); return }
      if (showGlance(Number(store.get(K + '_used')) || null, Date.now())) setGlance('on')
      void load()
    }
    document.addEventListener('visibilitychange', back)
    return () => { window.clearInterval(t); document.removeEventListener('visibilitychange', back) }
  }, [load, busy, K])
  useEffect(() => {
    if (!isOwner) return
    ask<{ disabled?: string[] }>('/api/features/disabled').then(j => setDisabled(Array.isArray(j.disabled) ? j.disabled : [])).catch(() => undefined)
  }, [isOwner, ask])

  /* ── inside the Android app: the phone's real apps ── */
  useEffect(() => {
    if (!isNative()) return
    const read = () => {
      void native<InstalledApp[]>('apps').then(a => { if (Array.isArray(a)) setInstalled(a) })
      void native<boolean>('isHome').then(setIsHome)
    }
    read()
    void native('watch', { business_id: business.id, slug: business.slug })
    const back = () => { if (document.visibilityState === 'visible') read() }
    const home = () => { setLayer(null); setMenu(null); pages.current?.scrollTo({ left: 0, behavior: 'smooth' }) }
    document.addEventListener('visibilitychange', back)
    window.addEventListener('aria-home', home)
    return () => { document.removeEventListener('visibilitychange', back); window.removeEventListener('aria-home', home) }
  }, [business.id, business.slug])

  /* ── opening things ── */
  const openApp = useCallback((a: { href: string; color: string; id?: string }, el?: HTMLElement) => {
    store.set(K + '_used', String(Date.now()))
    if (a.href === CAMERA) { cameraRef.current?.click(); return }
    if (a.href === PHOTOS) { photosRef.current?.click(); return }
    if (!a.href.startsWith('/')) {
      if (isNative()) { void native('link', a.id ?? a.href).then(ok => { if (ok !== true) window.location.href = a.href }); return }
      if (/^https:/.test(a.href)) window.open(a.href, '_blank', 'noopener'); else window.location.href = a.href
      return
    }
    const box = root.current?.getBoundingClientRect(), r = (el?.querySelector('.ap-ic') ?? el)?.getBoundingClientRect()
    if (box && r) setZoom({ color: a.color, l: r.left - box.left, t: r.top - box.top, w: r.width, h: r.height })
    window.setTimeout(() => router.push(a.href), r ? 230 : 0)
    window.setTimeout(() => setZoom(null), 6000) // the page did not open: never leave a coloured screen behind
  }, [K, router])

  const tile = useCallback((a: PhoneApp): Tile => ({ key: a.id, label: a.label, color: a.color, icon: a.icon, badge: a.domain ? counts[a.domain] : undefined, app: a, run: el => openApp(a, el) }), [counts, openApp])
  const allowed = (a: PhoneApp) => isOwner || a.member
  const dock = dockApps(business.slug).filter(allowed).map(tile)
  const homeTiles: Tile[] = [
    ...HOME_APPS.filter(a => allowed(a) && !arr.hidden.includes(a.id)).map(tile),
    ...(isOwner ? arr.added : []).map(a => tile({ id: 'added:' + a.href, label: a.label, href: a.href, ...look(a.href) })),
  ]
  const phoneTiles = systemApps(kind).filter(a => !(isNative() && ['sys-calendar', 'sys-maps', 'sys-web'].includes(a.id) && installed.length)).map(tile)
  const realTiles: Tile[] = installed.map(a => ({ key: 'pkg:' + a.pkg, label: a.label, color: '#4c5468', img: a.icon, run: () => { void native('open', a.pkg) } }))
  const grids: Tile[][] = [], per = rows * 4
  for (let i = 12; i < homeTiles.length; i += per) grids.push(homeTiles.slice(i, i + per))
  const own = [...phoneTiles, ...realTiles]
  for (let i = 0; i < own.length; i += per) grids.push(own.slice(i, i + per))

  const library = useMemo(() => (isOwner ? libraryLinks([Object.values(ALL_ITEMS), ...ALWAYS_SECTIONS.map(s => s.items), UNLISTED], industry, disabled) : []), [isOwner, industry, disabled])
  const needle = q.trim().toLowerCase()
  const known = new Map([...HOME_APPS, ...dockApps(business.slug)].map(a => [a.href, a]))
  const found = layer === 'library' ? library.filter(l => l.label.toLowerCase().includes(needle)) : []
  const foundReal = layer === 'library' ? own.filter(t => t.label.toLowerCase().includes(needle)) : []

  /* A page never holds more icons than fit: the pages turn sideways, so a row cut off below could not be reached. */
  useEffect(() => {
    const el = pages.current
    if (!el) return
    const fit = () => { const ic = el.querySelector('.ap-ic'); if (ic) setRows(rowsThatFit(el.clientHeight, ic.clientHeight)) }
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  /** "open stock", "open WhatsApp": an app of Aria's, or one that is really on this phone. */
  const findApp = (name: string) => {
    const n = name.toLowerCase(), hit = (l: string) => l.toLowerCase() === n, near = (l: string) => l.toLowerCase().startsWith(n)
    const all = [...[...dock, ...homeTiles, ...own].map(t => ({ name: t.label, run: () => t.run(document.createElement('div')) })), ...library.map(l => ({ name: l.label, run: () => openApp({ href: l.href, color: look(l.href).color }) }))]
    const a = all.find(x => hit(x.name)) ?? all.find(x => near(x.name))
    return a ? { name: a.name, at: null, run: a.run } : null
  }

  /* ── gestures: down for what needs you, up for every app ── */
  const start = useRef<{ x: number; y: number } | null>(null)
  const down = (e: React.PointerEvent) => { start.current = { x: e.clientX, y: e.clientY } }
  const swipe = (e: React.PointerEvent) => {
    const s = start.current
    start.current = null
    if (!s) return null
    const dx = e.clientX - s.x, dy = e.clientY - s.y
    return Math.abs(dy) > 60 && Math.abs(dy) > Math.abs(dx) * 1.3 ? (dy > 0 ? 'down' : 'up') : Math.hypot(dx, dy) < 9 ? 'tap' : null
  }
  const unlock = () => { setGlance('leaving'); window.setTimeout(() => setGlance('off'), 460) }
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { if (menu) setMenu(null); else setLayer(null) } }
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [menu])

  const waiting = counts.all ?? decisions.length
  const names = today?.active_staff_names ?? []
  const asOf = today?._cached_at ? 'As of ' + clock(new Date(today._cached_at)) : ''
  const goTo = (i: number) => pages.current?.scrollTo({ left: i * (pages.current?.clientWidth ?? 0), behavior: 'smooth' })
  const canHide = (t: Tile) => HOME_APPS.some(a => a.id === t.key) || t.key.startsWith('added:')
  const decisionRow = (d: OwnerDecision) => (
    <button type="button" key={d.id} className="ap-card" onClick={() => setOpen(d)}>
      <span className="ap-row"><span className="ap-ic ap-gel s" style={{ ['--h' as string]: HOME_APPS.find(a => a.domain === d.domain)?.color ?? '#3f9a72' }}><Bell size={18} aria-hidden="true" /></span><span><b>{d.title ?? 'Something needs you'}</b>{d.subtitle && <small>{d.subtitle}</small>}</span>{d.amount_cents != null && <b>{dollars(d.amount_cents / 100)}</b>}</span>
    </button>
  )

  return (
    <>
    <div ref={root} data-busy={!!layer || glance !== 'off' || !!menu || !!open || !!zoom} className={'ap ' + font.variable} style={{ ['--r' as string]: SHAPES[style.shape] }} data-under={!!layer || glance === 'on'}>
      <Silk name={style.wallpaper} className="ap-wp" />

      <main className="ap-home" aria-label={business.name + ' home screen'} onPointerDown={down} onPointerUp={e => { const s = swipe(e); if (s === 'down') setLayer('shade'); if (s === 'up') { setQ(''); setLayer('library') } }}>
        <div className="ap-top">
          <b>{business.name}</b>
          {running[0] && <button type="button" className="ap-pill" onClick={() => openApp({ href: '/owner/' + business.slug + '/jobs', color: '#3f9a72' })} aria-label={'Aria is working on: ' + running[0].title}><span className="ap-spin" /><span>{running[0].title}</span></button>}
          <button type="button" className="ap-bell" aria-label={waiting ? waiting + ' waiting for you' : 'What needs you'} onClick={() => setLayer('shade')}><Bell size={22} aria-hidden="true" />{waiting > 0 && <span className="ap-n" aria-hidden="true">{badgeText(waiting)}</span>}</button>
        </div>
        <div ref={pages} className="ap-pages" onScroll={e => setPage(Math.round(e.currentTarget.scrollLeft / (e.currentTarget.clientWidth || 1)))}>
          <div className="ap-page">
            {isOwner && (
              <button type="button" className="ap-wd ap-gel" style={{ ['--h' as string]: '#0f8a56' }} onClick={e => openApp({ href: '/owner/' + business.slug + '/tile', color: '#0f8a56' }, e.currentTarget)}>
                <small>Today so far</small>
                {today ? <strong>{dollars(today.sales)}</strong> : <strong>{todayFailed ? 'No signal' : '…'}</strong>}
                <small>{today ? today.covers + (today.covers === 1 ? ' sale' : ' sales') + (asOf ? '. ' + asOf : '') : todayFailed ? 'Could not read today’s takings' : 'Reading the till'}</small>
              </button>
            )}
            <button type="button" className="ap-wd g" onClick={e => openApp({ href: isOwner ? '/dashboard/staff' : '/owner/' + business.slug, color: '#7d4df0' }, e.currentTarget)}>
              <small>On shift</small>
              <strong>{today ? names.length : '…'}</strong>
              <small>{!today ? '' : names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' and ' + (names.length - 2) + ' more' : '') : 'Nobody clocked in'}{today && isOwner && today.labour_known !== false ? '. Labour ' + today.labour_pct + '%' : ''}</small>
            </button>
            {homeTiles.slice(0, 12).map(t => <AppTile key={t.key} t={t} onHold={setMenu} />)}
          </div>
          {grids.map((g, i) => <div className="ap-page more" key={i}>{g.map(t => <AppTile key={t.key} t={t} onHold={canHide(t) ? setMenu : undefined} />)}</div>)}
        </div>
        <div className="ap-dots">{[0, ...grids.map((_, i) => i + 1)].map(i => <button type="button" key={i} aria-label={'Page ' + (i + 1)} aria-current={i === page} onClick={() => goTo(i)}><i /></button>)}</div>
        <button type="button" className="ap-find" aria-label="All apps" onClick={() => { setQ(''); setLayer('library') }}><Search size={17} aria-hidden="true" /><span>All apps</span></button>
        <nav className="ap-dock" aria-label="Dock">{dock.map(t => <AppTile key={t.key} t={t} />)}</nav>
      </main>

      {layer === 'shade' && (
        <section className="ap-layer" role="dialog" aria-label="What needs you">
          <div className="ap-lh"><h1>{queueFailed ? 'Could not check' : waiting ? 'Waiting for your call' : 'All caught up'}</h1><button type="button" className="ap-x" aria-label="Close" autoFocus onClick={() => setLayer(null)}><X size={24} aria-hidden="true" /></button></div>
          {queueFailed && <p className="ap-mu">The list did not load, so something may be waiting. <button type="button" className="ap-btn" onClick={() => void load()}>Try again</button></p>}
          {decisions.slice(0, 8).map(decisionRow)}
          {waiting > 8 && <button type="button" className="ap-card" onClick={() => openApp({ href: '/owner/' + business.slug + '/decisions', color: '#3f9a72' })}><b>See all {waiting}</b></button>}
          {(running.length > 0 || done.length > 0) && <h2>Aria’s jobs</h2>}
          {[...running, ...done.slice(0, 4)].map(j => (
            <button type="button" key={j.id} className="ap-card" onClick={() => openApp({ href: '/owner/' + business.slug + '/jobs', color: '#3f9a72' })}>
              <span className="ap-row">{j.status === 'done' ? <Check size={20} aria-hidden="true" /> : j.status === 'failed' ? <X size={20} aria-hidden="true" /> : <span className="ap-spin" />}<span><b>{j.title}</b><small>{j.status === 'done' ? 'Done' : j.status === 'failed' ? 'Did not finish. Open to see why' : j.status === 'needs_input' ? 'Waiting for your answer' : j.steps[j.progress_step]?.label ?? 'Working'}</small></span></span>
            </button>
          ))}
          <h2>Phone</h2>
          <div className="ap-btns"><button type="button" className="ap-btn" onClick={() => setLayer('style')}>Wallpaper and icons</button><button type="button" className="ap-btn" onClick={() => setGlance('on')}>Lock screen</button></div>
          {isNative() && isHome === false && <button type="button" className="ap-card" onClick={() => void native('setHome')}><b>Make this my phone’s home screen</b><small className="ap-mu">You can switch back in Android settings at any time</small></button>}
          {!isNative() && <div className="ap-sheet"><PushOptIn businessId={business.id} /></div>}
        </section>
      )}

      {layer === 'library' && (
        <section className="ap-layer up" role="dialog" aria-label="All apps">
          <div className="ap-lh"><input className="ap-in" value={q} onChange={e => setQ(e.target.value)} placeholder="Search apps" aria-label="Search apps" autoComplete="off" enterKeyHint="search" /><button type="button" className="ap-x" aria-label="Close" onClick={() => setLayer(null)}><X size={24} aria-hidden="true" /></button></div>
          {needle && <button type="button" className="ap-card" onClick={() => openApp({ href: '/dashboard/ask-aria?draft=' + encodeURIComponent(q.trim()), color: '#3f9a72' })}><span className="ap-row"><Sparkles size={20} aria-hidden="true" /><span><b>Ask Aria “{q.trim()}”</b></span></span></button>}
          {foundReal.length > 0 && <><h2>On this phone</h2><div className="ap-grid">{foundReal.map(t => <AppTile key={t.key} t={t} />)}</div></>}
          {found.length > 0 && <><h2>Aria</h2><div className="ap-grid">{found.map(l => { const k = known.get(l.href); return <AppTile key={l.href} t={{ key: l.href, label: k?.label ?? l.label, color: k?.color ?? look(l.href).color, icon: k?.icon ?? look(l.href).icon, run: el => openApp({ href: l.href, color: k?.color ?? look(l.href).color }, el) }} onHold={setMenu} /> })}</div></>}
          {!found.length && !foundReal.length && <p className="ap-mu" style={{ padding: 16 }}>No app by that name.</p>}
        </section>
      )}

      {layer === 'style' && (
        <section className="ap-layer up" role="dialog" aria-label="Wallpaper and icons">
          <div className="ap-lh"><h1>Wallpaper and icons</h1><button type="button" className="ap-x" aria-label="Close" autoFocus onClick={() => setLayer(null)}><X size={24} aria-hidden="true" /></button></div>
          <h2>Wallpaper</h2>
          <div className="ap-wps">{(Object.keys(WALLPAPERS) as Wallpaper[]).map(w => <button type="button" key={w} aria-pressed={style.wallpaper === w} onClick={() => saveStyle({ ...style, wallpaper: w })}><Silk name={w} scale={0.8} />{w}</button>)}</div>
          <h2>Icon shape</h2>
          <div className="ap-btns">{(Object.keys(SHAPES) as Shape[]).map(s => <button type="button" key={s} className={'ap-btn' + (style.shape === s ? ' on' : '')} aria-pressed={style.shape === s} onClick={() => saveStyle({ ...style, shape: s })}>{s}</button>)}</div>
          {(arr.hidden.length > 0 || arr.added.length > 0) && <><h2>Home screen</h2><button type="button" className="ap-btn" onClick={() => saveArr(EMPTY)}>Put the icons back as they were</button></>}
        </section>
      )}

      {menu && (
        <div className="ap-menu" role="dialog" aria-label={menu.label} onClick={e => { if (e.target === e.currentTarget) setMenu(null) }}>
          <div>
            <button type="button" autoFocus onClick={() => { const m = menu; setMenu(null); const el = document.createElement('div'); m.run(el) }}>Open {menu.label}</button>
            {menu.key.startsWith('/') && !homeTiles.some(t => t.app?.href === menu.key)
              ? <button type="button" onClick={() => { const h = HOME_APPS.find(a => a.href === menu.key); saveArr(h ? { ...arr, hidden: arr.hidden.filter(x => x !== h.id) } : { ...arr, added: [...arr.added, { href: menu.key, label: menu.label }] }); setMenu(null) }}>Add to home screen</button>
              : canHide(menu) && <button type="button" onClick={() => { saveArr(menu.key.startsWith('added:') ? { ...arr, added: arr.added.filter(a => 'added:' + a.href !== menu.key) } : { ...arr, hidden: [...arr.hidden, menu.key] }); setMenu(null) }}>Remove from home screen</button>}
            <button type="button" onClick={() => setMenu(null)}>Cancel</button>
          </div>
        </div>
      )}

      {glance !== 'off' && (
        <section className="ap-glance" data-gone={glance === 'leaving'} aria-label="Lock screen" onPointerDown={down} onPointerUp={e => { const s = swipe(e); if (s === 'up' || s === 'tap') unlock() }}>
          <p style={{ fontSize: 18, fontWeight: 800 }}>{now?.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }) ?? ' '}</p>
          <time>{now ? clock(now) : ' '}</time>
          <p style={{ fontWeight: 800, fontSize: 18 }}>{business.name}{isOwner && today ? '. ' + dollars(today.sales) + ' so far' : ''}{asOf ? ', ' + asOf.toLowerCase() : ''}</p>
          <div style={{ marginTop: 14 }}>
            {waiting > 0 && <p style={{ fontWeight: 800 }}>{waiting} waiting for your call</p>}
            {decisions.slice(0, 3).map(d => <div className="ap-card" key={d.id}><span className="ap-row"><span><b>{d.title ?? 'Something needs you'}</b></span></span></div>)}
          </div>
          <span style={{ flex: 1 }} />
          {ariaHere && <AriaStand height={150} />}
          <button type="button" style={{ alignSelf: 'center', minHeight: 48, fontWeight: 800 }} onClick={e => { if (e.detail === 0) unlock() }}>Swipe up to open</button>
        </section>
      )}

      {/* Camera and photos go to the same place a file shared from another app goes: into Ask, attached and NOT sent. */}
      {[['camera', cameraRef], ['photos', photosRef]].map(([k, r]) => (
        <form key={k as string} method="post" encType="multipart/form-data" action={'/owner/' + encodeURIComponent(business.slug) + '/share-in'} hidden>
          <input ref={r as React.RefObject<HTMLInputElement>} type="file" name="files" accept={k === 'camera' ? 'image/*' : 'image/*,application/pdf'} {...(k === 'camera' ? { capture: 'environment' as const } : { multiple: true })} onChange={e => { if (e.currentTarget.files?.length) e.currentTarget.form?.submit() }} />
        </form>
      ))}

      {zoom && <div className="ap-open" style={{ background: zoom.color, left: zoom.l, top: zoom.t, width: zoom.w, height: zoom.h }} />}
      {open && <div className="ap-sheet"><DecisionSheet decision={open} business_id={business.id} onClose={() => setOpen(null)} onResolved={() => { setOpen(null); void load() }} /></div>}
    </div>
    {ariaHere && <Assistant businessId={business.id} where="phone" asleep={!!layer || !!menu || !!open || !!zoom} away={glance === 'on'} open={aria} onOpenChange={setAria} findApp={findApp} onOpen={r => openApp({ href: r, color: look(r).color })} />}
    </>
  )
}
