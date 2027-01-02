'use client'
/** CANOPY-WAYS-1 — the desktop with nothing open: how the shop is doing, what needs the owner, and one tap into the work. Every line is the shop's own; what could not be read says so. */
import type { CSSProperties } from 'react'
import type { ShiftView } from '@/lib/canopy/shift'
import { againstUsual, type Way } from '@/lib/canopy/ways'
import { bring, type Needs } from '@/lib/aria-live/needs'
import { money } from './use-shift'

/** A way of working, drawn small. */
export function Sketch({ w }: { w: Way }) {
  const s = (w.share ?? 0.6) * 100, n = w.apps.length, at = w.at ?? w.apps.map((_, i) => (i === 0 ? { x: 0, y: 0, w: s / 100, h: 1 } : { x: s / 100, y: (i - 1) / (n - 1), w: 1 - s / 100, h: 1 / (n - 1) }))
  return <i className="os-sketch" aria-hidden="true">{at.map((b, i) => <b key={i} style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` } as CSSProperties} />)}</i>
}
export default function Home({ v, now, needs, ways, onWay, onOpen, onAll }: { v: ShiftView | null; now: Date; needs: Needs; ways: Way[]; onWay: (w: Way) => void; onOpen: (app: string) => void; onAll: () => void }) {
  const part = (id: string) => v?.parts.find(p => p.id === id), vs = v ? againstUsual(v) : null, day = now.toLocaleDateString('en-AU', { weekday: 'long' })
  const card = (title: string, app: string, line: string, alert = false) => <button className={'os-card' + (alert ? ' hot' : '')} onClick={() => onOpen(app)}><b>{title}</b><span>{line}</span></button>
  const people = part('people'), books = part('bookings'), kitchen = part('kitchen')
  return <div className="os-home"><div>
    <p className="os-home-time">{now.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s?[ap]m/i, '')}</p>
    {v && <div className="os-home-in">
      <div className="os-cards">
        <button className="os-card big" onClick={() => onOpen('today')}><b>{v.phase === 'running' ? 'Sales so far' : v.phase === 'closed' ? 'Closed for the day' : 'Not open yet'}</b>
          <strong>{v.sales ? money(v.sales.total) : 'Not read'}</strong><span>{!v.sales ? 'The sales couldn’t be read just now.' : vs ? (Math.abs(vs.by) < Math.max(5, vs.usual * 0.03) ? `About a usual ${day} by now.` : `${money(Math.abs(vs.by)).replace(/\.00$/, '')} ${vs.by > 0 ? 'ahead of' : 'behind'} a usual ${day} by now.`) : `From ${v.sales.count} ${v.sales.count === 1 ? 'sale' : 'sales'}.`}</span></button>
        {people && card('People', 'team', people.line, people.state === 'look')}
        {books ? card('Bookings', 'bookings', books.line, books.state === 'look') : kitchen ? card('Kitchen', 'kitchen', kitchen.line, kitchen.state === 'look') : null}
      </div>
      <section className="os-needs" data-p aria-label="What needs you"><h2>{needs.count === null ? 'Looking over the shop…' : needs.count ? `${needs.count} ${needs.count === 1 ? 'thing needs' : 'things need'} you` : 'Nothing needs you right now'}</h2>
        {needs.top.map(f => <button key={f.id} onClick={() => bring(f.id)}><b>{f.title}</b><span>{f.why}</span></button>)}
        {(needs.count ?? 0) > needs.top.length && <button className="os-link" onClick={onAll}>See all {needs.count}</button>}
      </section>
    </div>}
    <div className="os-ways" role="group" aria-label="Ways of working">{ways.map(w => <button key={w.id} onClick={() => onWay(w)}><Sketch w={w} /><span><b>{w.name}</b><small>{w.say}</small></span></button>)}</div>
  </div></div>
}
