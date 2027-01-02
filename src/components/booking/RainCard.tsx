'use client'
/** BEAT-THEM-1 — one card when rain is coming: who is booked outside, where they can go, and what a wet day has meant here. No rain, no card. */
import { useState } from 'react'
import Link from 'next/link'
import { CloudRain } from 'lucide-react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { btn, C } from '@/components/accounts/kit'
import { clock, shortDay } from '@/lib/bookings/waitlist-rules'
import type { RainAnswer, RainDay } from '@/lib/bookings/rain'
import { MIN_WET_DAYS } from '@/lib/bookings/rain-rules'
import { ROOM_URL } from './MakeRoom'
import { RoomMap } from './RoomMap'

const URL_ = '/api/bookings/rain-plan', hhmm = (m: number) => (m >= 1440 ? 'midnight' : clock(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`))
const bookings = (n: number) => (n === 1 ? '1 booking' : `${n} bookings`)
export function RainCard({ onDone }: { onDone?: () => void }) {
  const { data, reload } = useRead<RainAnswer>(URL_, { what: 'the rain plan', quiet: true }), [busy, setBusy] = useState(false), [done, setDone] = useState<{ date: string; id: string; moved: number } | null>(null), [said, setSaid] = useState(''), [copied, setCopied] = useState('')
  // Rain with nobody outside and nothing known about wet days is only a weather report.
  const days = data?.days.filter(d => d.outside > 0 || data.trade?.pct != null) ?? []
  if (!days.length && !done) return null
  const press = async (url: string, body: unknown) => { setBusy(true); setSaid(''); const r = await saveFetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); setBusy(false); void reload(); onDone?.(); return r.ok ? await r.json().catch(() => ({})) as { id?: string; moved?: number } : null }
  const text = { margin: '6px 0 0', fontSize: 15, lineHeight: 1.5 } as const, quiet = { ...text, fontSize: 14, color: C.muted } as const
  const one = (d: RainDay) => {
    const starts = d.moves.map(m => m.start)
    return (
      <div key={d.date} data-testid="rain-day" style={{ borderTop: '1px solid ' + C.line, padding: '12px 0' }}>
        <p style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>{shortDay(d.date)}: rain from {hhmm(d.from)} to {hhmm(d.to)}</p>
        <p style={quiet}>About {d.mm} mm is forecast, with a {d.chance}% chance at its heaviest.</p>
        {d.moves.length > 0 && d.floor && <>
          <p style={{ ...text, fontWeight: 600 }}>{bookings(d.outside - d.stay.length)} can come inside:</p>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18, fontSize: 15, lineHeight: 1.6 }}>{d.moves.map(m => <li key={m.booking_id}>{m.name}, {m.party} at {hhmm(m.start)}: {m.from_name} to {m.to_name}</li>)}</ul>
          <RoomMap floor={d.floor} moves={d.moves} around={{ start: Math.min(...starts), end: Math.max(...starts) + 60 }} />
          <button type="button" disabled={busy} style={btn(true)} onClick={async () => { const r = await press(URL_, { date: d.date, key: d.key }); if (r?.id) setDone({ date: d.date, id: r.id, moved: r.moved ?? 0 }) }}>{busy ? 'One moment…' : 'Move them inside'}</button>
        </>}
        {d.stay.length > 0 && <div style={{ marginTop: 12 }}><p style={{ margin: 0, fontSize: 15, fontWeight: 600 }}>Ask these yourself</p>{d.stay.map(s => (
          <div key={s.id} style={{ padding: '8px 0', fontSize: 15 }}>{s.name}, {s.party} at {s.time}, {s.table}. <span style={{ color: C.muted }}>{s.why === 'no_room' ? 'No table inside is free for them.' : 'They may have chosen this table.'}</span>
            <p style={quiet}>{s.message}</p>
            <button type="button" style={{ ...btn(), marginTop: 6 }} onClick={() => void navigator.clipboard.writeText(s.message).then(() => setCopied(s.id), () => setCopied(''))}>{copied === s.id ? 'Copied' : 'Copy message'}</button></div>))}</div>}
        <p style={text}>{d.rostered?.people ? <>{d.rostered.people} {d.rostered.people === 1 ? 'person is' : 'people are'} rostered, {d.rostered.hours} hours. <Link href="/dashboard/staff/roster" style={{ color: 'inherit' }}>Open the roster</Link></> : null}{d.rostered?.people && d.deliveries ? ' ' : ''}{d.deliveries ? <>{d.deliveries === 1 ? 'One delivery is' : `${d.deliveries} deliveries are`} due. <Link href="/pos/orders" style={{ color: 'inherit' }}>Open orders</Link></> : null}</p>
      </div>
    )
  }
  const t = data?.trade
  return (
    <section aria-label="Rain plan" style={{ background: C.card, border: '1px solid ' + C.line, borderRadius: 14, padding: '14px 16px', marginBottom: 16, color: C.text }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 17, fontWeight: 700, margin: '0 0 8px' }}><CloudRain size={18} aria-hidden /> Rain is coming</h2>
      {done && <p role="status" style={{ ...text, margin: '0 0 10px', display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>{done.moved === 1 ? 'One booking was moved.' : `${done.moved} bookings were moved.`} <button type="button" disabled={busy} style={btn()} onClick={async () => { const r = await press(ROOM_URL, { action: 'undo', id: done.id }); if (r) { setDone(null); setSaid('Everybody is back at their old table.') } }}>Undo</button></p>}
      {said && <p role="status" style={text}>{said}</p>}
      {days.map(one)}
      {days.length > 0 && t && <p style={{ ...quiet, borderTop: '1px solid ' + C.line, paddingTop: 10 }}>{t.pct === null ? `Aria has ${t.wet_days} wet ${t.wet_days === 1 ? 'day' : 'days'} to compare so far and needs ${MIN_WET_DAYS}, so it suggests no change to your roster or orders.` : t.pct === 0 ? `On your last ${t.wet_days} wet days you took about the same as on dry ones, so there is no reason here to change your roster or orders.` : `On your last ${t.wet_days} wet days you usually took ${Math.abs(t.pct)}% ${t.pct < 0 ? 'less' : 'more'} than on a dry day of the same weekday. Check your roster and orders with that in mind. Other things may have played a part.`}</p>}
    </section>
  )
}
