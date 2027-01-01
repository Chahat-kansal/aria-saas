'use client'
/** CANOPY-AIR-1 — the founder's final Canopy design (1 Jan 2027): light glass, a side menu, a greeting, round windows. Looks only: every button here does what it already did, and every figure is the shop's own. */
import { createContext, useContext, useId, useLayoutEffect, useRef, type RefObject } from 'react'
import { BarChart3, CalendarDays, ChefHat, ClipboardList, Coins, Folder, Gift, Heart, Home as House, LayoutGrid, Lock as Padlock, Mail, Megaphone, Package, Paintbrush, Palette, Puzzle, ScanBarcode, Search, Settings, ShoppingBag, Star, Store, Sun, Truck, Users, type LucideIcon } from 'lucide-react'
import type { ShiftView } from '@/lib/canopy/shift'
import { againstUsual, type Way } from '@/lib/canopy/ways'
import { bring, type Needs } from '@/lib/aria-live/needs'
import { Sketch } from './Home'
import { Land } from './Today'
import { money } from './use-shift'

/** Is one of the light glass looks on? */
export const Air = createContext(false)
/** Aria's mark. */
export function AMark({ size = 24 }: { size?: number }) {
  const id = 'a' + useId().replace(/\W/g, '')
  return <svg className="air-a" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id={id} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="var(--a1)" /><stop offset="1" stopColor="var(--a2)" /></linearGradient></defs>
    <path d="M1.9 20.6 9.5 4.5c1-2.1 4-2.1 5 0l7.6 16.1h-5.3L12 10.1 7.2 20.6z" fill={`url(#${id})`} stroke="none" /><path d="M9.3 20.3c1.3-3.2 4.1-3.2 5.4 0" fill="none" stroke={`url(#${id})`} strokeWidth="2.1" /></svg>
}
const TILES: Record<string, [LucideIcon, string, string]> = {
  today: [Sun, '#ffb25c', '#ff7a68'], till: [ScanBarcode, '#8d6bff', '#5d3ddb'], orders: [ShoppingBag, '#ff8fa8', '#e84a7a'], calendar: [CalendarDays, '#64b8ff', '#2f78e6'], gift: [Gift, '#ff9db0', '#d9509b'], heart: [Heart, '#ff8a9a', '#e5446a'],
  stock: [Package, '#5fd3c8', '#179a98'], kitchen: [ChefHat, '#ffb869', '#ef7d3c'], people: [Users, '#7fa4ff', '#4a63e0'], truck: [Truck, '#62c7ea', '#2b88bf'], shop: [Store, '#c08bff', '#8a47dd'], chart: [BarChart3, '#5bd0a4', '#1f9a76'],
  coins: [Coins, '#ffc95c', '#e8952c'], mail: [Mail, '#7cc0ff', '#3c7fe8'], megaphone: [Megaphone, '#ff9f7d', '#e85d5b'], paint: [Palette, '#b78cff', '#7a48e0'], star: [Star, '#ffcb57', '#f09a2a'], folder: [Folder, '#ffc46b', '#f08f3f'],
  gear: [Settings, '#9aa3bd', '#646d8c'], leaf: [Paintbrush, '#d58cf0', '#9a4cd0'], puzzle: [Puzzle, '#a3a8ff', '#6b6ce0'] }
