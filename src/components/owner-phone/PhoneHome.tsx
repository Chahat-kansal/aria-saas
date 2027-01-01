'use client'
import './phone.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import localFont from 'next/font/local'
import { Camera, Check, ChevronRight, Search, X } from 'lucide-react'
import { useOwnerBusiness } from '@/app/owner/[slug]/OwnerBusinessContext'
import { DecisionSheet } from '@/components/owner-app/DecisionSheet'
import { PushOptIn } from '@/components/owner-app/PushOptIn'
import { ALL_ITEMS, ALWAYS_SECTIONS } from '@/components/dashboard/Sidebar'
import { areaOf, AREAS, UNLISTED } from '@/components/dashboard/next/areas'
import type { OwnerDecision } from '@/lib/owner-app/decisions'
import type { OwnerJob } from '@/lib/owner-app/jobs'
import { badgeText, CAMERA, dockApps, EMPTY, fitRows, HOME_APPS, libraryLinks, paginate, PHOTOS, phoneKind, readArrangement, showGlance, systemApps, type Arrangement, type PhoneApp, type PhoneKind } from '@/lib/owner-phone/apps'
import { isNative, native, type InstalledApp } from '@/lib/owner-phone/native'
import { useReader } from '@/lib/query/use-read'
import { IconDefs, PhoneIcon, toneColor, WorkRing, type Tone } from './icons'
import { PHONE_KEY } from './PhoneHomeBar'

// An iPhone uses its own system font. Inter (SIL Open Font License 1.1) is for every other phone, and only then is it fetched.
const font = localFont({ src: './inter-latin.woff2', weight: '100 900', variable: '--font-phone', display: 'swap', preload: false })
const PAPERS = { Canopy: 'canopy', Harbour: 'harbour', Dusk: 'dusk', Slate: 'slate' } as const
type Paper = keyof typeof PAPERS
const toneOf = (href: string): Tone => (href.startsWith('/') ? areaOf(href) : 'Phone')

interface Today { sales: number; covers: number; labour_pct: number; labour_known?: boolean; active_staff_names: string[]; waiting_count: number; _cached_at?: string }
type Layer = null | 'shade' | 'library' | 'style'
interface Tile { key: string; label: string; tone: Tone; icon?: string; img?: string; badge?: number; run: (el?: HTMLElement) => void; app?: PhoneApp }

const store = {
  get: (k: string) => { try { return localStorage.getItem(k) } catch { return null } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* private mode: the choice lasts until the app closes */ } },
}
const clock = (d: Date) => d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' }).replace(/\s?[ap]m/i, '')
const dollars = (n: number) => '$' + Math.round(Number(n) || 0).toLocaleString('en-AU')

/** Tap opens, hold asks what to do with it. A thumb that moves is scrolling, however slowly: never a long press. */
function useHold(t: Tile, onHold?: (t: Tile, at: DOMRect) => void) {
  const hold = useRef({ timer: 0, held: false, x: 0, y: 0 })
  const clear = () => window.clearTimeout(hold.current.timer)
  return {
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => { const el = e.currentTarget; clear(); Object.assign(hold.current, { held: false, x: e.clientX, y: e.clientY }); if (onHold) hold.current.timer = window.setTimeout(() => { hold.current.held = true; onHold(t, el.getBoundingClientRect()) }, 450) },
    onPointerMove: (e: React.PointerEvent) => { if (Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > 8) clear() },
    onPointerUp: clear, onPointerCancel: clear, onPointerLeave: clear,
    onContextMenu: (e: React.MouseEvent<HTMLButtonElement>) => { e.preventDefault(); if (onHold && !hold.current.held) { clear(); hold.current.held = true; onHold(t, e.currentTarget.getBoundingClientRect()) } },
    onClick: (e: React.MouseEvent<HTMLButtonElement>) => { if (hold.current.held) { hold.current.held = false; return } t.run(e.currentTarget) },
  }
}
function AppTile({ t, onHold, ring }: { t: Tile; onHold?: (t: Tile, at: DOMRect) => void; ring?: number | null }) {
  return (
    <button type="button" className="ap-app" aria-label={t.label + (t.badge ? ', ' + t.badge + ' waiting' : '')} {...useHold(t, onHold)}>
      <span className="ap-ic">{t.img ? <img src={t.img} alt="" draggable={false} /> : <PhoneIcon id={t.icon} tone={t.tone} />}{ring !== undefined && <WorkRing part={ring} />}{!!t.badge && <span className="ap-n" aria-hidden="true">{badgeText(t.badge)}</span>}</span>
      <span>{t.label}</span>
    </button>
  )
}
function LibraryRow({ t, onHold }: { t: Tile; onHold: (t: Tile, at: DOMRect) => void }) {
  return <button type="button" className="ap-r" {...useHold(t, onHold)}><span className="ap-ic s"><PhoneIcon id={t.icon} tone={t.tone} /></span><span><span><b>{t.label}</b></span><ChevronRight size={18} aria-hidden="true" /></span></button>
}

