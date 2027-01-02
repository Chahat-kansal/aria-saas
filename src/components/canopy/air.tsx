'use client'
/** CANOPY-AIR-1 — the founder's final Canopy design (1 Jan 2027): light glass, a side menu, a greeting, round windows. Looks only: every button here does what it already did, and every figure is the shop's own. */
import { createContext, useContext, useId, useLayoutEffect, useRef, type ReactNode, type RefObject } from 'react'
import { BarChart3, Folder, Home as House, LayoutGrid, Mail, Paintbrush, Palette, Search, Settings, Sun, type LucideIcon } from 'lucide-react'
import type { ShiftView } from '@/lib/canopy/shift'
import { Glyph } from '@/components/owner-phone/icons'
import type { Area } from '@/components/dashboard/next/areas'
import { bring, type Needs } from '@/lib/aria-live/needs'
import Sales from './Sales'

/** Is one of the light glass looks on? */
export const Air = createContext(false)
/** Aria's mark. */
export function AMark({ size = 24 }: { size?: number }) {
  const id = 'a' + useId().replace(/\W/g, '')
  return <svg className="air-a" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id={id} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="var(--a1)" /><stop offset="1" stopColor="var(--a2)" /></linearGradient></defs>
    <path d="M1.9 20.6 9.5 4.5c1-2.1 4-2.1 5 0l7.6 16.1h-5.3L12 10.1 7.2 20.6z" fill={`url(#${id})`} stroke="none" /><path d="M9.3 20.3c1.3-3.2 4.1-3.2 5.4 0" fill="none" stroke={`url(#${id})`} strokeWidth="2.1" /></svg>
}
/** Shapes the phone has no icon for yet, drawn the same way: filled, on a 24 grid, `k` the tile's own colour for what is cut out. */
const MORE: Record<string, (k: string) => ReactNode> = {
  kitchen: () => <><path d="M7 12.8a4.3 4.3 0 0 1-.6-8.400 6 6 0 0 1 11.200 0 4.300 4.300 0 0 1-.6 8.400V17H7z" /><path opacity=".66" d="M7 18.300h10v1.700c0 .8-.6 1.400-1.400 1.400H8.400c-.8 0-1.400-.6-1.400-1.400z" /></>,
  shop: () => <><path d="M4.500 3h15l2 5.800a3.200 3.200 0 0 1-6.300.6 3.200 3.200 0 0 1-6.400 0 3.200 3.200 0 0 1-6.300-.6z" /><path opacity=".66" d="M4 13.300V20c0 .6.400 1 1 1h14c.6 0 1-.4 1-1v-6.700c-1.800.5-3.600 0-4.800-1.200a4.800 4.800 0 0 1-6.400 0c-1.200 1.200-3 1.700-4.800 1.200z" /></>,
  gift: k => <><path opacity=".72" d="M4 12.200h16V19c0 1.200-.9 2.100-2.100 2.100H6.100C4.900 21.100 4 20.200 4 19z" /><path d="M4.400 7.300h15.200c.9 0 1.600.7 1.600 1.600v1c0 .9-.7 1.600-1.600 1.600H4.400c-.9 0-1.600-.7-1.600-1.600v-1c0-.9.7-1.600 1.600-1.600z" /><path d="M12 7c-1-2.900-2.700-4.300-4.300-4.300C6.300 2.700 5.300 3.600 5.300 4.800 5.300 6.400 7.300 7 12 7zm0 0c1-2.900 2.700-4.300 4.300-4.300 1.400 0 2.400.9 2.400 2.100C18.700 6.400 16.700 7 12 7z" /><path d="M12 7.600v13" stroke={k} strokeWidth="1.700" /></>,
  truck: k => <><path d="M3.300 5.200h9.400c.9 0 1.600.7 1.600 1.600v9.700H1.700V6.800c0-.9.7-1.600 1.600-1.600z" /><path opacity=".7" d="M15.600 8.700h3c.5 0 1 .3 1.300.7l2 3c.2.300.3.600.3 1v3.100h-6.600z" /><circle cx="6.500" cy="17.500" r="2.500" stroke={k} strokeWidth="1.300" /><circle cx="17.600" cy="17.500" r="2.500" stroke={k} strokeWidth="1.300" /></>,
  folder: () => <><path opacity=".66" d="M2.800 7.200c0-1.400 1.100-2.500 2.500-2.500h3.600c.7 0 1.300.3 1.700.8l1.100 1.300h7c1.400 0 2.500 1.100 2.500 2.500v.9H2.800z" /><path d="M2.800 11.400h18.400v5.400c0 1.400-1.100 2.500-2.500 2.500H5.300c-1.400 0-2.500-1.100-2.500-2.500z" /></>,
  paint: k => <><path d="M12 2.700a9.300 9.300 0 1 0 0 18.600c1.500 0 2.200-1 1.800-2.200-.5-1.600.3-2.700 2-2.700h2.100a3.400 3.400 0 0 0 3.400-3.400c0-5.700-4.200-10.300-9.300-10.300z" /><g fill={k}><circle cx="7.300" cy="12.200" r="1.500" /><circle cx="10.300" cy="7.600" r="1.500" /><circle cx="15.600" cy="8.100" r="1.500" /></g></>,
  brush: () => <><path d="M20.700 3.300c.9.900.8 2.200-.1 3.200l-7.800 8.500-3.800-3.800 8.500-7.800c1-.9 2.300-1 3.200-.1z" /><path opacity=".68" d="M8 12.300l3.700 3.700c0 3-2 5.200-5.200 5.200-1.700 0-3.100-.6-3.800-1.500 1.500-.3 1.800-1.300 1.800-3.100 0-2.300 1.500-4 3.500-4.300z" /></>,
  puzzle: () => <><rect x="3.400" y="3.400" width="7.600" height="7.600" rx="2.200" /><rect x="13" y="3.400" width="7.600" height="7.600" rx="2.200" opacity=".66" /><rect x="3.400" y="13" width="7.600" height="7.600" rx="2.200" opacity=".66" /><rect x="13" y="13" width="7.600" height="7.600" rx="2.200" /></>,
  a: () => <path d="M1.900 20.600 9.500 4.500c1-2.100 4-2.100 5 0l7.600 16.100h-5.300L12 10.100 7.200 20.600z" />,
}
/** Colour means the part of the shop, as on the phone: stock is amber, money green, the till blue, the team indigo. `icon` is the name Canopy's app list uses, then the drawing it has on the phone. */
const TILES: Record<string, [Area, string]> = {
  today: ['Home', 'today'], aria: ['Home', 'a'], till: ['Till', 'till'], orders: ['Till', 'invoices'], calendar: ['Till', 'bookings'], kitchen: ['Till', 'kitchen'], gift: ['Till', 'gift'], chart: ['Money', 'reports'], coins: ['Money', 'money'], stock: ['Stock', 'stock'], truck: ['Stock', 'truck'], purchases: ['Stock', 'invoices'],
  people: ['Team', 'team'], heart: ['Customers', 'customers'], mail: ['Customers', 'messages'], star: ['Customers', 'reviews'], shop: ['Marketing', 'shop'], megaphone: ['Marketing', 'marketing'], paint: ['Marketing', 'paint'], folder: ['Home', 'folder'], leaf: ['Home', 'brush'], gear: ['Settings', 'settings'], puzzle: ['Home', 'puzzle'] }