export function Tile({ icon, s }: { icon: string; s: number }) {
  const [I, a, b] = TILES[icon === 'purchases' ? 'truck' : icon] ?? TILES.puzzle
  return <span className="air-tile" aria-hidden="true" style={{ width: s, height: s, borderRadius: s * 0.3, background: `linear-gradient(150deg, ${a}, ${b})` }}><I size={s * 0.54} strokeWidth={1.9} color="#fff" /></span>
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

const WAY_DOTS = ['#8b5cf6', '#2f8fd8', '#d04fa8', '#ef8a3c', '#1fa38f', '#e0587a']
export interface AirHomeProps { v: ShiftView | null; now: Date; owner: string; needs: Needs; ways: Way[]; using: string | null; bare: boolean; onWay: (w: Way) => void; onOpen: (app: string) => void; onAll: () => void; onFind: () => void; onHome: () => void; onLock: () => void }
export function AirHome({ v, now, owner, needs, ways, using, bare, onWay, onOpen, onAll, onFind, onHome, onLock }: AirHomeProps) {
  const part = (id: string) => v?.parts.find(p => p.id === id), vs = v ? againstUsual(v) : null, day = now.toLocaleDateString('en-AU', { weekday: 'long' }), h = now.getHours(), name = owner.trim().split(/\s+/)[0] || v?.business.name || ''
  const side: Array<[string, LucideIcon, () => void]> = [['Home', House, onHome], ['Today', Sun, () => onOpen('today')], ['Apps', LayoutGrid, onFind], ['Inbox', Mail, () => onOpen('inbox')], ['Reports', BarChart3, () => onOpen('reports')], ['Files', Folder, () => onOpen('files')], ['Studio', Palette, () => onOpen('studio')], ['Settings', Settings, () => onOpen('settings')]]
  const widget = (id: string, title: string, app: string, icon: string) => { const p = part(id); return p ? <button key={id} className={'os-card air-w' + (p.state === 'look' ? ' hot' : '')} onClick={() => onOpen(app)}><Tile icon={icon} s={38} /><span><b>{title}</b><span>{p.line}</span></span></button> : null }
  const box = useRef<HTMLDivElement>(null); useFit(box)
  const first = new Date(now); first.setDate(now.getDate() - ((now.getDay() + 6) % 7))
  return <div ref={box} className="os-home air-home">
    <nav className="air-side" aria-label="Menu">{side.map(([n, I, go], i) => <button key={n} aria-current={i === 0 && bare ? 'page' : undefined} onClick={go}><I size={19} strokeWidth={1.8} />{n}</button>)}
      <hr />{ways.map((w, i) => <button key={w.id} aria-pressed={using === w.id} onClick={() => onWay(w)}><i style={{ background: WAY_DOTS[i % WAY_DOTS.length] }} />{w.name}</button>)}
      <div><button onClick={() => onOpen('look')} aria-label="Look" title="Look"><Paintbrush size={19} strokeWidth={1.8} /></button><button onClick={onLock} aria-label="Lock Canopy" title="Lock"><Padlock size={19} strokeWidth={1.8} /></button></div></nav>
    <div className="air-main">
      <header><p>{h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'}{name && ','}</p><h1>{name}</h1></header>
      <button className="air-ask" onClick={onFind}><AMark size={24} /><span>Ask Aria anything, or find an app</span><Search size={20} strokeWidth={1.8} /></button>
      <div className="os-ways air-chips" role="group" aria-label="Ways of working">{ways.map(w => <button key={w.id} title={w.say} onClick={() => onWay(w)}><Sketch w={w} />{w.name}</button>)}</div>
      {v && <div className="air-panels">
        <button className="os-card big" onClick={() => onOpen('today')}><b>{v.phase === 'running' ? 'Sales so far' : v.phase === 'closed' ? 'Closed for the day' : 'Not open yet'}</b>
          <strong>{v.sales ? money(v.sales.total) : 'Not read'}</strong><span>{!v.sales ? 'The sales couldn’t be read just now.' : vs ? (Math.abs(vs.by) < Math.max(5, vs.usual * 0.03) ? `About a usual ${day} by now.` : `${money(Math.abs(vs.by)).replace(/\.00$/, '')} ${vs.by > 0 ? 'ahead of' : 'behind'} a usual ${day} by now.`) : `From ${v.sales.count} ${v.sales.count === 1 ? 'sale' : 'sales'}.`}</span>
          <div className="cn air-land"><Land v={v} /></div></button>
        <section className="os-needs" data-p aria-label="What needs you"><h2>{needs.count === null ? 'Looking over the shop…' : needs.count ? `${needs.count} ${needs.count === 1 ? 'thing needs' : 'things need'} you` : 'Nothing needs you right now'}</h2>
          {needs.top.map(f => <button key={f.id} onClick={() => bring(f.id)}><b>{f.title}</b><span>{f.why}</span></button>)}
          {(needs.count ?? 0) > needs.top.length && <button className="os-link" onClick={onAll}>See all {needs.count}</button>}</section>
      </div>}
    </div>
    <div className="air-wid">
      <button className="os-card air-day" onClick={() => onOpen('bookings')} aria-label={`${now.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}. Open bookings`}><b>{now.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?[ap]m/i, '')}</b><span>{now.toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long' })}</span>
        <span className="air-week">{[...Array(7)].map((_, i) => { const d = new Date(first); d.setDate(first.getDate() + i); return <i key={i} className={d.getDate() === now.getDate() ? 'on' : ''}><small>{'MTWTFSS'[i]}</small>{d.getDate()}</i> })}</span></button>
      {widget('people', 'People', 'team', 'people')}{widget('bookings', 'Bookings', 'bookings', 'calendar')}{widget('kitchen', 'Kitchen', 'kitchen', 'kitchen')}{widget('stock', 'Stock', 'stock', 'stock')}
    </div>
  </div>
}
