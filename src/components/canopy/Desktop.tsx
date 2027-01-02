'use client'
import './canopy.css'
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import dynamic from 'next/dynamic'
import { APPS, ARIA, DOCK, appsFor, pageApp, search, type CanopyApp } from '@/lib/canopy/apps'
import { drawn, edgeFill, front, isPage, NARROW, readSaved, step, type Act, type Area, type Fill, type Win } from '@/lib/canopy/windows'
import { inkOf, LOOK, readLook, THEMES, themeOf, tooSlow, type Look } from '@/lib/canopy/themes'
import { arrangeFor, keepWay, placesOf, readWays, WAYS, type Way } from '@/lib/canopy/ways'
import { BRING, useNeeds } from '@/lib/aria-live/needs'
import { useReader } from '@/lib/query/use-read'
import AriaFace from '@/components/aria-live/AriaFace'
import AriaOnScreen from '@/components/aria-live/AriaOnScreen'
import Assistant from '@/components/aria-live/Assistant'
import Aria from './Aria'
import Frame from './Frame'
import Home, { Sketch } from './Home'
import { Air, AirHome, AMark, Tile, useAir, useFit } from './air'
import Ways from './Ways'
import Lock, { type Entry, type People } from './Lock'
import { Today } from './Today'
import { MIRROR, readMirror, useMirror, type MirrorSet } from './use-mirror'
import { useShift } from './use-shift'