export function PhoneHome({ isOwner, industry }: { isOwner: boolean; industry: string }) {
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
  const [paper, setPaper] = useState<Paper>('Canopy')
  const [kind, setKind] = useState<PhoneKind>('other')
  const [installed, setInstalled] = useState<InstalledApp[]>([])
  const [isHome, setIsHome] = useState<boolean | null>(null)
  const [page, setPage] = useState(0)
  const [fit, setFit] = useState({ rows: 6, gap: 16 })
  const [turning, setTurning] = useState(false)
  const [q, setQ] = useState('')
  const [menu, setMenu] = useState<{ t: Tile; at: DOMRect } | null>(null)
  const [open, setOpen] = useState<OwnerDecision | null>(null)
  const [zoom, setZoom] = useState<{ color: string; l: number; t: number; w: number; h: number } | null>(null)

  /* ── what this phone remembers ── */
  useEffect(() => {
    try { sessionStorage.setItem(PHONE_KEY, business.slug) } catch { /* no strip on Aria pages then; the back gesture still works */ }
    setArr(readArrangement(store.get(K + '_icons')))
    const w = store.get(K + '_paper')
    if (w && w in PAPERS) setPaper(w as Paper)
    setKind(phoneKind(navigator.userAgent, navigator.maxTouchPoints))
    const last = Number(store.get(K + '_used')) || null
    if (showGlance(last, Date.now())) setGlance('on')
    store.set(K + '_used', String(Date.now()))
    setNow(new Date())
    const t = window.setInterval(() => setNow(new Date()), 5000)
    return () => window.clearInterval(t)
  }, [K, business.slug])
  const saveArr = (a: Arrangement) => { setArr(a); store.set(K + '_icons', JSON.stringify(a)) }
  const savePaper = (w: Paper) => { setPaper(w); store.set(K + '_paper', w) }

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
  const openApp = useCallback((a: { href: string; id?: string }, el?: HTMLElement) => {
    store.set(K + '_used', String(Date.now()))
    if (a.href === CAMERA) { cameraRef.current?.click(); return }
    if (a.href === PHOTOS) { photosRef.current?.click(); return }
    if (!a.href.startsWith('/')) {
      if (isNative()) { void native('link', a.id ?? a.href).then(ok => { if (ok !== true) window.location.href = a.href }); return }
      if (/^https:/.test(a.href)) window.open(a.href, '_blank', 'noopener'); else window.location.href = a.href
      return
    }
    const box = root.current?.getBoundingClientRect(), r = (el?.querySelector('.ap-ic') ?? el)?.getBoundingClientRect()
    if (box && r) setZoom({ color: toneColor(toneOf(a.href)), l: r.left - box.left, t: r.top - box.top, w: r.width, h: r.height })
    window.setTimeout(() => router.push(a.href), r ? 230 : 0)
    window.setTimeout(() => setZoom(null), 6000) // the page did not open: never leave a coloured screen behind
  }, [K, router])

  const tile = useCallback((a: PhoneApp): Tile => ({ key: a.id, label: a.label, tone: toneOf(a.href), icon: a.id, badge: a.domain ? counts[a.domain] : undefined, app: a, run: el => openApp(a, el) }), [counts, openApp])
  const allowed = (a: PhoneApp) => isOwner || a.member
  const dock = dockApps(business.slug).filter(allowed).map(tile)
  const homeTiles: Tile[] = [
    ...HOME_APPS.filter(a => allowed(a) && !arr.hidden.includes(a.id)).map(tile),
    ...(isOwner ? arr.added : []).map(a => tile({ id: 'added:' + a.href, label: a.label, href: a.href })),
  ]
  const phoneTiles = systemApps(kind).filter(a => !(isNative() && ['sys-calendar', 'sys-maps', 'sys-web'].includes(a.id) && installed.length)).map(tile)
  const realTiles: Tile[] = installed.map(a => ({ key: 'pkg:' + a.pkg, label: a.label, tone: 'Phone', img: a.icon, run: () => { void native('open', a.pkg) } }))
  const own = [...phoneTiles, ...realTiles]
  // An owner's first page opens with takings and what is waiting; who is on shift tops the second. A manager is not shown takings.
  const tops = isOwner ? [2, 2] : [2]
  const sheets = paginate([...homeTiles, ...own], fit.rows, tops)

  const library = useMemo(() => (isOwner ? libraryLinks([Object.values(ALL_ITEMS), ...ALWAYS_SECTIONS.map(s => s.items), UNLISTED], industry, disabled) : []), [isOwner, industry, disabled])
  const needle = q.trim().toLowerCase()
  const known = new Map([...HOME_APPS, ...dockApps(business.slug)].map(a => [a.href, a]))
  const found = layer === 'library' ? library.filter(l => l.label.toLowerCase().includes(needle)) : []
  const foundReal = layer === 'library' ? own.filter(t => t.label.toLowerCase().includes(needle)) : []

  /* As many rows as this phone has room for, evenly spaced. */
  useEffect(() => {
    const el = pages.current
    if (!el) return
    const measure = () => { const a = el.querySelector('.ap-app'); if (a) setFit(f => { const n = fitRows(el.clientHeight - 16, a.clientHeight); return n.rows === f.rows && n.gap === f.gap ? f : n }) }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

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

  const menuTap = useRef(false)
  const hold = (t: Tile, at: DOMRect) => { menuTap.current = false; setMenu({ t, at }) }
  const waiting = counts.all ?? decisions.length
  const part = running[0] ? (running[0].steps.length > 1 ? Math.min(1, running[0].progress_step / running[0].steps.length) : null) : undefined
  const names = today?.active_staff_names ?? []
  const asOf = today?._cached_at ? 'As of ' + clock(new Date(today._cached_at)) : ''
  const turnTimer = useRef(0)
  const onTurn = (e: React.UIEvent<HTMLDivElement>) => { setPage(Math.round(e.currentTarget.scrollLeft / (e.currentTarget.clientWidth || 1))); setTurning(true); window.clearTimeout(turnTimer.current); turnTimer.current = window.setTimeout(() => setTurning(false), 1400) }
  const goTo = (i: number) => pages.current?.scrollTo({ left: i * (pages.current?.clientWidth ?? 0), behavior: 'smooth' })
  const canHide = (t: Tile) => HOME_APPS.some(a => a.id === t.key) || t.key.startsWith('added:')
  const forDomain = (d: OwnerDecision) => HOME_APPS.find(a => a.domain === d.domain)
  const row = (k: string, icon: JSX.Element, title: string, sub: string | null | undefined, end: string | null, run: () => void) => (
    <button type="button" key={k} className="ap-r" onClick={run}>{icon}<span><span><b>{title}</b>{sub && <small>{sub}</small>}</span>{end && <em>{end}</em>}<ChevronRight size={18} aria-hidden="true" /></span></button>
  )
  const decisionIcon = (d: OwnerDecision, size: number) => <PhoneIcon id={forDomain(d)?.id} tone={forDomain(d) ? toneOf(forDomain(d)!.href) : 'Home'} size={size} />
  const toJobs = () => openApp({ href: '/owner/' + business.slug + '/jobs' })

  /* A sheet closes the way it opened: pull its top down. */
  const pull = useRef<number | null>(null)
  const sheetTop = (title: string) => (
    <header className="ap-sh" onPointerDown={e => { pull.current = e.clientY }} onPointerUp={e => { if (pull.current !== null && e.clientY - pull.current > 60) setLayer(null); pull.current = null }} onPointerCancel={() => { pull.current = null }}>
      <h1>{title}</h1><button type="button" className="ap-x" aria-label="Close" autoFocus onClick={() => setLayer(null)}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button>
    </header>
  )

  const onShift = (wide: boolean) => (
    <button type="button" className={'ap-wd' + (wide ? ' wide' : '')} onClick={e => openApp({ href: isOwner ? '/dashboard/staff' : '/owner/' + business.slug }, e.currentTarget)}>
      <span className="ap-cd"><small>On shift</small>
        {names.length > 0 && <span className="ap-av">{names.slice(0, wide ? 6 : 3).map((n, i) => <i key={n + i} data-i={i % 4}>{n.trim().charAt(0).toUpperCase()}</i>)}</span>}
        <em>{!today ? (todayFailed ? 'Could not read the roster' : 'Checking') : names.length ? names.slice(0, wide ? 4 : 2).join(', ') + (names.length > (wide ? 4 : 2) ? ' and ' + (names.length - (wide ? 4 : 2)) + ' more' : '') : 'Nobody has clocked in'}{today && isOwner && today.labour_known !== false ? '. Labour is ' + today.labour_pct + '% of sales' : ''}</em>
      </span><span>Team</span>
    </button>
  )
  const waitingCard = (
    <button type="button" className="ap-wd" data-waiting={waiting > 0 || undefined} onClick={() => setLayer('shade')} aria-label={queueFailed ? 'Could not check what is waiting' : waiting ? waiting + ' waiting for you' : 'Nothing is waiting for you'}>
      <span className="ap-cd"><small>For you</small>{queueFailed ? <em>Could not check. Tap to try again</em> : waiting ? <><strong>{badgeText(waiting)}</strong><em className="two">{decisions[0]?.title ?? 'Something needs you'}</em></> : <><Check size={34} strokeWidth={2.6} aria-hidden="true" /><em>Nothing is waiting</em></>}</span><span>Decisions</span>
    </button>
  )

  return (
    <div ref={root} className={'ap ' + font.variable} data-layer={layer ?? undefined} data-locked={glance === 'on' || undefined} style={{ ['--gap' as string]: fit.gap + 'px' }}>
      <IconDefs />
      <div className="ap-wp" data-paper={PAPERS[paper]} aria-hidden="true" />

      <main className="ap-home" aria-label={business.name + ' home screen'} onPointerDown={down} onPointerUp={e => { const s = swipe(e); if (s === 'down') setLayer('shade'); if (s === 'up') { setQ(''); setLayer('library') } }}>
        <div ref={pages} className="ap-pages" onScroll={onTurn}>
          {sheets.map((g, i) => (
            <div className="ap-page" key={i}>
              {i === 0 && isOwner && (
                <button type="button" className="ap-wd" onClick={e => openApp({ href: '/owner/' + business.slug + '/tile' }, e.currentTarget)}>
                  <span className="ap-cd"><small>Today</small>
                    {today ? <strong>{dollars(today.sales)}</strong> : <strong>{todayFailed ? 'No signal' : '…'}</strong>}
                    <em>{today ? today.covers + (today.covers === 1 ? ' sale' : ' sales') + (asOf ? '. ' + asOf : '') : todayFailed ? 'Could not read sales' : 'Reading the till'}</em>
                  </span><span>{business.name}</span>
                </button>
              )}
              {i === 0 && !isOwner && onShift(false)}
              {i === 0 && waitingCard}
              {i === 1 && isOwner && onShift(true)}
              {g.map(t => <AppTile key={t.key} t={t} onHold={canHide(t) ? hold : undefined} />)}
            </div>
          ))}
        </div>
        <div className="ap-mid" data-turning={turning || undefined}>
          <button type="button" className="ap-find ap-gl" aria-label="All apps" onClick={() => { setQ(''); setLayer('library') }}><Search size={14} strokeWidth={2.6} aria-hidden="true" />Search</button>
          <div className="ap-dots">{sheets.map((_, i) => <button type="button" key={i} aria-label={'Page ' + (i + 1)} aria-current={i === page} onClick={() => goTo(i)}><i /></button>)}</div>
        </div>
        <nav className="ap-dock ap-gl" aria-label="Dock">{dock.map(t => <AppTile key={t.key} t={t.key === 'aria' && running[0] ? { ...t, label: 'Aria, working on ' + running[0].title } : t} ring={t.key === 'aria' ? part : undefined} />)}</nav>
      </main>

      {(layer === 'shade' || layer === 'style') && <div className="ap-dim" onClick={() => setLayer(null)} />}
      {layer === 'shade' && (
        <section className="ap-layer sheet" role="dialog" aria-label="What needs you">
          {sheetTop(queueFailed ? 'Could not check' : waiting ? 'Waiting for you' : 'All caught up')}
          {queueFailed && <><p className="ap-mu">The list did not load, so something may be waiting.</p><button type="button" className="ap-btn" onClick={() => void load()}>Try again</button></>}
          {decisions.length > 0 && <div className="ap-ls">
            {decisions.slice(0, 8).map(d => row(d.id, decisionIcon(d, 36), d.title ?? 'Something needs you', d.subtitle, d.amount_cents != null ? dollars(d.amount_cents / 100) : null, () => setOpen(d)))}
            {waiting > 8 && <button type="button" className="ap-r" onClick={() => openApp({ href: '/owner/' + business.slug + '/decisions' })}><span><span><b>See all {waiting}</b></span><ChevronRight size={18} aria-hidden="true" /></span></button>}
          </div>}
          {(running.length > 0 || done.length > 0) && <><h2>Aria’s jobs</h2><div className="ap-ls">
            {[...running, ...done.slice(0, 4)].map(j => row(j.id, j.status === 'done' ? <i className="ap-st ok"><Check size={18} strokeWidth={2.6} aria-hidden="true" /></i> : j.status === 'failed' ? <i className="ap-st bad"><X size={18} strokeWidth={2.6} aria-hidden="true" /></i> : <i className="ap-st"><span className="ap-spin" /></i>, j.title, j.status === 'done' ? 'Done' : j.status === 'failed' ? 'Did not finish. Open to see why' : j.status === 'needs_input' ? 'Waiting for your answer' : j.steps[j.progress_step]?.label ?? 'Working', null, toJobs))}
          </div></>}
          <h2>This phone</h2>
          <div className="ap-ls">
            {row('paper', <PhoneIcon id="sys-photos" tone="Phone" size={30} />, 'Wallpaper', null, paper, () => setLayer('style'))}
            {row('lock', <PhoneIcon id="settings" tone="Settings" size={30} />, 'Show the lock screen', null, null, () => { setLayer(null); setGlance('on') })}
            {isNative() && isHome === false && row('home', <PhoneIcon id="aria" tone="Home" size={30} />, 'Make this my home screen', 'You can switch back in Android settings', null, () => void native('setHome'))}
          </div>
          {!isNative() && <div className="ap-sheet"><PushOptIn businessId={business.id} /></div>}
        </section>
      )}

      {layer === 'library' && (
        <section className="ap-layer" role="dialog" aria-label="All apps">
          <div className="ap-sh"><h1>Apps</h1><button type="button" className="ap-x" aria-label="Close" onClick={() => setLayer(null)}><X size={20} strokeWidth={2.4} aria-hidden="true" /></button></div>
          <label className="ap-in"><Search size={17} strokeWidth={2.4} aria-hidden="true" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search apps" autoComplete="off" enterKeyHint="search" /></label>
          {needle && <div className="ap-ls">{row('ask', <PhoneIcon id="aria" tone="Home" size={30} />, 'Ask Aria “' + q.trim() + '”', null, null, () => openApp({ href: '/dashboard/ask-aria?draft=' + encodeURIComponent(q.trim()) }))}</div>}
          {foundReal.length > 0 && <><h2>On this phone</h2><div className="ap-grid">{foundReal.map(t => <AppTile key={t.key} t={t} />)}</div></>}
          {AREAS.map(a => { const l = found.filter(x => areaOf(x.href) === a); return l.length > 0 && <div key={a}><h2>{a === 'Home' ? 'Aria' : a}</h2><div className="ap-ls">{l.map(x => { const k = known.get(x.href); return <LibraryRow key={x.href} t={{ key: x.href, label: k?.label ?? x.label, tone: a, icon: k?.id, run: el => openApp({ href: x.href }, el) }} onHold={hold} /> })}</div></div> })}
          {!found.length && !foundReal.length && <p className="ap-mu">No app by that name.</p>}
        </section>
      )}

      {layer === 'style' && (
        <section className="ap-layer sheet" role="dialog" aria-label="Wallpaper">
          {sheetTop('Wallpaper')}
          <div className="ap-wps">{(Object.keys(PAPERS) as Paper[]).map(w => <button type="button" key={w} aria-pressed={paper === w} onClick={() => savePaper(w)}><i data-paper={PAPERS[w]} />{w}</button>)}</div>
          <p className="ap-mu">Each one turns dark when your phone is in dark mode.</p>
          {(arr.hidden.length > 0 || arr.added.length > 0) && <div className="ap-ls">{row('reset', <PhoneIcon id="settings" tone="Settings" size={30} />, 'Put the icons back as they were', null, null, () => saveArr(EMPTY))}</div>}
        </section>
      )}

      {menu && (() => {
        const { t, at } = menu, h = root.current?.clientHeight ?? 800, w = root.current?.clientWidth ?? 390, left = Math.max(16, Math.min(at.left, w - 280)), below = at.top < h * 0.5
        const inLibrary = t.key.startsWith('/') && !homeTiles.some(x => x.app?.href === t.key)
        return (
          <div className="ap-menu" role="dialog" aria-label={t.label} /* closes on a new tap beside it, never on lifting the thumb that opened it */ onPointerDown={() => { menuTap.current = true }} onClick={e => { if (menuTap.current && e.target === e.currentTarget) setMenu(null) }}>
            <div className="ap-cm" style={below ? { left, top: at.top + 84 } : { left, bottom: h - at.top + 12 }}>
              <button type="button" autoFocus onClick={() => { setMenu(null); t.run() }}>Open {t.label}</button>
              {t.app?.quick?.map(x => <button type="button" key={x.href} onClick={() => { setMenu(null); openApp({ href: x.href }) }}>{x.label}</button>)}
              <hr />
              {inLibrary
                ? <button type="button" onClick={() => { const a = HOME_APPS.find(x => x.href === t.key); saveArr(a ? { ...arr, hidden: arr.hidden.filter(x => x !== a.id) } : { ...arr, added: [...arr.added, { href: t.key, label: t.label }] }); setMenu(null) }}>Add to home screen</button>
                : canHide(t) && <button type="button" className="bad" onClick={() => { saveArr(t.key.startsWith('added:') ? { ...arr, added: arr.added.filter(a => 'added:' + a.href !== t.key) } : { ...arr, hidden: [...arr.hidden, t.key] }); setMenu(null) }}>Remove from home screen</button>}
              <button type="button" onClick={() => setMenu(null)}>Cancel</button>
            </div>
            {!t.key.startsWith('/') && <span className="ap-lift" aria-hidden="true" style={{ left: at.left, top: at.top, width: at.width }}><span className="ap-ic"><PhoneIcon id={t.icon} tone={t.tone} /></span></span>}
          </div>
        )
      })()}

      {glance !== 'off' && (
        <section className="ap-glance" data-gone={glance === 'leaving'} aria-label="Lock screen" onPointerDown={down} onPointerUp={e => { const s = swipe(e); if (s === 'up' || (s === 'tap' && !(e.target as HTMLElement).closest('.ap-rnd'))) unlock() }}>
          <p>{now?.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' }) ?? ' '}</p>
          <time>{now ? clock(now) : ' '}</time>
          <p className="s">{business.name}{isOwner && today ? ', ' + dollars(today.sales) + ' so far' : ''}{asOf ? '. ' + asOf : ''}</p>
          <div className="ap-nt">
            {decisions.slice(0, 3).map(d => <div key={d.id}>{decisionIcon(d, 38)}<span><b>{d.title ?? 'Something needs you'}</b>{d.subtitle && <small>{d.subtitle}</small>}</span>{d.amount_cents != null && <em>{dollars(d.amount_cents / 100)}</em>}</div>)}
            {waiting > 3 && <p>{waiting - 3} more waiting</p>}
          </div>
          <div className="ap-ft">
            <button type="button" className="ap-rnd ap-gl" aria-label="Ask Aria" onClick={() => openApp({ href: '/owner/' + business.slug + '/aria' })}><PhoneIcon id="aria" tone="Home" size={30} /></button>
            <button type="button" onClick={e => { if (e.detail === 0) unlock() }}>Swipe up to open</button>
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

      {zoom && <div className="ap-open" style={{ background: zoom.color, left: zoom.l, top: zoom.t, width: zoom.w, height: zoom.h }} />}
      {open && <div className="ap-sheet"><DecisionSheet decision={open} business_id={business.id} onClose={() => setOpen(null)} onResolved={() => { setOpen(null); void load() }} /></div>}
    </div>
  )
}
