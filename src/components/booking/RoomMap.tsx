'use client'
/** BEAT-THEM-1 — the shop's own table layout, with each booking sitting at its table. Press After and they walk to their new ones. */
import { useEffect, useState } from 'react'
import { C } from '@/components/accounts/kit'
import type { Floor } from '@/lib/bookings/make-room'
import type { Move } from '@/lib/bookings/make-room-rules'

const CSS = '.room-guest{transition:transform 480ms cubic-bezier(.65,.02,.2,1),opacity 240ms}.room-seat{transition:opacity 300ms}@media (prefers-reduced-motion:reduce){.room-guest,.room-seat{transition:none}}'
export function RoomMap({ floor, moves, around, tableId, newcomer }: { floor: Pick<Floor, 'tables' | 'bookings'>; moves: Array<Pick<Move, 'booking_id' | 'from' | 'to'>>; /** Only bookings at this time are drawn. */ around: { start: number; end: number }; tableId?: string; newcomer?: string }) {
  const [after, setAfter] = useState(false)
  useEffect(() => { setAfter(false); const t = setTimeout(() => setAfter(true), 700); return () => clearTimeout(t) }, [floor, moves])
  const T = floor.tables, x0 = Math.min(...T.map(t => t.x)), y0 = Math.min(...T.map(t => t.y)), W = Math.max(...T.map(t => t.x + t.w)) - x0, H = Math.max(...T.map(t => t.y + t.h)) - y0
  const pad = 14, to = new Map(moves.map(m => [m.booking_id, m.to])), at = new Map(T.map(t => [t.id, t])), ids = new Set(moves.map(m => m.booking_id))
  const here = floor.bookings.filter(b => ids.has(b.id) || (b.start < around.end && b.start + b.duration > around.start))
  const mid = (id: string) => { const t = at.get(id)!; return { x: t.x - x0 + t.w / 2 + pad, y: t.y - y0 + t.h / 2 + pad } }
  const chip = (key: string, label: string, p: { x: number; y: number }, moving: boolean, show = true) => (
    <g key={key} className="room-guest" style={{ transform: 'translate(' + p.x + 'px,' + p.y + 'px)', opacity: show ? 1 : 0 }}>
      <rect x={-33} y={-13} width={66} height={26} rx={13} fill={moving ? C.green : C.card} stroke={C.green} strokeWidth={1.5} />
      <text textAnchor="middle" y={5} fontSize={14} fontWeight={700} fill={moving ? '#0b1a12' : C.text}>{label.length > 8 ? label.slice(0, 7) + '…' : label}</text>
    </g>
  )
  return (
    <figure style={{ margin: '12px 0' }}>
      <style>{CSS}</style>
      <svg viewBox={`0 0 ${W + pad * 2} ${H + pad * 2}`} role="img" aria-label={'Table plan, ' + (after ? 'after' : 'before') + ' the move'} style={{ width: '100%', maxHeight: 320, display: 'block', fontFamily: 'inherit' }}>
        {T.map(t => <g key={t.id}><rect x={t.x - x0 + pad} y={t.y - y0 + pad} width={t.w} height={t.h} rx={t.round ? Math.min(t.w, t.h) / 2 : 10} fill="none" stroke={t.id === tableId && after ? C.green : C.line} strokeWidth={t.id === tableId && after ? 3 : 1.5} /><text x={t.x - x0 + pad + t.w / 2} y={t.y - y0 + pad - 3} textAnchor="middle" fontSize={11} fill={C.muted}>{t.name}, {t.seats}</text></g>)}
        {here.filter(b => at.has(b.table_id)).map(b => chip(b.id, b.name.split(' ')[0], mid(after ? to.get(b.id) ?? b.table_id : b.table_id), ids.has(b.id)))}
        {tableId && newcomer && at.has(tableId) && chip('new', newcomer, mid(tableId), true, after)}
      </svg>
      <figcaption style={{ display: 'flex', gap: 8, marginTop: 6 }}>{([['Before', false], ['After', true]] as const).map(([l, v]) => <button key={l} type="button" aria-pressed={after === v} onClick={() => setAfter(v)} style={{ minHeight: 44, padding: '0 16px', borderRadius: 22, border: '1px solid ' + C.line, background: after === v ? C.line : 'transparent', color: C.text, fontSize: 14, fontWeight: 600, fontFamily: 'inherit', cursor: 'pointer' }}>{l}</button>)}</figcaption>
    </figure>
  )
}