const Shop = dynamic(() => import('@/components/venue/VenueView3D'), { ssr: false })
const keep = { get: (k: string) => { try { return localStorage.getItem('canopy.' + k) } catch { return null } }, set: (k: string, v: string) => { try { localStorage.setItem('canopy.' + k, v) } catch { /* private window: it just isn't remembered */ } } }
/** What the desktop app adds: leaving Canopy. In a browser there is nothing to leave. */
const shell = () => (typeof window === 'undefined' ? undefined : (window as unknown as { canopyAPI?: { exitApp?: () => Promise<unknown>; earlierDesktop?: () => Promise<unknown> } }).canopyAPI)
const readApps = (raw: string | null): CanopyApp[] => { try { return (JSON.parse(raw ?? '[]') as CanopyApp[]).filter(a => isPage(a?.route) && typeof a.name === 'string').slice(0, 40).map(a => pageApp(a.route!, a.name)) } catch { return [] } }
const ago = (iso: string, now: Date) => { const m = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 60000)); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m` }
const Icon = ({ a, s = 52 }: { a: CanopyApp; s?: number }) => useAir() ? <Tile icon={a.id === 'purchases' ? 'purchases' : a.icon || 'aria'} s={s} /> : a.icon ? <img src={`/canopy/icons/${a.icon}.webp`} alt="" width={s} height={s} draggable={false} /> : <i className="os-orb" style={{ width: s, height: s }} />

export default function Desktop() {
  const d = useShift(), read = useReader(), root = useRef<HTMLDivElement>(null), desk = useRef<HTMLDivElement>(null)
  const [area, setArea] = useState<Area>({ w: 1200, h: 640 }), areaNow = useRef(area); areaNow.current = area
  const [wins, act] = useReducer((w: Win[], x: Act) => step(w, x, areaNow.current), [])
  const [booted, setBooted] = useState(false), [gate, setGate] = useState<'welcome' | 'locked' | null>('welcome'), [who, setWho] = useState<Entry>({ scope: 'owner', name: '' })
  const [now, setNow] = useState(() => new Date()), [people, setPeople] = useState<People | null>(null), [online, setOnline] = useState(true)
  const [look, setLook] = useState<Look>(LOOK), [slow, setSlow] = useState(false), [dock, setDock] = useState(DOCK), [kept, setKept] = useState<CanopyApp[]>([])
  const [all, setAll] = useState(false), [arrange, setArrange] = useState(false), [q, setQ] = useState(''), [aria, setAria] = useState(false), [menus, setMenus] = useState<Record<string, boolean>>({})
  const [drag, setDrag] = useState<{ id: string; hint: Fill } | null>(null)
  const [mirror, setMirror] = useState<MirrorSet>(MIRROR), watched = useMirror(mirror, gate, booted && !!d.v)
  const [own, setOwn] = useState<Way[]>([]), [way, setWay] = useState<{ id: string; at: string } | null>(null), [naming, setNaming] = useState<string | null>(null), needs = useNeeds(), dockEl = useRef<HTMLElement>(null), allEl = useRef<HTMLDivElement>(null), [low, setLow] = useState(false), [peek, setPeek] = useState(false)
  const staff = who.scope === 'staff', industry = d.v?.business.industry ?? null
  const apps = useMemo(() => appsFor(industry, staff, kept), [industry, staff, kept])
  const find = useCallback((id: string) => [...APPS, ARIA, ...kept].find(a => a.id === id) ?? (id.startsWith('page:') ? pageApp(id.slice(5), 'Aria') : undefined), [kept])

  // ── Start: what this computer remembers, then the size of the desktop, then whether it can keep up ──
  useEffect(() => {
    const k = readApps(keep.get('apps')); setKept(k); setLook(readLook(keep.get('look'))); setMirror(readMirror(keep.get('mirror'))); setOwn(readWays(keep.get('ways')))
    try { const s = JSON.parse(keep.get('dock') ?? 'null') as string[] | null; if (Array.isArray(s)) setDock(s.filter(x => typeof x === 'string').slice(0, 12)) } catch { /* the usual dock */ }
    act({ do: 'restore', wins: readSaved(keep.get('windows'), a => a.startsWith('page:') || [...APPS, ARIA].some(x => x.id === a)).map(w => ({ ...w, min: APPS.find(a => a.id === w.app)?.min, route: w.app === 'orders' && w.route?.startsWith('/pos/orders') ? '/pos/online-orders' : w.route /* until 1 Jan 2027 Orders opened the purchase orders */ })) })
    if (keep.get('locked') === '1') setGate('locked')
    setBooted(true); setOnline(navigator.onLine)
    const net = () => setOnline(navigator.onLine), t = setInterval(() => setNow(new Date()), 5000)
    window.addEventListener('online', net); window.addEventListener('offline', net)
    return () => { clearInterval(t); window.removeEventListener('online', net); window.removeEventListener('offline', net) }
  }, [])
  useEffect(() => { const e = desk.current; if (!e) return; const o = new ResizeObserver(() => { const was = areaNow.current, is = { w: e.clientWidth, h: e.clientHeight }; if (!is.w || (was.w === is.w && was.h === is.h)) return; areaNow.current = is; setArea(is); if (was.w >= NARROW && is.w >= NARROW) act({ do: 'refit', was }) }); o.observe(e); return () => o.disconnect() }, [])
  const [slim, setSlim] = useState(false) // a phone: whatever is open has the whole screen, so Aria waits behind her button
  useEffect(() => { const m = matchMedia('(max-width:719px)'), f = () => setSlim(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  useEffect(() => { const m = matchMedia('(max-height:720px)'), f = () => setLow(m.matches); f(); m.addEventListener('change', f); return () => m.removeEventListener('change', f) }, [])
  useEffect(() => { if (booted && !staff) keep.set('windows', JSON.stringify(wins)) }, [wins, booted, staff])
  useEffect(() => { read<People>('/api/canopy/people').then(setPeople, () => setPeople(null)) }, [read])
  // An open day goes straight to the desktop; only a closed shop stops at the first screen.
  const passed = useRef(false)
  useEffect(() => { if (!d.v || passed.current) return; passed.current = true; if (d.v.phase === 'running') setGate(g => (g === 'welcome' ? null : g)) }, [d.v])
  useEffect(() => {
    if (look.effects !== 'auto' || gate || !booted) return
    let n = 0, last = 0, id = 0; const gaps: number[] = []
    const tick = (t: number) => { if (last && !document.hidden) gaps.push(t - last); last = t; if (++n < 90) id = requestAnimationFrame(tick); else setSlow(tooSlow(gaps.slice(15))) }
    const wait = setTimeout(() => { id = requestAnimationFrame(tick) }, 2500)
    return () => { clearTimeout(wait); cancelAnimationFrame(id) }
  }, [look.effects, gate, booted])

  // ── Opening things ──
  const launch = useCallback((a: CanopyApp, route?: string) => { setPeek(false); act({ do: 'open', win: { id: a.id, app: a.id, title: a.name, route: route ?? a.route, w: a.w, h: a.h, min: a.min } }); setAll(false); setQ(''); setArrange(false) }, [])
  const openPage = useCallback((route: string, name: string) => {
    if (!isPage(route)) return
    const own = APPS.find(a => a.route === route.split('?')[0])
    setAria(false); launch(own ?? pageApp(route, name), route)
  }, [launch])
  const lock = () => { keep.set('locked', '1'); setAll(false); setAria(false); setGate('locked') }
  function enter(e: Entry | null) {
    keep.set('locked', '0')
    if (e) { setWho(e); if (e.scope === 'staff') { act({ do: 'closeAll' }); const till = APPS.find(a => a.id === 'till')!; act({ do: 'open', win: { ...till, app: 'till', title: till.name } }) } else if (staff) act({ do: 'restore', wins: readSaved(keep.get('windows'), () => true) }) }
    setGate(null)
  }
  // ── Ways of working ──
  const ways = useMemo(() => [...WAYS, ...own], [own]), using = way && way.at === placesOf(wins) ? way.id : null
  const go = (w: Way) => { const x = arrangeFor(w, industry, kept), next = step(wins, x, areaNow.current); act(x); setWay({ id: w.id, at: placesOf(next) }); setAll(false); setAria(false); setNaming(null) }
  const saveOwn = (l: Way[]) => { setOwn(l); keep.set('ways', JSON.stringify(l)) }
  const keepThis = (name: string) => { const n = name.trim().slice(0, 24); if (!n) return; const w = keepWay(n, wins, area, x => drawn(x, area, wins)); saveOwn([...own.filter(o => o.id !== w.id), w].slice(-6)); setWay({ id: w.id, at: placesOf(wins) }); setNaming(null) }
  const showing = wins.filter(w => !w.hidden).length
  // Aria brings a find on the bare desktop, so what was asked for from the list is never under a window.
  useEffect(() => { const f = () => setAria(false); window.addEventListener(BRING, f); return () => window.removeEventListener(BRING, f) }, [])
  // The corner beside the dock is hers: how wide it is depends on how much is in the dock.
  useEffect(() => { const e = dockEl.current, r = root.current; if (!e || !r) return; const o = new ResizeObserver(() => r.style.setProperty('--side', `${Math.max(0, (window.innerWidth - e.offsetWidth) / 2)}px`)); o.observe(e); o.observe(r); return () => o.disconnect() }, [])
  const findNow = useCallback(() => { setAria(false); setAll(true) }, [])
  useEffect(() => { const f = (e: KeyboardEvent) => { if (gate) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); findNow() } else if (e.key === 'Escape') { setAll(false); setAria(false); setArrange(false) } }; window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f) }, [gate, findNow])

  const change = (l: Partial<Look>) => setLook(o => { const n = { ...o, ...l }; keep.set('look', JSON.stringify(n)); return n })
  const pin = (id: string) => setDock(o => { const n = o.includes(id) ? o.filter(x => x !== id) : [...o, id].slice(-12); keep.set('dock', JSON.stringify(n)); return n })
  const keepApp = (a: CanopyApp, on: boolean) => { setKept(o => { const n = on ? [...o.filter(x => x.id !== a.id), a] : o.filter(x => x.id !== a.id); keep.set('apps', JSON.stringify(n)); return n }); if (!on && dock.includes(a.id)) pin(a.id) }

  const theme = themeOf(look.theme), light = look.effects === 'light' || (look.effects === 'auto' && slow), dockAt = look.dock === 'theme' ? theme.dock : look.dock, active = front(wins)
  const awake = d.v ? d.v.phase === 'running' : false
  const docked = [...(staff ? apps : dock.map(find).filter((a): a is CanopyApp => !!a && (a.group === 'Yours' || !a.fits || a.fits(industry)))), ...wins.filter(w => !staff && !dock.includes(w.app)).map(w => find(w.app) ?? pageApp(w.route ?? '', w.title)).map((a, i) => ({ ...a, name: wins.filter(w => !dock.includes(w.app))[i]?.title ?? a.name }))]
  const half = staff ? docked.length : Math.ceil(docked.length / 2)
  const dockButton = (a: CanopyApp) => { const w = wins.find(x => x.id === a.id), on = !!w && !w.hidden, waiting = theme.air && !staff ? needs.areas.find(x => x.app === a.id)?.n ?? 0 : 0; return <button key={a.id} data-app={a.id} className={on && active?.id === a.id ? 'front' : ''} aria-label={a.name} onClick={() => { setAria(false); if (w && on && active?.id === a.id && !all) act({ do: 'hide', id: a.id }); else launch(a, w?.route ?? undefined) }}><Icon a={a} /><span>{a.name}</span>{waiting > 0 && <em className="air-n" aria-hidden="true">{waiting}</em>}{w && <i />}</button> }
  /** Windows grow out of their dock icon and go back to it. */
  const home = (id: string) => { const b = root.current?.querySelector(`.os-dock [data-app="${CSS.escape(id)}"]`)?.getBoundingClientRect(), k = desk.current?.getBoundingClientRect(); return b && k ? { x: b.left + b.width / 2 - k.left, y: b.top + b.height / 2 - k.top } : { x: area.w / 2, y: area.h } }

  // ── Moving and sizing: the pointer is captured by the handle, and pages underneath are held still ──
  function grab(e: React.PointerEvent<HTMLElement>, w: Win, side: '' | 'e' | 's' | 'se' | 'w') {
    if (e.button || area.w < NARROW || (e.target as Element).closest('button')) return
    const box = drawn(w, area, wins), k = desk.current!.getBoundingClientRect(), sx = e.clientX, sy = e.clientY, el = e.currentTarget; let moved = false, hint: Fill = null
    act({ do: 'focus', id: w.id }); el.setPointerCapture(e.pointerId)
    const go = (m: PointerEvent) => {
      const dx = m.clientX - sx, dy = m.clientY - sy
      if (!moved && Math.hypot(dx, dy) < 5) return
      moved = true
      if (side) act({ do: 'size', id: w.id, box: { x: side === 'w' ? Math.min(box.x + dx, box.x + box.w - 340) : box.x, y: box.y, w: side === 's' ? box.w : side === 'w' ? box.w - dx : box.w + dx, h: side === 'e' || side === 'w' ? box.h : box.h + dy } })
      else { // a filled window shrinks back to its own size under the pointer
        const x = w.fill ? m.clientX - k.left - w.w * ((sx - k.left - box.x) / box.w) : box.x + dx
        act({ do: 'move', id: w.id, x, y: Math.max(0, box.y + dy) }); hint = edgeFill(m.clientX - k.left, m.clientY - k.top, area)
      }
      setDrag({ id: w.id, hint })
    }
    const end = () => { el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end); if (moved && hint) act({ do: 'fill', id: w.id, fill: hint }); setDrag(null) }
    el.addEventListener('pointermove', go); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end)
  }

  // ── The dock grows under the pointer, most where it points. Set on the buttons themselves: nothing is drawn again. Not with a finger, and not when less movement was asked for. ──
  const still = useRef(false); still.current = light || !theme.air || dockAt === 'left'
  const swell = (x: number | null) => { const e = dockEl.current; if (!e) return; const l = [...e.children] as HTMLElement[]; if (x === null || still.current || matchMedia('(prefers-reduced-motion:reduce)').matches) { l.forEach(b => { if (b.style.transform) b.style.transform = '' }); return }
    const at = l.map(b => b.offsetLeft + b.offsetWidth / 2), r = e.getBoundingClientRect().left + e.clientLeft, far = Math.max(48, l[0].offsetWidth); l.forEach((b, i) => { const k = Math.exp(-((x - r - at[i]) ** 2) / (2 * far * far)); b.style.transform = k < 0.02 ? '' : `translateY(${(-9 * k).toFixed(1)}px) scale(${(1 + 0.24 * k).toFixed(3)})` }) }
  const shown = search(q, apps, staff), groups = (['Sell', 'Run', 'You', 'Yours'] as const).map(g => ({ g, l: shown.filter(a => a.group === g) })).filter(x => x.l.length)
  const findApp = (name: string) => { const a = search(name, apps, staff)[0]; return a ? { name: a.name, at: root.current?.querySelector<HTMLElement>(`.os-dock [data-app="${CSS.escape(a.id)}"]`) ?? null, run: () => launch(a) } : null }
  /** What she may stand on besides her own corner. Never a window: she would stand on its buttons. */
  const ledges = () => [...(root.current?.querySelectorAll<HTMLElement>('.os-needs') ?? [])]
  /** On the home screen she sits on the search bar, where nothing is covered. */
  const perch = useCallback(() => root.current?.querySelector<HTMLElement>('.air-perch') ?? null, [])
  const vines = aria ? wins.filter(w => !w.hidden).sort((a, b) => b.z - a.z).slice(0, 3).map(w => drawn(w, area, wins)) : []
  // A page that fills a low screen gets the dock's room too. The dock waits under the bottom edge: point there, or tap the handle.
  const tall = low && dockAt === 'bottom' && area.w >= NARROW && !gate && !!active?.fill && active.fill === 'full', tuck = tall && !peek && !aria && !all
  useFit(allEl, all && !arrange)
  const air = !!theme.air, homeUnder = air && !staff && !gate && !all && (showing === 0 || (showing === 1 && !active?.fill)) // one window floats over the desktop, as drawn; two or more have it to themselves
  return <Air.Provider value={air}><div ref={root} className="os" data-air={air || undefined} data-theme-id={theme.id} data-dock={dockAt} data-light={light || undefined} data-big={look.big || undefined} data-gate={gate ?? undefined} data-awake={awake || undefined} data-drag={drag ? '' : undefined} data-tall={tall || undefined} data-tuck={tuck || undefined} style={{ ...theme.vars, '--soft': `url(${theme.soft})` } as React.CSSProperties}>
    <div className="os-art" style={{ backgroundImage: `url(${theme.art})` }} aria-hidden="true">{!light && theme.id === 'forest' && [...Array(14)].map((_, i) => <i key={i} style={{ left: `${(i * 37 + 11) % 97}%`, top: `${(i * 53 + 17) % 91}%`, animationDelay: `${-i * 1.7}s`, animationDuration: `${7 + (i % 5) * 2}s` }} />)}</div>

    <header className="os-bar">
      <button onClick={() => launch(find('today')!)} disabled={staff}>{air && <AMark size={22} />}<b>{d.v?.business.name ?? 'Canopy'}</b>{d.v?.phase === 'running' && d.v.shift ? <span><i />Open {ago(d.v.shift.opened_at, now)}</span> : d.v && <span>Closed</span>}</button>
      {air && !staff && <Ways ways={ways} using={using} canKeep={showing > 1 && !using} naming={naming} setNaming={setNaming} onWay={go} onKeep={keepThis} onForget={id => saveOwn(own.filter(o => o.id !== id))} />}
      {!air && !staff && <div className="os-way" role="group" aria-label="Ways of working">{ways.map(w => <button key={w.id} aria-pressed={using === w.id} title={w.say} onClick={() => go(w)}><Sketch w={w} />{w.name}</button>)}
        {using?.startsWith('own:') ? <button className="os-way-q" onClick={() => saveOwn(own.filter(o => o.id !== using))}>Forget this layout</button> : showing > 1 && !using && (naming === null ? <button className="os-way-q" onClick={() => setNaming('')}>Keep this layout</button>
          : <form onSubmit={e => { e.preventDefault(); keepThis(naming) }}><input autoFocus value={naming} maxLength={24} placeholder="Name it" aria-label="Name this layout" onChange={e => setNaming(e.target.value)} onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setNaming(null) } }} /><button disabled={!naming.trim()}>Keep</button></form>)}</div>}
      <div>{watched && <span className="os-eye" role="status"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M2 10s3-5 8-5 8 5 8 5-3 5-8 5-8-5-8-5z" /><circle cx="10" cy="10" r="2.2" /></svg>{watched === 'using' ? 'Owner is using this computer' : 'Owner is watching'}</span>}{!online && <span className="os-warn">No internet</span>}{staff && <span>{who.name}</span>}
        <button onClick={() => act({ do: 'tile' })} aria-label="Arrange windows side by side" title="Side by side"><svg viewBox="0 0 20 20"><path d="M3 4h8v12H3zM13 4h4v5h-4zM13 11h4v5h-4z" /></svg></button>
        <button onClick={() => act({ do: 'hideAll' })} aria-label="Show the desktop" title="Desktop"><svg viewBox="0 0 20 20"><path d="M3 4h14v10H3zM7 17h6" /></svg></button>
        <button onClick={lock} aria-label="Lock" title="Lock"><svg viewBox="0 0 20 20"><path d="M5 9h10v7H5zM7 9V6.5a3 3 0 0 1 6 0V9" /></svg></button>
        {!(homeUnder && !showing) && <span>{now.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}</span>}<time>{now.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}</time></div>
    </header>

    <div ref={desk} className="os-desk">
      {vines.length > 0 && <svg className="os-vines" aria-hidden="true" width={area.w} height={area.h}><defs><linearGradient id="os-vine" x1="0" y1="1" x2="0" y2="0"><stop offset="0" stopColor="var(--c-hot)" /><stop offset="1" stopColor="var(--c-orb2)" /></linearGradient></defs>
        {vines.flatMap((b, i) => { const o = dockAt === 'left' ? { x: 0, y: area.h * 0.5 } : { x: area.w / 2, y: area.h }, tx = Math.max(b.x + 24, Math.min(b.x + b.w - 24, o.x + (i - 1) * 160)), ty = b.y + b.h; return [0, 1, 2].map(j => <path key={`${i}-${j}`} style={{ animationDelay: `${i * 90 + j * 70}ms` }} d={`M ${o.x} ${o.y} C ${o.x + (tx - o.x) * 0.2 + (j - 1) * 50} ${o.y - 70}, ${tx + (j - 1) * 60} ${ty + 90}, ${tx + (j - 1) * 34} ${ty}`} />) })}</svg>}
      {wins.map(w => { const a = find(w.app), b = drawn(w, area, wins), h = home(w.id), whole = b.w === area.w && b.h === area.h; return <section key={w.id} role="dialog" aria-label={w.title} aria-hidden={w.hidden || undefined} onPointerDownCapture={() => act({ do: 'focus', id: w.id })}
        className={'os-win' + (active?.id === w.id ? ' front' : '') + (w.hidden ? ' away' : '') + (whole ? ' whole' : '') + (aria && !w.hidden ? ' lit' : '') + (drag?.id === w.id ? ' held' : '')}
        style={{ left: b.x, top: b.y, width: b.w, height: b.h, zIndex: w.z, '--hx': `${h.x - b.x}px`, '--hy': `${h.y - b.y}px`, '--bx': `${-b.x}px`, '--by': `${-b.y}px` } as React.CSSProperties}>
        <header onPointerDown={e => grab(e, w, '')} onDoubleClick={() => act({ do: 'fill', id: w.id, fill: w.fill === 'full' ? null : 'full' })}>
          {a && <Icon a={a} s={24} />}<h2>{w.title}</h2>
          {w.app === 'till' && !staff && <button className="os-named" onClick={() => launch(find('till-look')!)}>Till design</button>}
          {w.route && !staff && <button className={menus[w.id] ? 'on' : ''} aria-pressed={!!menus[w.id]} aria-label="This app’s own menu" title="Menu" onClick={() => setMenus(m => ({ ...m, [w.id]: !m[w.id] }))}><svg viewBox="0 0 20 20"><path d="M4 6h12M4 10h12M4 14h8" /></svg></button>}
          <button aria-label="Hide" title="Hide" onClick={() => act({ do: 'hide', id: w.id })}><svg viewBox="0 0 20 20"><path d="M5 14h10" /></svg></button>
          <button className="os-wide" aria-label={w.fill === 'full' ? 'Smaller' : 'Fill the screen'} title={w.fill === 'full' ? 'Smaller' : 'Fill'} onClick={() => act({ do: 'fill', id: w.id, fill: w.fill === 'full' ? null : 'full' })}><svg viewBox="0 0 20 20"><path d={w.fill === 'full' ? 'M8 4v4H4M12 16v-4h4' : 'M12 4h4v4M8 16H4v-4'} /></svg></button>
          <button aria-label={`Close ${w.title}`} title="Close" onClick={() => act({ do: 'close', id: w.id })}><svg viewBox="0 0 20 20"><path d="M5.5 5.5l9 9M14.5 5.5l-9 9" /></svg></button>
        </header>
        <div className="os-body">{w.app === 'today' ? <Today d={d} onOpen={openPage} needs={staff ? null : needs.count} onNeeds={() => setAria(true)} />
          : w.app === 'look' ? <LookApp look={look} change={change} light={light} mirror={mirror} onMirror={m => { setMirror(m); keep.set('mirror', JSON.stringify(m)) }} />
          : w.app === 'shop' ? (d.v ? <Shop businessId={d.v.business.id} background={theme.tone === 'dark' ? '#121930' : undefined} /> : null)
          : w.route ? <Frame key={w.route} route={w.route} title={w.title} menu={!!menus[w.id]} held={!!drag} light={theme.air ? inkOf(theme) : null} scale={low && area.w >= NARROW ? 0.86 : 1} onFocus={() => { act({ do: 'focus', id: w.id }); setAria(false); setPeek(false) }} onFind={findNow} onOpen={openPage} /> : null}</div>
        {!whole && (['w', 'e', 's', 'se'] as const).map(s => <i key={s} className={'os-size ' + s} onPointerDown={e => grab(e, w, s)} />)}
      </section> })}
      {drag?.hint && <div className={'os-hint ' + drag.hint} />}
      {staff && !gate && !all && !wins.some(w => !w.hidden) && <div className="os-clock"><p>{now.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?[ap]m/i, '')}</p>{d.v?.phase === 'running' && d.v.sales ? <span>{`$${d.v.sales.total.toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} so far today`}</span> : null}</div>}
      {homeUnder && <AirHome v={d.v} now={now} owner={people?.owner ?? ''} needs={needs} bare={!showing} onOpen={id => { const a = find(id); if (a) launch(a) }} onAll={() => setAria(true)} onFind={findNow} onHome={() => { if (showing) act({ do: 'hideAll' }) }} />}
      {!air && !staff && !gate && !all && !showing && <Home v={d.v} now={now} needs={needs} ways={ways} onWay={go} onOpen={id => { const a = find(id); if (a) launch(a) }} onAll={() => setAria(true)} />}
    </div>

    {all && <div ref={allEl} className="os-all" role="dialog" aria-label="All apps" onClick={e => { if (e.target === e.currentTarget) { setAll(false); setArrange(false) } }}>
      <form onSubmit={e => { e.preventDefault(); if (shown[0]) launch(shown[0]); else if (q.trim() && !staff) { launch(ARIA, `/dashboard/ask-aria?q=${encodeURIComponent(q.trim())}`) } }}><input autoFocus value={q} onChange={e => setQ(e.target.value)} placeholder="Find or ask anything" aria-label="Find or ask anything" />{!staff && <button type="button" className="os-btn" aria-pressed={arrange} onClick={() => setArrange(x => !x)}>{arrange ? 'Done' : 'Arrange'}</button>}</form>
      {arrange && <p className="os-tip">Tap an app to put it in the dock or take it out.</p>}
      {groups.map(({ g, l }) => <section key={g}><h2>{g}</h2><div>{l.map(a => { const mine = kept.some(k => k.id === a.id), page = a.id.startsWith('page:'); return <div key={a.id} className="os-app"><button onClick={() => (arrange ? pin(a.id) : launch(a))} aria-pressed={arrange ? dock.includes(a.id) : undefined}><Icon a={a} s={72} /><span>{a.name}</span>{arrange && dock.includes(a.id) && <i>In dock</i>}</button>{page && !staff && (mine ? arrange && <button className="os-link" onClick={() => keepApp(a, false)}>Remove</button> : <button className="os-link" onClick={() => keepApp(a, true)}>Keep as an app</button>)}</div> })}</div></section>)}
      {!groups.length && !staff && <button className="os-btn os-hot" onClick={() => launch(ARIA, `/dashboard/ask-aria?q=${encodeURIComponent(q.trim())}`)}>Ask Aria: {q}</button>}
      {!groups.length && staff && <p className="os-tip">Nothing by that name.</p>}
      {shell()?.exitApp && !staff && !q && <button className="os-link os-exit" onClick={() => { if (window.confirm('Leave Canopy? The shop stays as it is.')) void shell()?.exitApp?.() }}>Leave Canopy</button>}
    </div>}

    {/* ARIA-LIVE-1 — Aria lives on this desktop: she stands on the dock and the windows, opens apps by name, works while the owner does. Staff and the lock screen never see her, and she keeps to her button while the Till is in front: nothing stands between a hand and a sale. */}
    {!gate && !staff && d.v?.business.id ? <Assistant businessId={d.v.business.id} where="canopy" quiet={look.effects === 'light'} away={active?.app === 'till' || (slim && (showing > 0 || all))} open={aria} onOpenChange={setAria} onOpen={openPage} findApp={findApp} ledges={ledges} perch={air && !showing && !all ? perch : undefined} />
      : aria && !gate && <Aria businessId={null} onClose={() => setAria(false)} onOpen={openPage} onAsk={t => { setAria(false); launch(ARIA, `/dashboard/ask-aria?q=${encodeURIComponent(t)}`) }} />}

    {tall && <button className="os-edge" aria-label="Show the dock" onPointerEnter={e => { if (e.pointerType === 'mouse') setPeek(true) }} onClick={() => setPeek(true)}><i /></button>}
    <nav ref={dockEl} className="os-dock" aria-label="Dock" onPointerMove={e => { if (e.pointerType === 'mouse') swell(e.clientX) }} onPointerLeave={e => { swell(null); if (e.pointerType === 'mouse') setPeek(false) }} onFocus={e => { if (e.target.matches(':focus-visible')) setPeek(true) }}>{docked.slice(0, half).map(dockButton)}
      {!staff && <button className={'os-orb-btn' + (aria ? ' on' : '')} aria-label="Aria" aria-expanded={aria} onClick={() => { setAll(false); setAria(x => !x) }}>{air ? <Tile icon="aria" s={52} /> : <><i className="os-orb" /><AriaFace className="os-face" /></>}<span>Aria</span></button>}
      {docked.slice(half).map(dockButton)}
      <button aria-label="All apps" aria-expanded={all} onClick={() => { setAria(false); setAll(x => !x); setQ('') }}><svg className="os-grid" viewBox="0 0 24 24">{[5, 12, 19].flatMap(y => [5, 12, 19].map(x => <circle key={`${x}${y}`} cx={x} cy={y} r="2.1" />))}</svg><span>All apps</span></button>
    </nav>

    {gate && <Lock mode={gate} d={d} people={people} now={now} onIn={enter} />}
  </div></Air.Provider>
}

function LookApp({ look, change, light, mirror, onMirror }: { look: Look; change: (l: Partial<Look>) => void; light: boolean; mirror: MirrorSet; onMirror: (m: MirrorSet) => void }) {
  const pick = <K extends keyof Look>(k: K, o: Array<[Look[K], string]>) => <div className="os-pick" role="group">{o.map(([v, n]) => <button key={String(v)} aria-pressed={look[k] === v} onClick={() => change({ [k]: v } as Partial<Look>)}>{n}</button>)}</div>
  return <div className="cn-pad os-look"><h3>Theme</h3><div className="os-themes">{THEMES.map(t => <button key={t.id} aria-pressed={look.theme === t.id} onClick={() => change({ theme: t.id })}><span style={{ backgroundImage: `url(${t.art})` }} />{t.name}</button>)}</div>
    <h3>Dock</h3>{pick('dock', [['theme', 'As the theme has it'], ['bottom', 'Bottom'], ['left', 'Left']])}
    <h3>Size</h3>{pick('big', [[false, 'Normal'], [true, 'Bigger, for touch']])}
    <h3>Movement and glow</h3>{pick('effects', [['auto', 'Let Canopy choose'], ['full', 'Everything'], ['light', 'Less, for a slower computer']])}{look.effects === 'auto' && <p>{light ? 'This computer runs smoother with less, so some of it is off.' : 'Everything is on.'}</p>}
    <div className="os-who"><AriaOnScreen /></div>
    <h3>Let the owner watch</h3><div className="os-pick" role="group">{([[true, 'On'], [false, 'Off']] as const).map(([v, n]) => <button key={n} aria-pressed={mirror.on === v} onClick={() => onMirror({ ...mirror, on: v })}>{n}</button>)}</div>
    <p>The owner can see this screen from anywhere on ariaos.site, under Watch the shop. This computer says so while they do. Tell your staff first: some states ask for written notice.</p>
    {mirror.on && <><h3>Let the owner use it from there too</h3><div className="os-pick" role="group" aria-label="Let the owner use it">{([[true, 'Yes'], [false, 'No, only watch']] as const).map(([v, n]) => <button key={n} aria-pressed={mirror.use === v} onClick={() => onMirror({ ...mirror, use: v })}>{n}</button>)}</div></>}
    {mirror.on && <label className="os-called">This computer’s name<input defaultValue={mirror.name} maxLength={40} onBlur={e => onMirror({ ...mirror, name: e.target.value.trim() || MIRROR.name })} /></label>}
    {shell()?.earlierDesktop && <button className="os-link" onClick={() => void shell()?.earlierDesktop?.()}>Use the earlier desktop until Canopy restarts</button>}</div>
}