/** The phone's pearl colours (phone.css, `data-design=pearl`). */
const TONE: Record<string, [string, string]> = { Home: ['#a98bff', '#6a45dd'], Till: ['#7fc3ff', '#2c74ee'], Stock: ['#ffd98a', '#eda032'], Customers: ['#ff9ba4', '#dd526c'], Team: ['#9fb0ff', '#4e62ea'], Money: ['#86e0a2', '#2fa45d'], Marketing: ['#c79bff', '#8446e0'], Settings: ['#c9c6d6', '#817c95'] }
export function Tile({ icon, s }: { icon: string; s: number }) {
  const [area, id] = TILES[icon] ?? TILES.puzzle, [a, b] = TONE[area]
  return <span className="air-tile" aria-hidden="true" style={{ width: s, height: s, borderRadius: '32%', background: `linear-gradient(${a}, ${b})`, ['--b-' + area as string]: b }}>{MORE[id] ? <svg className="ap-g" viewBox="0 0 24 24" width={s * 0.62} height={s * 0.62} fill="currentColor">{MORE[id](b)}</svg> : <Glyph id={id} tone={area} size={s * 0.62} />}</span>
}
export const useAir = () => useContext(Air)
/** Nothing on the desktop scrolls: what is taller than the room it has is drawn a little smaller until all of it fits (founder, 2 Jan 2027). A phone still scrolls. */
export function useFit(ref: RefObject<HTMLElement>, on = true, least = 0.6) {
  useLayoutEffect(() => {
    const e = ref.current; if (!e || !on) return
    const fit = () => { let z = 1; e.style.setProperty('zoom', '1'); if (window.innerWidth <= 900) return; for (let n = 0; n < 5 && z > least && e.scrollHeight > e.clientHeight + 1; n++) { z = Math.max(least, z * Math.min(0.97, (e.clientHeight / e.scrollHeight) ** 0.6)); e.style.setProperty('zoom', String(z)) } }
    fit(); window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit)
  })
}

