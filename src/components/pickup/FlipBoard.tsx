'use client'
/** The pickup board: a name on flip tiles, like the departures board at an airport. Lime is ready, grey is being made. */
import { useEffect, useRef, useState } from 'react'
import { ShopLogo } from '@/components/brand/ShopLogo'
import { nameOn, sizeFor, tilesFor, widthFor } from './tiles'
import './pickup-board.css'

export interface PickupOrder { id: string; order_number: string; customer_name: string; status: string; updated_at: string }
export interface PickupProps { bizName: string; logo?: string | null; now: string; problem: string; preparing: PickupOrder[]; ready: PickupOrder[]; change: React.ReactNode }

const SPIN = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
/** One tile. It turns through a few letters before it lands, a little later than the tile on its left. */
function Tile({ letter, at }: { letter: string; at: number }) {
  const [shown, setShown] = useState(' '), last = useRef(' ')
  useEffect(() => {
    if (last.current === letter) return
    last.current = letter
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) { setShown(letter); return }
    const turns = letter === ' ' ? 1 : 4 + (at % 3), timers = Array.from({ length: turns }, (_, i) => setTimeout(() => setShown(i === turns - 1 ? letter : SPIN[(letter.charCodeAt(0) + at * 7 + i * 5) % 26]), 90 * at + 85 * i))
    return () => { timers.forEach(clearTimeout); last.current = '' }
  }, [letter, at])
  return <span className="pb-tile"><i key={shown}>{shown}</i></span>
}

function Rows({ orders, width }: { orders: PickupOrder[]; width: number }) {
  return <ul className="pb-rows">{orders.map(o => <li key={o.id}>
    <span className="pb-name" role="img" aria-label={nameOn(o)}>{tilesFor(nameOn(o), width).map((l, i) => <Tile key={i} letter={l} at={i} />)}</span>
    <span className="pb-number">{o.order_number}</span>
  </li>)}</ul>
}

export default function FlipBoard({ bizName, logo, now, problem, preparing, ready, change }: PickupProps) {
  const width = widthFor([...ready, ...preparing].map(nameOn))
  return <main className="pb" data-size={sizeFor(Math.max(ready.length, preparing.length))} style={{ ['--pb-n' as string]: width }}>
    <header><h1 style={{ display: 'flex', alignItems: 'center', gap: 14 }}><ShopLogo name={bizName} on="#000000" src={logo} size={48} />{bizName}</h1>{change}<time>{now}</time></header>
    {problem && <p role="alert" className="pb-problem">{problem}</p>}
    <div className="pb-sides">
      <section className="pb-ready" aria-live="polite"><h2>Ready to collect</h2>{ready.length ? <Rows orders={ready} width={width} /> : <p>Nothing ready yet</p>}</section>
      <section className="pb-making"><h2>Being made</h2>{preparing.length ? <Rows orders={preparing} width={width} /> : <p>Nothing waiting right now</p>}</section>
    </div>
  </main>
}
