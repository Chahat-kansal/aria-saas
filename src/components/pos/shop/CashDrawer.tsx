'use client'
/** The open cash drawer, for counting. Tap a compartment for each note or coin; the total goes into the page's own "actual cash" box. Nothing is saved from here. */
import { useState } from 'react'
import { useTillChoice } from '@/lib/pos/till-design'
import { countCash, MONEY } from './words'

const $ = (n: number) => '$' + n.toFixed(2)
export default function CashDrawer({ expected, onCount }: { expected: number | null; onCount: (total: string) => void }) {
  const [n, set] = useState<Record<string, number>>({}), shop = !!useTillChoice()
  if (!shop) return null
  const total = countCash(n), any = Object.values(n).some(Boolean), off = expected === null ? null : Math.round((total - expected) * 100) / 100
  const put = (id: string, v: number) => { const next = { ...n, [id]: Math.max(0, Math.min(9999, v)) }; set(next); onCount(countCash(next).toFixed(2)) }
  const cell = (m: (typeof MONEY)[number]) => { const c = n[m.id] ?? 0; return (
    <div key={m.id} data-kind={m.note ? 'note' : 'coin'} data-empty={!c || undefined}>
      <button type="button" onClick={() => put(m.id, c + 1)} aria-label={`Add one ${m.name}`}>{m.note ? <i style={{ background: m.colour }}>{m.name}</i> : <><i style={{ background: m.colour, width: m.size, height: m.size }} /><span>{m.name}</span></>}</button>
      <input type="number" min="0" inputMode="numeric" aria-label={`How many ${m.name}?`} value={c || ''} placeholder="0" onChange={e => put(m.id, parseInt(e.target.value) || 0)} onFocus={e => e.target.select()} />
    </div>) }
  return (
    <section className="sp-drawer" data-own="" aria-label="Count the drawer">
      <div className="sp-notes">{MONEY.filter(m => m.note).map(cell)}</div><div className="sp-coins">{MONEY.filter(m => !m.note).map(cell)}</div>
      <footer>{any ? <><span>You counted <b>{$(total)}</b></span>{off !== null && <span data-off={off !== 0 || undefined}>{off === 0 ? 'Matches the till' : `${$(Math.abs(off))} ${off < 0 ? 'under' : 'over'}`}</span>}<button type="button" onClick={() => { set({}); onCount('') }}>Clear</button></> : <span>Tap a note or coin to count it</span>}</footer>
    </section>
  )
}