const APP_ICON: Record<string, string> = { team: 'people', bookings: 'calendar', reviews: 'star', inbox: 'mail', money: 'coins' }
export interface AirHomeProps { v: ShiftView | null; now: Date; owner: string; needs: Needs; bare: boolean; onOpen: (app: string) => void; onAll: () => void; onFind: () => void; onHome: () => void }
export function AirHome({ v, now, owner, needs, bare, onOpen, onAll, onFind, onHome }: AirHomeProps) {
  const h = now.getHours(), name = owner.trim().split(/\s+/)[0] || v?.business.name || '', date = now.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })
  const side: Array<[string, LucideIcon, () => void]> = [['Home', House, onHome], ['Today', Sun, () => onOpen('today')], ['Apps', LayoutGrid, onFind], ['Inbox', Mail, () => onOpen('inbox')], ['Reports', BarChart3, () => onOpen('reports')], ['Files', Folder, () => onOpen('files')], ['Studio', Palette, () => onOpen('studio')], ['Look', Paintbrush, () => onOpen('look')], ['Settings', Settings, () => onOpen('settings')]]
  const shop = ([['people', 'People', 'team', 'people'], ['bookings', 'Bookings', 'bookings', 'calendar'], ['kitchen', 'Kitchen', 'kitchen', 'kitchen'], ['stock', 'Stock', 'stock', 'stock']] as const).flatMap(([id, title, app, icon]) => { const p = v?.parts.find(x => x.id === id); return p ? [{ id, title, app, icon, line: p.line, look: p.state === 'look' }] : [] })
  const box = useRef<HTMLDivElement>(null); useFit(box)
  const first = new Date(now); first.setDate(now.getDate() - ((now.getDay() + 6) % 7))
  return <div ref={box} className="os-home air-home">
    <nav className="air-side" aria-label="Menu">{side.map(([n, I, go], i) => <button key={n} aria-current={i === 0 && bare ? 'page' : undefined} onClick={go}><I size={20} strokeWidth={1.8} />{n}</button>)}</nav>
    <div className="air-main">
      <header><h1>{h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}{name && <>, <b>{name}</b></>}</h1></header>
      <div className="air-askrow"><i className="air-perch" aria-hidden="true" /><button className="air-ask" onClick={onFind}><AMark size={25} /><span>Ask Aria anything, or find an app</span><Search size={21} strokeWidth={1.9} /></button></div>
      {v && <div className="air-panels">
        <Sales v={v} onOpen={() => onOpen('today')} />
        <section className="os-needs" data-p aria-label="What needs you"><h2>{needs.count === null ? 'Looking over the shop…' : needs.count ? `${needs.count} ${needs.count === 1 ? 'thing needs' : 'things need'} you` : 'Nothing needs you right now'}</h2>
          {needs.areas.slice(0, 4).map(a => <button key={a.app} className="air-row" onClick={() => bring(a.first.id)}><Tile icon={APP_ICON[a.app] ?? a.app} s={40} /><span><b>{a.first.title}</b><span>{a.first.why}</span></span>{a.n > 1 && <em>+{a.n - 1}<i> {a.word}</i></em>}</button>)}
          {!!needs.count && <button className="air-go" onClick={onAll}>{needs.count === 1 ? 'Sort it out' : 'Go through them'}</button>}</section>
      </div>}
    </div>
    <div className="air-wid">
      <button className="os-card air-day" onClick={() => onOpen('bookings')} aria-label={`${date}. Open bookings`}><b>{date}</b>
        <span className="air-week">{[...Array(7)].map((_, i) => { const d = new Date(first); d.setDate(first.getDate() + i); return <i key={i} className={d.getDate() === now.getDate() ? 'on' : ''}><small>{'MTWTFSS'[i]}</small>{d.getDate()}</i> })}</span></button>
      {shop.length > 0 && <section className="os-card air-shop" aria-label="In the shop now"><h2>In the shop now</h2>{shop.map(p => <button key={p.id} className={'air-row' + (p.look ? ' hot' : '')} onClick={() => onOpen(p.app)}><Tile icon={p.icon} s={40} /><span><b>{p.title}</b><span>{p.line}</span></span></button>)}</section>}
    </div>
  </div>
}
