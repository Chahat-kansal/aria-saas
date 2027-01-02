'use client'
/** CANOPY-AIR-4 — the sales card: today by the hour, the last seven days, or what sold. Seven bars, always the same seven: picking another view slides each one into its new place. Every figure is the shop's own. */
import { useEffect, useRef, useState } from 'react'
import { againstUsual } from '@/lib/canopy/ways'
import { bestDay, dayBars, type SaleBar } from '@/lib/canopy/bars'
import type { ShiftView } from '@/lib/canopy/shift'
import { useReader } from '@/lib/query/use-read'
import { money } from './use-shift'

type Look = 'Day' | 'Week' | 'Items'
interface Item { name: string; units: number; total: number }
const short = (n: number) => money(n).replace(/\.00$/, ''), round = (n: number) => '$' + Math.round(n).toLocaleString('en-AU')
const pc = (n: number) => `${n.toFixed(2)}%`
export default function Sales({ v, onOpen }: { v: ShiftView; onOpen: () => void }) {
  const [picked, setLook] = useState<Look>('Day'), [items, setItems] = useState<Item[] | 'unread' | null>(null), read = useReader(), count = v.sales?.count ?? 0, last = useRef<Look>('Day')
  // The bars stay where they are until what sold is known, then they move.
  const look = picked === 'Items' && items === null ? last.current : picked
  useEffect(() => { last.current = look }, [look])
  // What sold is asked for only while it is on screen, and again when there is a new sale.
  useEffect(() => { if (picked !== 'Items') return; let off = false; read<{ items: Item[] }>('/api/canopy/shift?items=1', { fresh: true, quiet: true }).then(r => { if (!off) setItems(r.items) }, () => { if (!off) setItems(o => (Array.isArray(o) ? o : 'unread')) }); return () => { off = true } }, [picked, count, read])
  const day = new Date(v.date + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'long' }), vs = againstUsual(v), list = Array.isArray(items) ? items : [], sum = v.week ? v.week.reduce((n, d) => n + d.total, 0) : 0, best = v.week ? bestDay(v.week) : null
  const head = look === 'Week' ? 'Last seven days' : look === 'Items' ? 'What sold today' : v.phase === 'running' ? 'Sales so far' : v.phase === 'closed' ? 'Closed for the day' : 'Not open yet'
  const total = !v.sales ? 'Not read' : look === 'Week' ? (sum >= 1000 ? round(sum) : short(sum)) : short(v.sales.total), sales = `${count} ${count === 1 ? 'sale' : 'sales'}`
  const line = !v.sales ? 'The sales couldn’t be read just now.' : look === 'Week' ? (best ? `${best} was the best day.` : 'No sales in these seven days.')
    : look === 'Items' ? (items === 'unread' ? 'The items couldn’t be read just now.' : list.length ? `${list[0].name} leads.` : 'Nothing sold yet.')
      : vs ? (Math.abs(vs.by) < Math.max(5, vs.usual * 0.03) ? `About a usual ${day} by now.` : `${short(Math.abs(vs.by))} ${vs.by > 0 ? 'ahead of' : 'behind'} a usual ${day} by now.`) : `From ${sales}.`
  const bars: SaleBar[] = !v.sales ? [] : look === 'Day' ? dayBars(v) : look === 'Week' ? (v.week ?? []).map((d, i) => ({ name: i === 6 ? 'Today' : new Date(d.date + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'short' }), say: new Date(d.date + 'T12:00:00').toLocaleDateString('en-AU', { weekday: 'long' }), value: d.total, usual: 0, on: i === 6 })) : list.map((x, i) => ({ name: x.name, say: `${x.units} × ${x.name}`, value: x.total, usual: 0, on: i === 0 }))
  const top = Math.max(1, ...bars.map(b => Math.max(b.value, b.usual))), flat = look === 'Items', slot = 100 / (flat ? 7 : bars.length || 7)
  return <section className="os-card big air-sales" aria-label="Sales">
    <div className="air-sales-top"><button onClick={onOpen} title="Open Today"><b>{head}</b><strong>{total}</strong><span>{line}</span></button>
      <div className="air-seg" role="group" aria-label="Show">{(['Day', 'Week', 'Items'] as const).map(n => <button key={n} aria-pressed={picked === n} onClick={() => setLook(n)}>{n}</button>)}</div></div>
    <div className="air-bars" data-look={look}>
      {[0, 1, 2, 3, 4, 5, 6].map(i => {
        const b = bars[i] as SaleBar | undefined, tall = (n: number) => (n > 0 ? Math.max(0.05, n / top) : 0), up = (n: number) => ({ left: pc(i * slot + slot * 0.11), width: pc(slot * 0.78), top: `calc(22px + (100% - 48px) * ${(1 - tall(n)).toFixed(4)})`, height: `calc((100% - 48px) * ${tall(n).toFixed(4)})` }), side = (n: number) => ({ left: pc(39), width: pc(tall(n) * 45), top: pc(i * 14.2857 + 1.5), height: pc(11.2) }), at = flat ? side : up, hi = b ? Math.max(tall(b.value), tall(b.usual)) : 0
        return <span key={i}>
          <i className="mv usual" style={at(b?.usual ?? 0)} /><i className={'mv' + (b?.on ? ' on' : '')} style={at(b?.value ?? 0)} />
          <em className="mv" style={flat ? { left: 0, width: pc(37), top: pc(i * 14.2857 + 1.5), height: pc(11.2), textAlign: 'left' } : { left: pc(i * slot - 0.4), width: pc(slot + 0.8), top: 'calc(100% - 21px)', height: '20px', textAlign: 'center' }}>{b?.name}</em>
          <em className="mv sum" style={flat ? { left: pc(85), width: pc(15), top: pc(i * 14.2857 + 1.5), height: pc(11.2), textAlign: 'right' } : { left: pc(i * slot - 0.4), width: pc(slot + 0.8), top: `calc((100% - 48px) * ${(1 - hi).toFixed(4)})`, height: '20px', textAlign: 'center' }}>{b && b.value > 0 ? round(b.value) : ''}</em>
        </span> })}
      <ul className="os-sr">{bars.map((b, i) => <li key={i}>{b.say}: {money(b.value)}{b.usual > 0 ? `, usually ${money(b.usual)}` : ''}</li>)}</ul>
    </div>
  </section>
}
