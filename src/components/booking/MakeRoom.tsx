'use client'
/** BEAT-THEM-1 — "no table fits" is not always true. Shows who could move so that a party fits, moves them on a press, and can put them back. */
import { useState } from 'react'
import { saveFetch } from '@/lib/api/save-fetch'
import { useRead } from '@/lib/query/use-read'
import { btn, C, field } from '@/components/accounts/kit'
import { clock, shortDay } from '@/lib/bookings/waitlist-rules'
import type { Looked, RoomAnswer } from '@/lib/bookings/make-room'
import type { MoveEntry } from '@/lib/bookings/make-room-rules'
import { RoomMap } from './RoomMap'

type Found = Extract<Looked, { state: 'moves' }>
export interface RoomList { people: Array<{ id: string } & Found>; recent: MoveEntry[]; auto: boolean }
export const ROOM_URL = '/api/bookings/make-room'
const post = (body: unknown) => saveFetch(ROOM_URL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const hhmm = (m: number) => clock(`${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`)

/** The plan in words and on the floor, and the one button. */
export function RoomPlanCard({ found, name, label, onGo, busy }: { found: Found; name: string; label: string; onGo: () => void; busy: boolean }) {
  const p: RoomAnswer = found.plan, starts = p.moves.map(m => m.start)
  return (
    <div data-testid="room-plan" style={{ border: '1px solid ' + C.line, borderRadius: 12, padding: 14, marginTop: 8 }}>
      <p style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>{p.moves.length === 1 ? 'Move one booking' : `Move ${p.moves.length} bookings`} and {name} fits at {p.table.name}</p>
      <ul style={{ margin: '8px 0 0', paddingLeft: 18, fontSize: 15, lineHeight: 1.6 }}>{p.moves.map(m => <li key={m.booking_id}>{m.name}, {m.party} at {hhmm(m.start)}: {m.from_name} to {m.to_name}</li>)}</ul>
      <RoomMap floor={found.floor} moves={p.moves} around={{ start: Math.min(...starts), end: Math.max(...starts) + 60 }} tableId={p.table.id} newcomer={name.split(' ')[0]} />
      <p style={{ margin: '0 0 10px', fontSize: 14, color: C.muted }}>Their times stay the same. Nobody who chose their own table is moved.</p>
      <button type="button" disabled={busy} style={btn(true)} onClick={onGo}>{busy ? 'One moment…' : label}</button>
    </div>
  )
}

/** A party on the phone for a time that looks full, and the moves that can still be put back. */
export function MakeRoom({ recent, auto, onDone }: { recent: MoveEntry[]; auto: boolean; onDone: () => void }) {
  const [date, setDate] = useState(''), [time, setTime] = useState(''), [party, setParty] = useState(''), [name, setName] = useState(''), [phone, setPhone] = useState(''), [ask, setAsk] = useState<string | null>(null), [busy, setBusy] = useState(''), [said, setSaid] = useState('')
  const { data, error, loading, reload } = useRead<Looked>(ask, { what: 'the tables', quiet: true })
  const change = (set: (v: string) => void) => (v: string) => { set(v); setAsk(null); setSaid('') }
  async function go(body: Record<string, unknown>, key: string, done: (d: { table?: string }) => string) {
    setBusy(key); setSaid(''); const r = await post(body); setBusy('')
    if (r.ok) { setSaid(done(await r.json().catch(() => ({})))); setAsk(null) } else void reload()
    onDone()
  }
  return (
    <details style={{ marginTop: 18, background: C.card, borderRadius: 12, padding: '4px 14px' }}>
      <summary style={{ minHeight: 44, display: 'flex', alignItems: 'center', fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>Somebody wants a time that is full</summary>
      <form onSubmit={e => { e.preventDefault(); const u = `${ROOM_URL}?date=${date}&time=${time}&party=${party}`; if (ask === u) void reload(); else setAsk(u) }} style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'end', paddingBottom: 12 }}>
        <label style={{ fontSize: 14, flex: '1 1 140px' }}>Day<input type="date" required value={date} onChange={e => change(setDate)(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 14, flex: '1 1 110px' }}>Time<input type="time" required value={time} onChange={e => change(setTime)(e.target.value)} style={field} /></label>
        <label style={{ fontSize: 14, width: 80 }}>People<input inputMode="numeric" required value={party} onChange={e => change(setParty)(e.target.value.replace(/\D/g, '').slice(0, 2))} style={field} /></label>
        <button type="submit" disabled={loading && !!ask} style={btn(!data)}>{loading && ask ? 'Looking…' : 'Look for room'}</button>
      </form>
      {ask && error && <p role="alert" style={{ fontSize: 15, color: C.red }}>{error}</p>}
      {ask && data && data.state !== 'moves' && <p role="status" style={{ fontSize: 15 }}>{{ free: 'There is already a free table then. Take the booking as usual.', none: 'No table can be made free then, even by moving others.', no_tables: 'Aria does not know your tables yet. Draw them under Tables on the till first.', past: 'That time has passed.' }[data.state]}</p>}
      {ask && data?.state === 'moves' && <>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <label style={{ fontSize: 14, flex: '1 1 150px' }}>Name<input value={name} onChange={e => setName(e.target.value)} style={field} /></label>
          <label style={{ fontSize: 14, flex: '1 1 150px' }}>Phone, if they give one<input type="tel" value={phone} onChange={e => setPhone(e.target.value)} style={field} /></label>
        </div>
        <RoomPlanCard found={data} name={name.trim() || 'the new party'} label={name.trim() ? 'Move them and book ' + name.trim() : 'Type a name to book'} busy={!!busy || !name.trim()}
          onGo={() => void go({ action: 'book', date, time, party: Number(party), key: data.plan.key, name, phone: phone || null }, 'book', d => `${name.trim()} is booked at ${d.table}, ${shortDay(date)} at ${clock(time)}.`)} />
      </>}
      {said && <p role="status" style={{ fontSize: 15, fontWeight: 600 }}>{said}</p>}
      <fieldset style={{ border: 0, margin: 0, padding: '4px 0 8px' }}><legend style={{ fontSize: 15, fontWeight: 700, padding: 0 }}>When a guest books a time that looks full</legend>
        {([[false, 'Ask me: I press before anybody moves'], [true, 'Make room by itself: the guest sees the time as free and books it']] as const).map(([v, l]) => <label key={l} style={{ display: 'flex', alignItems: 'center', gap: 10, minHeight: 44, fontSize: 15 }}><input type="radio" name="room-mode" checked={auto === v} disabled={!!busy} onChange={() => void go({ action: 'auto', on: v }, 'auto', () => (v ? 'Aria now makes room by itself. Every move shows here.' : 'Aria asks you first.'))} style={{ width: 20, height: 20, flexShrink: 0 }} /> {l}</label>)}
        <p style={{ margin: 0, fontSize: 14, color: C.muted }}>Either way, guests who chose their table stay, times never change, at most three bookings move, and nobody moves by itself within an hour of their booking. This works where Aria picks the table for the guest.</p></fieldset>
      {recent.length > 0 && <div style={{ padding: '8px 0 12px' }}><p style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Moved lately</p>{recent.map(e => (
        <div key={e.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, minHeight: 48, fontSize: 15 }}><span>{e.why === 'rain' ? 'Brought in from the rain' : 'Made room for ' + e.label}, {shortDay(e.date)}</span>
          <button type="button" disabled={!!busy} style={btn()} onClick={() => void go({ action: 'undo', id: e.id }, e.id, () => 'Everybody is back at their old table.')}>{busy === e.id ? 'One moment…' : 'Undo'}</button></div>))}</div>}
    </details>
  )
}
